/**
 * Employee #1 Team E2E — standalone test.
 *
 * Starts a mock backend + serves the built frontend, then tests
 * the full team creation -> sidebar -> TeamPage flow via Playwright.
 *
 * Prerequisites:
 *   - Frontend built: cd src/specai && npm run package
 *   - Playwright browsers installed: npx playwright install chromium
 *
 * Run:
 *   npx playwright test tests/e2e/cases/teams/team-e2e-standalone.e2e.ts
 *   --config playwright.config.ts --reporter=list
 */
const { test, expect } = require('@playwright/test');
const http = require('http');
const path = require('path');
const fs = require('fs');

const FRONTEND_DIR = path.resolve(__dirname, '..', '..', '..', '..', 'out', 'renderer');
const STATIC_PORT = 25678;
const API_PORT = 25679;
const BASE_URL = `http://127.0.0.1:${STATIC_PORT}`;

// ── In-memory store ─────────────────────────────────────
const teams = new Map();

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify({ success: true, data }));
}
function jsonError(res, error, status = 400) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify({ success: false, error }));
}
function collectBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => resolve(body));
  });
}

test.describe.skip('Team E2E', () => {

  test.beforeAll(async () => {
    if (!fs.existsSync(path.join(FRONTEND_DIR, 'index.html'))) {
      throw new Error(`Frontend not built. Run: cd src/specai && npm run package`);
    }

    // ── API server ──────────────────────────────────
    const apiServer = http.createServer(async (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      const url = new URL(req.url || '/', 'http://localhost');
      const p = url.pathname;

      // Health
      if (p === '/api/health') { json(res, { status: 'ok', type: 'e2e' }); return; }

      // Auth
      if (p === '/api/auth/status') { json(res, { authenticated: false, needsSetup: false }); return; }
      if (p === '/api/auth/setup' || p === '/api/auth/login') {
        json(res, { tokens: { accessToken: 't', refreshToken: 'r', tokenType: 'Bearer', expiresIn: 3600 }, user: { id: 'e2e', username: 'e2e' } });
        return;
      }

      // Agents
      if (p === '/api/agents') {
        json(res, [{ id: 'openclaw', backend: 'openclaw', name: 'OpenClaw', available: true }]);
        return;
      }
      if (p === '/api/assistants') { json(res, []); return; }

      // Conversations
      if (p === '/api/conversations') {
        if (req.method === 'GET') { json(res, { items: [], total: 0, has_more: false }); return; }
        if (req.method === 'POST') {
          const b = JSON.parse(await collectBody(req));
          json(res, { id: 'conv-' + Date.now(), title: b.title || '', type: 'acp' });
          return;
        }
      }
      if (p.startsWith('/api/conversations/') && req.method === 'GET') {
        json(res, { id: 'c1', title: 'Mock', type: 'acp', extra: {} });
        return;
      }

      // ── Teams ────────────────────────────────────
      if (p.startsWith('/api/teams')) {
        const parts = p.split('/').filter(Boolean);
        const tid = parts[2];
        const sub = parts.slice(3).join('/');

        if (req.method === 'POST' && !tid) {
          const b = JSON.parse(await collectBody(req));
          if (!b.name) { jsonError(res, 'name required'); return; }
          const id = 't-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
          const agents = (b.agents || []).map((a, i) => ({
            slot_id: 's-' + i + '-' + Math.random().toString(36).slice(2, 6),
            conversation_id: i === 0 ? 'conv-' + Date.now() : '',
            role: (a.role === 'lead' || a.role === 'leader') ? 'leader' : 'teammate',
            agent_type: a.backend || '',
            agent_name: a.name || (i === 0 ? 'Leader' : 'Teammate'),
            conversation_type: 'acp', status: 'pending', model: a.model || 'default',
          }));
          const team = { id, user_id: 'e2e', name: b.name, workspace: '', workspace_mode: 'shared', leader_agent_id: agents[0]?.agent_type || '', agents, session_mode: 'auto', created_at: Date.now(), updated_at: Date.now() };
          teams.set(id, team);
          json(res, team);
          return;
        }
        if (req.method === 'GET' && !tid) {
          const uid = url.searchParams.get('user_id') || '';
          json(res, [...teams.values()].filter(t => !uid || t.user_id === uid));
          return;
        }
        if (req.method === 'GET' && tid && !sub) {
          const t = teams.get(tid);
          if (!t) { jsonError(res, 'Not found', 404); return; }
          json(res, t);
          return;
        }
        if (req.method === 'DELETE' && tid && !sub) { teams.delete(tid); json(res, null); return; }
        jsonError(res, 'Unsupported', 405);
        return;
      }

      if (p === '/api/settings/client') { json(res, {}); return; }
      if (p.startsWith('/api/extensions') || p.startsWith('/api/skills')) { json(res, []); return; }
      jsonError(res, 'Not found', 404);
    });

    // ── Static server ───────────────────────────────
    const staticServer = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://localhost');
      let fp = path.join(FRONTEND_DIR, url.pathname === '/' ? 'index.html' : url.pathname);
      if (!fs.existsSync(fp)) fp = path.join(FRONTEND_DIR, 'index.html');
      let content = fs.readFileSync(fp, 'utf-8');
      if (url.pathname === '/' || url.pathname === '/index.html') {
        content = content.replace('</head>', `<script>window.__backendPort=${API_PORT};</script></head>`);
      }
      const ext = path.extname(fp);
      const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
      res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
      res.end(content);
    });

    await new Promise(r => apiServer.listen(API_PORT, r));
    await new Promise(r => staticServer.listen(STATIC_PORT, r));
    console.log(`[E2E] API:${API_PORT} Static:${STATIC_PORT}`);
    global.__e2eApi = apiServer;
    global.__e2eStatic = staticServer;
  });

  test.afterAll(async () => {
    if (global.__e2eApi) global.__e2eApi.close();
    if (global.__e2eStatic) global.__e2eStatic.close();
  });

  // ── Tests ─────────────────────────────────────────

  test('01: sidebar shows team section', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle', timeout: 20000 });
    await page.waitForTimeout(3000);
    await expect(page.locator('#root')).not.toBeEmpty({ timeout: 15000 });

    // Team section
    const label = page.locator('text=Team').or(page.locator('text=团队')).or(page.locator('text=Teams'));
    await expect(label.first()).toBeVisible({ timeout: 15000 });

    // Create button
    const btn = page.locator('[data-testid="team-create-btn"]');
    await expect(btn).toBeVisible({ timeout: 10000 });
  });

  test('02: create team and see orchestrator', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle', timeout: 20000 });
    await page.waitForTimeout(3000);

    // Open create modal
    await page.locator('[data-testid="team-create-btn"]').first().click();
    const modal = page.locator('.arco-modal').last();
    await expect(modal).toBeVisible({ timeout: 10000 });

    // Fill name
    await modal.getByRole('textbox').first().fill('E2E Team');

    // Select leader
    const option = modal.locator('[data-testid^="team-create-agent-option-"]').first();
    await expect(option).toBeVisible({ timeout: 10000 });
    await option.click();

    // Create
    await modal.locator('.arco-btn-primary').click();
    await page.waitForURL(/\/team\//, { timeout: 20000 });
    await page.waitForTimeout(2000);

    // Orchestrator button
    const orch = page.getByText('Orchestrator').first();
    await expect(orch).toBeVisible({ timeout: 10000 });
    await orch.click();
    await page.waitForTimeout(1000);
    await expect(page.getByText('Multi-Agent Orchestrator')).toBeVisible({ timeout: 5000 });
  });
});
