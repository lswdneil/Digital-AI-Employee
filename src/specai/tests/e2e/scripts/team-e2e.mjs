#!/usr/bin/env node
// Team E2E -- standalone test script
// Starts mock API + static frontend, then drives Playwright.
// Usage: node tests/e2e/scripts/team-e2e.mjs
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '..', '..', '..', 'out', 'renderer');
const API_PORT = 25679;
const STATIC_PORT = 25678;
const BASE_URL = 'http://127.0.0.1:' + STATIC_PORT;
const RESULTS_DIR = path.resolve(__dirname, '..', 'results');
const CHROME_PATH = 'C:/Users/wd_al/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe';

const PASS = '\x1b[32m✓\x1b[0m';
const FAIL = '\x1b[31m✗\x1b[0m';
let passed = 0, failed = 0;
function assert(condition, msg) {
  if (condition) { console.log('  ' + PASS + ' ' + msg); passed++; }
  else { console.log('  ' + FAIL + ' ' + msg); failed++; }
}

// Helpers
const teams = new Map();
function json(res, data, code) {
  res.writeHead(code || 200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify({ success: true, data }));
}
function jsonError(res, msg, code) {
  res.writeHead(code || 400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify({ success: false, error: msg }));
}
function readBody(req) {
  return new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => r(b)); });
}

// API server
function makeApiServer() {
  return http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    const url = new URL(req.url || '/', 'http://localhost');
    const p = url.pathname;

    if (p === '/api/health') { json(res, { status: 'ok', type: 'e2e' }); return; }
    if (p === '/api/auth/status') { json(res, { authenticated: true, user: { id: 'e2e', username: 'e2e' } }); return; }
    if (p === '/api/auth/user') { json(res, { user: { id: 'e2e', username: 'e2e' } }); return; }
    if (p === '/api/auth/setup' || p === '/api/auth/login') {
      json(res, { tokens: { accessToken: 'e2e-token', refreshToken: 'e2e-r', tokenType: 'Bearer', expiresIn: 3600 }, user: { id: 'e2e', username: 'e2e' } });
      return;
    }
    if (p === '/api/agents') { json(res, [{ id: 'openclaw', backend: 'openclaw', name: 'OpenClaw', available: true }]); return; }
    if (p === '/api/assistants') { json(res, []); return; }
    if (p === '/api/conversations') {
      if (req.method === 'GET') { json(res, { items: [], total: 0, has_more: false }); return; }
      if (req.method === 'POST') { const b = JSON.parse(await readBody(req)); json(res, { id: 'c-' + Date.now(), title: b.title || '', type: 'acp' }); return; }
    }
    if (/^\/api\/conversations\//.test(p) && req.method === 'GET') { json(res, { id: 'c1', type: 'acp', extra: {} }); return; }

    if (p.startsWith('/api/teams')) {
      const parts = p.split('/').filter(Boolean);
      const tid = parts[2], sub = parts.slice(3).join('/');
      if (req.method === 'POST' && !tid) {
        const b = JSON.parse(await readBody(req));
        if (!b.name) { jsonError(res, 'name required'); return; }
        const id = 't-' + Date.now();
        const agents = (b.agents || []).map((a, i) => ({
          slot_id: 's-' + i, conversation_id: i === 0 ? 'c-' + Date.now() : '',
          role: (a.role === 'lead' || a.role === 'leader') ? 'leader' : 'teammate',
          agent_type: a.backend || '', agent_name: a.name || (i === 0 ? 'Leader' : 'Teammate'),
          conversation_type: 'acp', status: 'pending', model: a.model || 'default',
        }));
        const team = { id, user_id: 'e2e', name: b.name, workspace: '', workspace_mode: 'shared', leader_agent_id: agents[0]?.agent_type || '', agents, session_mode: 'auto', created_at: Date.now(), updated_at: Date.now() };
        teams.set(id, team);
        json(res, team); return;
      }
      if (req.method === 'GET' && !tid) { json(res, [...teams.values()]); return; }
      if (req.method === 'GET' && tid && !sub) { const t = teams.get(tid); if (!t) { jsonError(res, 'Not found', 404); return; } json(res, t); return; }
      if (req.method === 'DELETE' && tid && !sub) { teams.delete(tid); json(res, null); return; }
      jsonError(res, 'Unsupported', 405); return;
    }

    if (p === '/api/settings/client') { json(res, {}); return; }
    jsonError(res, 'Not found', 404);
  });
}

// Static server with auth token injection
function makeStaticServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    let fp = path.join(FRONTEND_DIR, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!fs.existsSync(fp)) fp = path.join(FRONTEND_DIR, 'index.html');
    let content = fs.readFileSync(fp, 'utf-8');
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const inject = '<script>window.__backendPort=' + API_PORT + ';</script>'
        + '<script>try{localStorage.setItem("specai_access_token","e2e-token");localStorage.setItem("specai_refresh_token","e2e-r");}catch(e){}</script>';
      content = content.replace('</head>', inject + '</head>');
    }
    const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
    res.writeHead(200, { 'Content-Type': mime[path.extname(fp)] || 'application/octet-stream' });
    res.end(content);
  });
}

// Main
async function main() {
  const apiServer = makeApiServer();
  const staticServer = makeStaticServer();
  await new Promise(r => apiServer.listen(API_PORT, r));
  await new Promise(r => staticServer.listen(STATIC_PORT, r));
  console.log('Servers ready: API=' + API_PORT + ' Static=' + STATIC_PORT + '\n');

  // API tests
  console.log('--- API Tests ---');
  let r = await fetch('http://127.0.0.1:' + API_PORT + '/api/teams');
  assert((await r.json()).data.length === 0, 'GET /api/teams returns []');

  r = await fetch('http://127.0.0.1:' + API_PORT + '/api/teams', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'E2E Team', agents: [{ name: 'Leader', role: 'lead', backend: 'openclaw' }] }),
  });
  const created = await r.json();
  assert(created.success && created.data.id, 'POST /api/teams creates team');
  assert(created.data.agents[0].conversation_id, 'Leader has conversation_id');
  const teamId = created.data.id;

  r = await fetch('http://127.0.0.1:' + API_PORT + '/api/teams/' + teamId);
  assert((await r.json()).data.name === 'E2E Team', 'GET /api/teams/:id returns team');
  r = await fetch('http://127.0.0.1:' + API_PORT + '/api/teams/' + teamId, { method: 'DELETE' });
  assert((await r.json()).success, 'DELETE /api/teams/:id works');

  // UI tests
  console.log('\n--- UI Tests ---');
  const browser = await chromium.launch({ headless: true, executablePath: CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

  try {
    // First load to ensure localStorage is set
    await page.goto(BASE_URL, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(2000);

    // Set auth tokens in localStorage
    await page.evaluate(() => {
      localStorage.setItem('specai_access_token', 'e2e-token');
      localStorage.setItem('specai_refresh_token', 'e2e-r');
      return localStorage.length;
    });

    // Reload to pick up tokens
    await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(5000);

    const title = await page.title();
    const text = await page.evaluate(() => document.body.innerText.substring(0, 400));
    console.log('  [debug] Title:', title);
    console.log('  [debug] Text:', text.replace(/\n/g, ' | '));

    // Check for team section
    const label = page.locator('text=' + 'Team').or(page.locator('text=' + '团队')).or(page.locator('text=' + 'Teams'));
    const labelVis = await label.first().isVisible({ timeout: 15000 }).catch(() => false);
    assert(labelVis, 'Team section label visible in sidebar');

    if (labelVis) {
      const btn = page.locator('[data-testid="team-create-btn"]');
      const btnVis = await btn.isVisible({ timeout: 5000 }).catch(() => false);
      assert(btnVis, 'Create team button visible');

      if (btnVis) {
        await btn.first().click();
        await page.waitForTimeout(1500);

        const modal = page.locator('.arco-modal').last();
        const modalVis = await modal.isVisible({ timeout: 5000 }).catch(() => false);
        assert(modalVis, 'Create team modal opens');

        if (modalVis) {
          await modal.getByRole('textbox').first().fill('UI E2E Team');
          const opt = modal.locator('[data-testid^="team-create-agent-option-"]').first();
          const optVis = await opt.isVisible({ timeout: 5000 }).catch(() => false);
          assert(optVis, 'Agent option visible');
          if (optVis) {
            await opt.click();
            await modal.locator('.arco-btn-primary').click();
            const nav = await page.waitForURL(/\/team\//, { timeout: 20000 }).then(() => true).catch(() => false);
            assert(nav, 'Navigates to /team/:id');
            if (nav) {
              await page.waitForTimeout(2000);
              const orch = page.getByText('Orchestrator').first();
              const oVis = await orch.isVisible({ timeout: 10000 }).catch(() => false);
              assert(oVis, 'Orchestrator button visible');
              if (oVis) {
                await orch.click();
                await page.waitForTimeout(1500);
                const pVis = await page.getByText('Multi-Agent Orchestrator').first().isVisible({ timeout: 5000 }).catch(() => false);
                assert(pVis, 'Orchestrator panel opens');
              }
            }
          }
        }
      }
    }

    await page.screenshot({ path: path.join(RESULTS_DIR, 'e2e-final.png') });
  } catch (err) {
    console.error('  [error]', err.message);
    await page.screenshot({ path: path.join(RESULTS_DIR, 'e2e-error.png') }).catch(() => {});
    failed++;
  } finally {
    await browser.close();
    apiServer.close();
    staticServer.close();
  }

  console.log('\n\x1b[1mResults: ' + passed + ' passed, ' + failed + ' failed\x1b[0m');
  process.exit(failed > 0 ? 1 : 0);
}

main();
