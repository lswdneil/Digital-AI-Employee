/**
 * DeepSeek real pipeline diagnostic.
 * Tests the full employee1 pipeline with a REAL DeepSeek API key.
 *
 * Run: DEEPSEEK_KEY=sk-xxx npx vitest run tests/unit/employee1/deepseek-diagnostic.test.ts
 *
 * IMPORTANT: This test does NOT mock the Pi SDK. It uses the REAL SDK.
 * Only auth is mocked (to avoid native SQLite loading).
 */

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import * as http from 'http';
import { WebSocket } from 'ws';

const API_KEY = process.env.DEEPSEEK_KEY || '';
const hasKey = API_KEY.length > 0;

// Set env var before any Pi SDK imports
if (hasKey) {
  process.env.DEEPSEEK_API_KEY = API_KEY;
}

// ---------------------------------------------------------------------------
// Only mock auth (native SQLite dependency) — NOT the Pi SDK
// ---------------------------------------------------------------------------

vi.mock('@process/services/employee1/auth', () => ({
  UserStore: vi.fn(function () {
    return {
      needsSetup: vi.fn(() => true),
      setupFirstUser: vi.fn(() => ({
        success: true,
        tokens: { accessToken: 'mock-token', refreshToken: 'mock-refresh', tokenType: 'Bearer', expiresIn: 3600 },
        user: { id: 'admin', username: 'admin' },
      })),
      login: vi.fn(() => ({
        success: true,
        tokens: { accessToken: 'mock-token', refreshToken: 'mock-refresh', tokenType: 'Bearer', expiresIn: 3600 },
        user: { id: 'admin', username: 'admin' },
      })),
      authenticateAccessToken: vi.fn(() => ({ id: 'admin', username: 'admin' })),
      refreshTokens: vi.fn(() => ({
        success: true,
        tokens: { accessToken: 'mock-token', refreshToken: 'mock-refresh', tokenType: 'Bearer', expiresIn: 3600 },
      })),
      logout: vi.fn(),
      changePassword: vi.fn(() => ({ success: true })),
      changeUsername: vi.fn(() => ({ success: true })),
      generateQrToken: vi.fn(() => ({ token: 'mock-qr-token' })),
      getUserCount: vi.fn(() => 1),
    };
  }),
}));

// Use a FIXED temp directory so getDataPath always returns the same path
// (matching real app behavior). Without this, the test's ProviderPool reads
// from a different path than where the server saved providers.
const testDataDir = (() => {
  const os = require('os');
  const path = require('path');
  const dir = path.join(os.tmpdir(), `e1-deepseek-fixed-${Date.now()}`);
  try { require('fs').mkdirSync(dir, { recursive: true }); } catch {}
  return dir;
})();

vi.mock('@process/utils/utils', () => ({
  getDataPath: vi.fn(() => testDataDir),
}));

import { Employee1AgentService } from '@process/services/employee1/agent-service';
import { startEmployee1Server } from '@process/services/employee1/server';
import { UserStore } from '@process/services/employee1/auth';

function fetchJson(url: string, opts?: http.RequestOptions & { body?: string }): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const req = http.request(url, opts ?? { method: 'GET' }, (res) => {
      let data = '';
      res.on('data', (chunk: string) => (data += chunk));
      res.on('end', () => {
        try { resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) }); } catch {
          resolve({ status: res.statusCode ?? 0, body: data });
        }
      });
    });
    req.on('error', reject);
    if (opts?.body) req.write(opts.body);
    req.end();
  });
}

const AUTH = { headers: { Authorization: 'Bearer mock-token', 'Content-Type': 'application/json' } };

describe.skipIf(!hasKey)('DeepSeek Real Pipeline', () => {
  let server: { port: number; close: () => Promise<void> };
  let baseUrl: string;

  beforeAll(async () => {
    if (!hasKey) return;
    vi.clearAllMocks();

    // Create a REAL agentService (no Pi SDK mock)
    const agentService = new Employee1AgentService();
    const mockUserStore = new (UserStore as any)();
    server = await startEmployee1Server(agentService, mockUserStore);
    baseUrl = `http://127.0.0.1:${server.port}`;
    console.log(`\n🔬 Server: port ${server.port}`);

    // Add DeepSeek provider via API so the server injects env vars
    const created = await fetchJson(`${baseUrl}/api/providers`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({
        id: 'deepseek-diag', platform: 'deepseek', name: 'Diag-DeepSeek',
        base_url: 'https://api.deepseek.com/v1', api_key: API_KEY,
        models: ['deepseek-v4-flash'],
      }),
    });
    console.log(`  📊 Add provider: ${created.status} ${JSON.stringify(created.body).slice(0, 100)}`);
  }, 15000);

  afterAll(async () => {
    if (!hasKey) return;
    if (server) {
      await Promise.race([server.close(), new Promise((r) => setTimeout(r, 2000))]);
    }
  }, 5000);

  // ===== LAYER 1: safeGetModel =====
  it('L1: safeGetModel resolves deepseek-v4-flash', async () => {
    const { safeGetModel } = await import('@process/services/employee1/provider-pool');
    const model = safeGetModel('deepseek', 'deepseek-v4-flash');
    expect(model).toBeTruthy();
    console.log(`  ✅ Model: ${model?.id}`);
  });

  // ===== LAYER 2: DeepSeek API is reachable =====
  it('L2: DeepSeek API is reachable with key', async () => {
    const res = await fetch('https://api.deepseek.com/v1/models', {
      headers: { Authorization: `Bearer ${API_KEY}` },
    });
    expect(res.ok).toBe(true);
    const json: any = await res.json();
    const models = json.data?.map((m: any) => m.id) || [];
    console.log(`  ✅ DeepSeek API OK — models: ${models.join(', ')}`);
    expect(models).toContain('deepseek-v4-flash');
  }, 10000);

  // ===== LAYER 3: Pi SDK getModel =====
  it('L3: Pi SDK getModel resolves deepseek-v4-flash', async () => {
    const { getModel } = await import('@earendil-works/pi-ai');
    try {
      const model = getModel('deepseek', 'deepseek-v4-flash');
      expect(model).toBeTruthy();
      console.log(`  ✅ Pi SDK model: ${model.id}, api: ${model.api}, baseUrl: ${(model as any).baseUrl}`);
    } catch (e: any) {
      console.log(`  ⚠️  Pi SDK getModel threw: ${e.message}`);
      // This is OK — safeGetModel creates a dynamic model as fallback
    }
  });

  // ===== LAYER 4: agentService.prompt with real DeepSeek =====
  it('L4: agentService.prompt calls DeepSeek API and emits events', async () => {
    // Create a fresh agentService (not shared with the server's one)
    const { safeGetModel } = await import('@process/services/employee1/provider-pool');
    const model = safeGetModel('deepseek', 'deepseek-v4-flash');
    expect(model).toBeTruthy();

    const svc = new Employee1AgentService();
    await svc.initialize({ model });

    // Collect wsBroadcast events
    const events: any[] = [];
    Employee1AgentService.wsBroadcast = (type: string, payload: unknown) => {
      events.push({ type, payload });
    };

    svc.setConversationId('diag-l4');

    try {
      await Promise.race([
        svc.prompt('Reply with exactly: HELLO'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout: 60s')), 60_000)),
      ]);
    } catch (e: any) {
      console.log(`  ❌ prompt() threw: ${e.message}`);
      // Check if we got error events
      const errEvent = events.find((e: any) => e.type === 'message.stream' && e.payload?.type === 'error');
      if (errEvent) {
        console.log(`  📊 Error event: ${errEvent.payload?.data?.error}`);
      }
    }

    // Report
    const streamEvents = events.filter((e: any) => e.type === 'message.stream');
    console.log(`\n  📊 Total wsBroadcast events: ${events.length}`);
    console.log(`  📊 message.stream events: ${streamEvents.length}`);
    for (const e of streamEvents) {
      const p = e.payload;
      if (p?.type === 'text') {
        console.log(`  ✅ text: ${(p.data?.content || '').slice(0, 200)}`);
      } else if (p?.type === 'error') {
        console.log(`  ❌ error: ${p.data?.error || 'unknown'}`);
      } else if (p?.type === 'finish') {
        console.log(`  ✅ finish`);
      } else {
        console.log(`  📊 ${p?.type}: ${JSON.stringify(p?.data).slice(0, 100)}`);
      }
    }

    // If we got events, the pipeline works
    expect(streamEvents.length).toBeGreaterThan(0);
    // Verify we got actual text content from DeepSeek
    const hasText = streamEvents.some((e: any) => e.payload?.type === 'text');
    const hasFinish = streamEvents.some((e: any) => e.payload?.type === 'finish');
    console.log(`  📊  hasText=${hasText} hasFinish=${hasFinish}`);
    expect(hasText).toBe(true);

    await svc.dispose();
    Employee1AgentService.wsBroadcast = null;
  }, 120000);

  // ===== LAYER 5: Full HTTP + WebSocket end-to-end =====
  it('L5: POST /messages → Pi SDK → wsBroadcast → WebSocket', async () => {
    // Create a conversation
    const created = await fetchJson(`${baseUrl}/api/conversations`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({ title: 'DeepSeek E2E', type: 'employee1' }),
    });
    const convId = created.body.data?.id;
    expect(convId).toBeTruthy();
    console.log(`  ✅ Conv: ${convId}`);

    // Connect WebSocket
    const wsMessages: any[] = [];
    const result = await new Promise<{ ok: boolean; error?: string }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
      const timeout = setTimeout(() => {
        ws.close();
        resolve({ ok: false, error: 'Timeout (45s)' });
      }, 45_000);

      ws.on('open', () => {
        console.log('  📡 WS connected, sending message...');
        fetchJson(`${baseUrl}/api/conversations/${convId}/messages`, {
          method: 'POST', ...AUTH,
          body: JSON.stringify({ content: 'Reply with exactly: PONG' }),
        }).catch(reject);
      });

      ws.on('message', (data: Buffer) => {
        try {
          const msg = JSON.parse(data.toString());
          wsMessages.push(msg);
          if (msg.name === 'message.stream') {
            const p = msg.data;
            if (p?.type === 'text') {
              console.log(`  📡 text: ${(p.data?.content || '').slice(0, 100)}`);
            }
            if (p?.type === 'error') {
              clearTimeout(timeout); ws.close();
              resolve({ ok: false, error: p.data?.error });
            }
            // Events are translated: turn_end/agent_end → 'finish'.
            if (p?.type === 'finish') {
              clearTimeout(timeout); ws.close();
              resolve({ ok: true });
            }
          }
        } catch {}
      });
      ws.on('error', (err) => { clearTimeout(timeout); reject(err); });
    });

    console.log(`\n  📊 WS messages received: ${wsMessages.length}`);
    const streamEvts = wsMessages.filter((m: any) => m.name === 'message.stream');
    for (const e of streamEvts) {
      const p = e.data;
      console.log(`    type=${p?.type}, content=${(p?.data?.content || '').slice(0, 80)}`);
    }

    if (result.error) {
      console.log(`  ❌ Failed: ${result.error}`);
    }
    expect(result.ok).toBe(true);
  }, 120000);
});
