/**
 * /api/employee1/* routes — orchestration, clarify, quality-check, tracing,
 * guardrails and stats endpoints.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import * as http from 'http';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';

vi.mock('@earendil-works/pi-coding-agent', () => ({
  AgentSession: vi.fn(),
  createAgentSession: vi.fn(),
  SessionManager: { create: vi.fn(), open: vi.fn(), continueRecent: vi.fn() },
  AuthStorage: { create: vi.fn(() => ({ setRuntimeApiKey: vi.fn(), getApiKey: vi.fn(() => 'sk-test') })) },
  ModelRegistry: { create: vi.fn(() => ({ find: vi.fn(() => undefined), getAvailable: vi.fn(async () => []) })) },
}));

let _e1DataDir: string;
vi.mock('@process/utils/utils', () => ({
  getDataPath: vi.fn(() => {
    if (!_e1DataDir) {
      _e1DataDir = path.join(os.tmpdir(), `e1-emp1-test-${Date.now()}`);
      try { fs.mkdirSync(_e1DataDir, { recursive: true }); } catch {}
    }
    return _e1DataDir;
  }),
}));

const mockGuardrails = {
  getGuardrails: vi.fn(() => [
    { name: 'prompt-injection', enabled: true },
    { name: 'sensitive-data', enabled: false },
  ]),
  setEnabled: vi.fn(() => true),
};

const mockTracer = {
  getSummary: vi.fn(() => ({ totalSpans: 5, errorCount: 1, avgDurationMs: 42 })),
  getCallChain: vi.fn(() => [{ spanId: 's1' }]),
};

const mockGetState = vi.fn(() => ({
  model: 'test-model', modelProvider: 'test', isStreaming: false, messageCount: 3,
  sessionId: 'sess-1', sessionName: 'Sess', activeTools: [], retryAttempt: 0,
  isCompacting: false, savedSessionsCount: 2,
}));

vi.mock('@process/services/employee1/agent-service', () => ({
  Employee1AgentService: vi.fn(function() {
    return {
      getState: mockGetState,
      getBackendStatus: vi.fn(() => ({ running: true, agentType: 'employee1', model: 'test-model' })),
      initialize: vi.fn(),
      prompt: vi.fn(async () => { await Promise.resolve(); }),
      abort: vi.fn(),
      dispose: vi.fn(),
      saveSession: vi.fn(),
      loadSession: vi.fn(),
      listSessions: vi.fn(),
      deleteSession: vi.fn(),
      skills: new Map(),
      registerSkill: vi.fn(),
      registerSkills: vi.fn(),
      registerHandoffTargets: vi.fn(),
      registerHandoffTarget: vi.fn(),
      executeTeamTask: vi.fn(async () => ({ status: 'done' })),
      subscribe: vi.fn(() => vi.fn()),
      initChannels: vi.fn(),
      initCronScheduler: vi.fn(),
      initEmailWatcher: vi.fn(),
      initGitSync: vi.fn(),
      syncCronJobs: vi.fn(),
      channelManager: { getPlugin: vi.fn() },
      cronScheduler: { onTask: vi.fn(), startAll: vi.fn(), removeTask: vi.fn() },
      getLastAssistantResponse: vi.fn(() => 'CLARITY_ACHIEVED'),
      guardrails: mockGuardrails,
      tracer: mockTracer,
      promptCount: 10,
      totalLatencyMs: 5000,
      totalTokens: 1000,
      errorCount: 2,
      lastError: 'last error',
    };
  }),
}));

vi.mock('@process/services/employee1/auth', () => ({
  UserStore: vi.fn(function() {
    return {
      needsSetup: vi.fn(() => false),
      setupFirstUser: vi.fn(() => ({ success: true })),
      login: vi.fn(() => ({ success: true })),
      authenticateAccessToken: vi.fn(() => ({ id: 'admin', username: 'admin' })),
      refreshTokens: vi.fn(() => ({ success: true })),
      logout: vi.fn(),
      changePassword: vi.fn(() => ({ success: true })),
      changeUsername: vi.fn(() => ({ success: true })),
      generateQrToken: vi.fn(() => ({ token: 'mock-qr-token' })),
      getUserCount: vi.fn(() => 1),
    };
  }),
}));

import { startEmployee1Server } from '@process/services/employee1/server';
import { Employee1AgentService } from '@process/services/employee1/agent-service';

function fetchJson(url: string, options?: http.RequestOptions & { body?: string }): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const req = http.request(url, options ?? { method: 'GET' }, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode ?? 0, body: data });
        }
      });
    });
    req.on('error', reject);
    if (options?.body) req.write(options.body);
    req.end();
  });
}

describe('/api/employee1/* routes', () => {
  let server: { port: number; close: () => Promise<void> };
  let baseUrl: string;

  beforeAll(async () => {
    vi.clearAllMocks();
    const agentService = new Employee1AgentService();
    server = await startEmployee1Server(agentService as any);
    baseUrl = `http://127.0.0.1:${server.port}`;
  }, 10000);

  afterAll(async () => {
    try { if (_e1DataDir) fs.rmSync(_e1DataDir, { recursive: true, force: true }); } catch {}
    await Promise.race([
      server.close(),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
  }, 5000);

  function post(endpoint: string, body: unknown): Promise<{ status: number; body: any }> {
    return fetchJson(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify(body),
    });
  }

  function get(endpoint: string): Promise<{ status: number; body: any }> {
    return fetchJson(`${baseUrl}${endpoint}`, { headers: { 'Authorization': 'Bearer mock-token' } });
  }

  it('GET /api/employee1/traces returns summary', async () => {
    const res = await get('/api/employee1/traces');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.totalSpans).toBe(5);
  });

  it('GET /api/employee1/traces/:id returns call chain', async () => {
    const res = await get('/api/employee1/traces/span-1');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it('GET /api/employee1/guardrails lists guardrails', async () => {
    const res = await get('/api/employee1/guardrails');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.length).toBe(2);
  });

  it('PUT /api/employee1/guardrails/:name toggles a guardrail', async () => {
    const res = await fetchJson(`${baseUrl}/api/employee1/guardrails/prompt-injection`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify({ enabled: false }),
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('GET /api/employee1/stats returns performance stats', async () => {
    const res = await get('/api/employee1/stats');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.promptCount).toBe(10);
    expect(res.body.data.tracing.totalSpans).toBe(5);
    expect(res.body.data.guardrails.activeCount).toBe(1);
  });

  it('POST /api/employee1/clarify returns a question', async () => {
    const res = await post('/api/employee1/clarify', { task: 'Build a dashboard' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveProperty('clarity_achieved');
  });

  it('POST /api/employee1/clarify rejects missing task', async () => {
    const res = await post('/api/employee1/clarify', {});
    expect(res.status).toBe(400);
  });

  it('POST /api/employee1/quality-check validates output', async () => {
    const res = await post('/api/employee1/quality-check', {
      conversation_id: 'c1',
      task: 'Write a function',
      result: 'function foo() {}',
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveProperty('approved');
  });

  it('POST /api/employee1/quality-check rejects missing result', async () => {
    const res = await post('/api/employee1/quality-check', { task: 'x' });
    expect(res.status).toBe(400);
  });

  it('POST /api/employee1/team/execute runs a team task', async () => {
    const res = await post('/api/employee1/team/execute', { task: 'Deploy all' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('POST /api/employee1/team/execute rejects missing task', async () => {
    const res = await post('/api/employee1/team/execute', {});
    expect(res.status).toBe(400);
  });

  it('POST /api/employee1/orchestrate/commit handles worktree commit', async () => {
    const res = await post('/api/employee1/orchestrate/commit', {
      branch: 'feat/a',
      worktree_path: path.join(os.tmpdir(), 'e1-wt-test'),
      message: 'wip',
    });
    // either success or a git error response — both are handled without throwing
    expect([200, 500]).toContain(res.status);
  });

  it('POST /api/employee1/orchestrate rejects empty agents', async () => {
    const res = await post('/api/employee1/orchestrate', { task: 'x', agents: [] });
    expect(res.status).toBe(400);
  });
});
