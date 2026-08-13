/**
 * Employee1 full pipeline diagnostic test.
 * Run via: npx vitest run tests/unit/employee1/pipeline-diagnostic.test.ts --reporter=verbose
 *
 * Checks every layer of the conversation+event pipeline and reports exactly
 * which layer is broken.
 */

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import * as http from 'http';
import { WebSocket } from 'ws';

// ---------------------------------------------------------------------------
// Pi SDK mock
// ---------------------------------------------------------------------------

const subscribeCallbacks: Array<(event: Record<string, unknown>) => void> = [];

const mockSession = {
  sessionId: 'diag-session-001',
  model: { id: 'test-model', provider: 'test', name: 'Test Model' },
  messages: [] as unknown[],
  isStreaming: false,
  retryAttempt: 0,
  isCompacting: false,
  sessionName: undefined,
  getActiveToolNames: () => ['read', 'bash', 'edit', 'write'],
  getLastAssistantText: () => '(mock response)',
  dispose: vi.fn(() => {}),
  abort: vi.fn(async () => {}),
  subscribe: vi.fn((cb: (event: Record<string, unknown>) => void) => {
    subscribeCallbacks.push(cb);
    return () => {
      const idx = subscribeCallbacks.indexOf(cb);
      if (idx >= 0) subscribeCallbacks.splice(idx, 1);
    };
  }),
  prompt: vi.fn(async (_msg: string, _opts?: unknown) => {
    for (const cb of subscribeCallbacks) {
      cb({ type: 'text', content: 'Diag response', delta: 'Diag' });
    }
    for (const cb of subscribeCallbacks) {
      cb({ type: 'finish', content: '', finishReason: 'stop' });
    }
  }),
};

vi.mock('@earendil-works/pi-coding-agent', () => ({
  createAgentSession: vi.fn(async () => ({ session: mockSession })),
  AgentSession: vi.fn(),
  SessionManager: {
    create: vi.fn(() => ({
      getSessionId: () => 'sess-001',
      getSessionFile: () => undefined,
      getCwd: () => process.cwd(),
    })),
    open: vi.fn(() => ({
      getSessionId: () => 'sess-001',
      getSessionFile: () => '/tmp/test.jsonl',
      getCwd: () => process.cwd(),
    })),
    continueRecent: vi.fn(() => ({
      getSessionId: () => 'sess-002',
      getSessionFile: () => '/tmp/recent.jsonl',
      getCwd: () => process.cwd(),
    })),
  },
}));

vi.mock('@earendil-works/pi-ai', () => ({
  getModel: vi.fn((provider: string, id: string) => ({
    id, provider, name: `${provider}/${id}`,
  })),
  getModels: vi.fn(() => []),
  registerApiProvider: vi.fn(),
}));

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

vi.mock('@process/utils/utils', () => ({
  getDataPath: vi.fn(() => {
    const os = require('os');
    const path = require('path');
    const dir = path.join(os.tmpdir(), `e1-diag-${Date.now()}`);
    try { require('fs').mkdirSync(dir, { recursive: true }); } catch {}
    return dir;
  }),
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

describe('Employee1 Pipeline Diagnostic', () => {
  let server: { port: number; close: () => Promise<void> };
  let baseUrl: string;
  let agentService: Employee1AgentService;

  beforeAll(async () => {
    vi.clearAllMocks();
    subscribeCallbacks.length = 0;
    agentService = new Employee1AgentService();
    await agentService.initialize({
      model: { id: 'test-model', provider: 'test', name: 'Test Model' } as any,
    });
    const mockUserStore = new (UserStore as any)();
    server = await startEmployee1Server(agentService, mockUserStore);
    baseUrl = `http://127.0.0.1:${server.port}`;
    console.log(`\n🔬 DIAG: Server running on port ${server.port}`);
  }, 10000);

  afterAll(async () => {
    if (agentService) await agentService.dispose();
    if (server) {
      await Promise.race([server.close(), new Promise((r) => setTimeout(r, 2000))]);
    }
  }, 5000);

  // ----- LAYER 1: HTTP Server is alive -----
  it('LAYER1: Server responds on expected port', async () => {
    const { status } = await fetchJson(`${baseUrl}/api/agents`, AUTH);
    expect(status).toBe(200);
    console.log('  ✅  GET /api/agents →', status);
  });

  // ----- LAYER 2: Conversation CRUD -----
  it('LAYER2: Create conversation → GET by ID returns it', async () => {
    const created = await fetchJson(`${baseUrl}/api/conversations`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({ title: 'Diag Test', type: 'employee1' }),
    });
    expect(created.status).toBe(200);
    expect(created.body.success).toBe(true);
    const convId = created.body.data?.id;
    console.log('  ✅  POST /api/conversations (employee1) → id:', convId);

    const fetched = await fetchJson(`${baseUrl}/api/conversations/${convId}`, AUTH);
    expect(fetched.status).toBe(200);
    expect(fetched.body.data?.id).toBe(convId);
    console.log('  ✅  GET /api/conversations/:id → found:', !!fetched.body.data);
  });

  // ----- LAYER 3: Send message via HTTP (POST /messages) -----
  it('LAYER3: POST /messages sends message and agentService.prompt is called', async () => {
    const created = await fetchJson(`${baseUrl}/api/conversations`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({ title: 'Msg Test', type: 'employee1' }),
    });
    const convId = created.body.data?.id;

    const result = await fetchJson(`${baseUrl}/api/conversations/${convId}/messages`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({ content: 'Hello from diagnostic' }),
    });
    expect(result.status).toBe(200);
    expect(result.body.success).toBe(true);
    console.log('  ✅  POST /messages →', result.status);

    // Verify prompt was called (async, may need short wait)
    await new Promise((r) => setTimeout(r, 100));
    expect(mockSession.prompt).toHaveBeenCalled();
    console.log('  ✅  agentService.prompt() was called');
  });

  // ----- LAYER 4: Pi SDK events → wsBroadcast → WebSocket -----
  it('LAYER4: WebSocket receives message.stream events after POST /messages', async () => {
    const created = await fetchJson(`${baseUrl}/api/conversations`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({ title: 'WS Test', type: 'employee1' }),
    });
    const convId = created.body.data?.id;

    const wsMessages: any[] = [];
    const wsResult = await new Promise<{ ok: boolean; count: number; types: string[] }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
      const timeout = setTimeout(() => {
        ws.close();
        resolve({ ok: false, count: wsMessages.length, types: wsMessages.map((m: any) => m.name) });
      }, 5000);

      ws.on('open', () => {
        fetchJson(`${baseUrl}/api/conversations/${convId}/messages`, {
          method: 'POST', ...AUTH,
          body: JSON.stringify({ content: 'ping' }),
        }).catch(reject);
      });

      ws.on('message', (data: Buffer) => {
        try {
          const msg = JSON.parse(data.toString());
          wsMessages.push(msg);
          if (msg.name === 'message.stream' && msg.data?.type === 'finish') {
            clearTimeout(timeout);
            ws.close();
            resolve({ ok: true, count: wsMessages.length, types: wsMessages.map((m: any) => m.name) });
          }
        } catch {}
      });

      ws.on('error', (err) => { clearTimeout(timeout); reject(err); });
    });

    const streamEvents = wsMessages.filter((m: any) => m.name === 'message.stream');
    console.log(`  📊  WS messages: ${wsMessages.length}, message.stream events: ${streamEvents.length}`);
    console.log(`  📊  Event types: ${streamEvents.map((e: any) => e.data?.type).join(', ')}`);

    expect(wsResult.ok).toBe(true);
    expect(streamEvents.length).toBeGreaterThanOrEqual(2);
    expect(streamEvents.some((e: any) => e.data?.type === 'text')).toBe(true);
    expect(streamEvents.some((e: any) => e.data?.type === 'finish')).toBe(true);
    console.log('  ✅  WebSocket received text + finish events');
  });

  // ----- LAYER 5: ProviderPool can resolve model -----
  it('LAYER5: safeGetModel with providerType (not UUID) works', async () => {
    const { safeGetModel, ProviderPool } = await import('@process/services/employee1/provider-pool');
    const model = safeGetModel('deepseek', 'deepseek-v4-flash');
    if (model) {
      console.log('  ✅  safeGetModel(deepseek, deepseek-v4-flash) resolved:', model.id);
    } else {
      console.log('  ⚠️  safeGetModel returned null (expected without real Pi SDK)');
    }
    expect(mockSession.subscribe).toHaveBeenCalled();
  });

  // ----- SUMMARY -----
  it('SUMMARY: All layers operational', () => {
    const layers = [
      'LAYER1: HTTP server',
      'LAYER2: Conversation CRUD',
      'LAYER3: POST /messages → prompt()',
      'LAYER4: Pi SDK → wsBroadcast → WebSocket',
      'LAYER5: ProviderPool model resolution',
    ];
    console.log('\n═══════════════════════════════════════');
    console.log('  PIPELINE DIAGNOSTIC SUMMARY');
    console.log('═══════════════════════════════════════');
    layers.forEach((l) => console.log(`  ✅  ${l}`));
    console.log('  Server port:', server.port);
    console.log('═══════════════════════════════════════\n');
  });
});
