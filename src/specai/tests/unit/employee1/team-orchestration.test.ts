/**
 * Employee #1 Team Orchestration API tests.
 * Tests clarify, orchestrate, quality-check, commit, and merge endpoints.
 *
 * Run: npx vitest run tests/unit/employee1/team-orchestration.test.ts --reporter=verbose
 */

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import * as http from 'http';

// ---------------------------------------------------------------------------
// Pi SDK mock — session that returns known assistant responses for each test
// ---------------------------------------------------------------------------

let nextAssistantContent: string | unknown = 'Test response';

const setNextAssistantReply = (content: string | unknown) => { nextAssistantContent = content; };

const mockSession = {
  sessionId: 'orch-sess-001',
  model: { id: 'test-model', provider: 'test', name: 'Test Model' },
  messages: [] as unknown[],
  isStreaming: false,
  retryAttempt: 0,
  isCompacting: false,
  sessionName: undefined,
  getActiveToolNames: () => ['read', 'bash', 'edit', 'write'],
  getLastAssistantText: () => String(nextAssistantContent),
  dispose: vi.fn(() => {}),
  abort: vi.fn(async () => {}),
  subscribe: vi.fn(() => () => {}),
  prompt: vi.fn(async (_msg: string) => {
    // Push a mock assistant message so the handler can read it
    (mockSession.messages as any[]).push({
      role: 'assistant',
      content: nextAssistantContent,
    });
  }),
};

vi.mock('@earendil-works/pi-coding-agent', () => ({
  createAgentSession: vi.fn(async () => ({ session: mockSession })),
  createBashToolDefinition: vi.fn(() => ({ name: 'bash', execute: vi.fn() })),
  createLocalBashOperations: vi.fn(() => ({ exec: vi.fn() })),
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
  AuthStorage: {
    create: vi.fn(() => ({ setRuntimeApiKey: vi.fn(), getApiKey: vi.fn(() => 'sk-test') })),
  },
  ModelRegistry: {
    create: vi.fn(() => ({
      find: vi.fn(() => undefined),
      getAvailable: vi.fn(async () => []),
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

// Stable temp dir for all getDataPath calls (teams use file persistence)
const TEST_DATA_DIR = (() => {
  const os = require('os');
  const path = require('path');
  const dir = path.join(os.tmpdir(), `e1-orch-test-${process.pid}`);
  try { require('fs').mkdirSync(dir, { recursive: true }); } catch {}
  return dir;
})();

vi.mock('@process/utils/utils', () => ({
  getDataPath: vi.fn(() => TEST_DATA_DIR),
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

describe('Employee1 Team Orchestration', () => {
  let server: { port: number; close: () => Promise<void> };
  let baseUrl: string;
  let agentService: Employee1AgentService;

  beforeAll(async () => {
    vi.clearAllMocks();
    mockSession.messages = [];
    agentService = new Employee1AgentService();
    await agentService.initialize({
      model: { id: 'test-model', provider: 'test', name: 'Test Model' } as any,
    });
    const mockUserStore = new (UserStore as any)();
    server = await startEmployee1Server(agentService, mockUserStore);
    baseUrl = `http://127.0.0.1:${server.port}`;
  }, 10000);

  afterAll(async () => {
    if (agentService) await agentService.dispose();
    if (server) {
      await Promise.race([server.close(), new Promise((r) => setTimeout(r, 2000))]);
    }
  }, 5000);

  // ── Test 1: Clarify endpoint — CLARITY_ACHIEVED ─────────────────────
  it('POST /api/employee1/clarify returns clarity_achieved=true when AI responds CLARITY_ACHIEVED', async () => {
    setNextAssistantReply('CLARITY_ACHIEVED');
    mockSession.messages = [];

    const { status, body } = await fetchJson(`${baseUrl}/api/employee1/clarify`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({ task: 'Build a login page', context: [] }),
    });

    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.clarity_achieved).toBe(true);
    expect(body.data.question).toBe('');
  });

  // ── Test 2: Clarify endpoint — needs more info ──────────────────────
  it('POST /api/employee1/clarify returns a question when AI needs more info', async () => {
    setNextAssistantReply('What framework should I use?');
    mockSession.messages = [];

    const { status, body } = await fetchJson(`${baseUrl}/api/employee1/clarify`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({ task: 'Build a login page', context: [] }),
    });

    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.clarity_achieved).toBe(false);
    expect(body.data.question).toContain('framework');
  });

  // ── Test 3: Clarify endpoint — handles content block arrays ─────────
  it('POST /api/employee1/clarify handles Pi SDK content block arrays', async () => {
    setNextAssistantReply([
      { type: 'thinking', text: 'Let me think about this...' },
      { type: 'text', text: 'CLARITY_ACHIEVED' },
    ]);
    mockSession.messages = [];

    const { status, body } = await fetchJson(`${baseUrl}/api/employee1/clarify`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({ task: 'Build a login page', context: [] }),
    });

    // Should not crash with "reply.trim is not a function"
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  // ── Test 4: Clarify endpoint — missing task ─────────────────────────
  it('POST /api/employee1/clarify returns 400 for missing task', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/employee1/clarify`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({ context: [] }),
    });

    expect(status).toBe(400);
    expect(body.error).toContain('Missing');
  });

  // ── Test 5: Quality check endpoint ─────────────────────────────────
  it('POST /api/employee1/quality-check returns a review result', async () => {
    setNextAssistantReply(JSON.stringify({
      approved: true,
      score: 85,
      issues: ['Missing error handling'],
      feedback: 'Add try-catch blocks',
    }));
    mockSession.messages = [];

    const { status, body } = await fetchJson(`${baseUrl}/api/employee1/quality-check`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({
        conversation_id: 'test-conv-1',
        task: 'Build a login page',
        result: 'Code here...',
      }),
    });

    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toBeTruthy();
  });

  // ── Test 6: Quality check — handles content block arrays ────────────
  it('POST /api/employee1/quality-check handles content block arrays', async () => {
    setNextAssistantReply([
      { type: 'thinking', text: 'Reviewing code...' },
      { type: 'text', text: JSON.stringify({ approved: true, score: 90, issues: [], feedback: 'Looks good' }) },
    ]);
    mockSession.messages = [];

    const { status, body } = await fetchJson(`${baseUrl}/api/employee1/quality-check`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({
        conversation_id: 'test-conv-2',
        task: 'Build a login page',
        result: 'Code here...',
      }),
    });

    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  // ── Test 7: Quality check — missing params ─────────────────────────
  it('POST /api/employee1/quality-check returns 400 for missing task/result', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/employee1/quality-check`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({ conversation_id: 'test' }),
    });

    expect(status).toBe(400);
    expect(body.error).toBeTruthy();
  });

  // ── Test 8: Orchestrate commit endpoint (returns 500 without real git repo) ──
  it('POST /api/employee1/orchestrate/commit returns JSON for missing worktree', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/employee1/orchestrate/commit`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({
        branch: 'test-branch',
        worktree_path: '/nonexistent/path',
        message: 'test commit',
      }),
    });

    // Returns 500 because worktree path doesn't exist, but must return valid JSON
    expect(body.success).toBeDefined();
  });

  // ── Test 9: Orchestrate merge endpoint (returns 500 without real git repo) ──
  it('POST /api/employee1/orchestrate/merge returns JSON for missing worktree', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/employee1/orchestrate/merge`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({
        branch: 'test-branch',
        worktree_path: '/nonexistent/path',
      }),
    });

    // Returns 500 but must return valid JSON, not empty response
    expect(body.success).toBeDefined();
  });

  // ── Test 10: Team API CRUD consistency ─────────────────────────────
  it('Team CRUD create->list->get->delete works end-to-end', async () => {
    // Create
    const created = await fetchJson(`${baseUrl}/api/teams`, {
      method: 'POST', ...AUTH,
      body: JSON.stringify({
        name: 'E2E Test Team',
        agents: [{ name: 'Leader', role: 'lead', backend: 'openclaw' }],
      }),
    });
    expect(created.status).toBe(200);
    const teamId = created.body.data.id;

    // List
    const listed = await fetchJson(`${baseUrl}/api/teams`, { ...AUTH });
    expect(listed.body.data.some((t: any) => t.id === teamId)).toBe(true);

    // Get
    const got = await fetchJson(`${baseUrl}/api/teams/${teamId}`, { ...AUTH });
    expect(got.body.data.name).toBe('E2E Test Team');

    // Delete
    const deleted = await fetchJson(`${baseUrl}/api/teams/${teamId}`, { method: 'DELETE', ...AUTH });
    expect(deleted.status).toBe(200);

    // Verify gone
    const gone = await fetchJson(`${baseUrl}/api/teams/${teamId}`, { ...AUTH });
    expect(gone.status).toBe(404);
  });
});
