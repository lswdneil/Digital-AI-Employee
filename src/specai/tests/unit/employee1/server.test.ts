/**
 * Employee1 Server — Contract Tests (mocked Pi SDK + agent-service)
 *
 * Tests HTTP endpoint routing, response formats, FS operations, and WebSocket.
 * Uses a single server instance shared across all test groups.
 */

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import * as http from 'http';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import { WebSocket } from 'ws';

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock('@earendil-works/pi-coding-agent', () => ({
  AgentSession: vi.fn(),
  createAgentSession: vi.fn(),
  SessionManager: { create: vi.fn(), open: vi.fn(), continueRecent: vi.fn() },
  AuthStorage: { create: vi.fn(() => ({ setRuntimeApiKey: vi.fn(), getApiKey: vi.fn(() => 'sk-test') })) },
  ModelRegistry: { create: vi.fn(() => ({ find: vi.fn(() => undefined), getAvailable: vi.fn(async () => []) })) },
}));

// Use a stable temp dir so stateful handlers (like teams) can persist data
// across multiple requests within the same test suite.
// Must be a getter function because vi.mock() factory is hoisted above const declarations.
let _e1DataDir: string;
vi.mock('@process/utils/utils', () => ({
  getDataPath: vi.fn(() => {
    if (!_e1DataDir) {
      _e1DataDir = path.join(os.tmpdir(), `e1-server-test-${Date.now()}`);
      try { fs.mkdirSync(_e1DataDir, { recursive: true }); } catch {}
    }
    return _e1DataDir;
  }),
}));

const mockGetState = vi.fn(() => ({
  model: null, modelProvider: null, isStreaming: false, messageCount: 0,
  sessionId: '', sessionName: undefined, activeTools: [], retryAttempt: 0,
  isCompacting: false, memoryUsageBytes: undefined,
}));

const mockGetBackendStatus = vi.fn(() => ({
  running: true, agentType: 'employee1', model: 'test-model',
}));

vi.mock('@process/services/employee1/agent-service', () => ({
  Employee1AgentService: vi.fn(function() {
    return {
      getState: mockGetState,
      getBackendStatus: mockGetBackendStatus,
      initialize: vi.fn(),
      prompt: vi.fn(),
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
      executeTeamTask: vi.fn(),
      subscribe: vi.fn(() => vi.fn()),
      initChannels: vi.fn(),
      initCronScheduler: vi.fn(),
      initEmailWatcher: vi.fn(),
      initGitSync: vi.fn(),
      syncCronJobs: vi.fn(),
      syncProviderApiKeys: vi.fn(() => Promise.resolve()),
      channelManager: { getPlugin: vi.fn() },
      cronScheduler: { onTask: vi.fn(), startAll: vi.fn(), removeTask: vi.fn() },
    };
  }),
}));

// Mock auth to avoid loading native better-sqlite3 on Windows.
// The auth route tests rely on in-memory UserStore, not real SQLite.
vi.mock('@process/services/employee1/auth', () => ({
  UserStore: vi.fn(function() {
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



import { startEmployee1Server } from '@process/services/employee1/server';
import { Employee1AgentService } from '@process/services/employee1/agent-service';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function authHeaders(): http.RequestOptions {
  return { headers: { 'Authorization': 'Bearer mock-token' } };
}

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

// ---------------------------------------------------------------------------
// Tests — single server instance for all groups
// ---------------------------------------------------------------------------

describe('Employee1 Server', () => {
  let server: { port: number; close: () => Promise<void> };
  let baseUrl: string;
  const fsTmpDir = path.join(os.tmpdir(), `e1-fs-test-${Date.now()}`);

  beforeAll(async () => {
    vi.clearAllMocks();
    fs.mkdirSync(fsTmpDir, { recursive: true });
    fs.writeFileSync(path.join(fsTmpDir, 'hello.txt'), 'Hello World', 'utf-8');
    const agentService = new Employee1AgentService();
    server = await startEmployee1Server(agentService as any);
    baseUrl = `http://127.0.0.1:${server.port}`;
  }, 10000);

  afterAll(async () => {
    fs.rmSync(fsTmpDir, { recursive: true, force: true });
    try { if (_e1DataDir) fs.rmSync(_e1DataDir, { recursive: true, force: true }); } catch {}
    // Wrap close in a timeout to prevent hanging the test suite
    await Promise.race([
      server.close(),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
  }, 5000);

  function postFS(endpoint: string, body: any): Promise<{ status: number; body: any }> {
    return fetchJson(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify(body),
    });
  }

  // -- Lifecycle -----------------------------------------------------------

  it('starts and returns a port number', () => {
    expect(server.port).toBeGreaterThan(0);
  });

  // -- REST API endpoints --------------------------------------------------

  it('GET /api/agents returns 200 with agents array', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/agents`, authHeaders());
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
  });

  it('GET /api/providers returns 200 with providers array', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/providers`, authHeaders());
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  it('GET /api/conversations returns 200 with paginated conversation list', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/conversations`, authHeaders());
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toHaveProperty('items');
    expect(body.data).toHaveProperty('total');
    expect(body.data).toHaveProperty('has_more');
    expect(Array.isArray(body.data.items)).toBe(true);
  });

  it('POST /api/conversations creates a conversation', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify({ title: 'Test Chat' }),
    });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data?.id).toBeTruthy();
  });

  it('GET /api/conversations/active-count returns count', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/conversations/active-count`, authHeaders());
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  it('GET /api/assistants returns 200 with assistants', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/assistants`, authHeaders());
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  it('GET /api/auth/status returns auth status', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/auth/status`);
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  it('GET /api/settings/client returns settings', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/settings/client`, authHeaders());
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  it('POST /api/employee1/team/execute triggers team task', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/employee1/team/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify({ task: 'test task' }),
    });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  it('POST /api/providers adds a provider', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/providers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify({
        id: 'test-provider', platform: 'openai', name: 'Test',
        base_url: 'https://api.openai.com', api_key: 'sk-test', models: ['gpt-4o'],
      }),
    });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  it('POST /api/agents/custom creates a custom agent', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/agents/custom`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify({ name: 'Test Agent', command: 'echo hi' }),
    });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.name).toBe('Test Agent');
    expect(body.data.id).toBeTruthy();
  });

  // -- Team API endpoints -------------------------------------------------

  let createdTeamId: string;
  let createdSlotId: string;

  it('POST /api/teams creates a team', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/teams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify({
        name: 'Test Team',
        agents: [{ name: 'Leader', role: 'lead', backend: 'openclaw', model: 'default' }],
      }),
    });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toBeTruthy();
    expect(body.data.id).toBeTruthy();
    expect(body.data.name).toBe('Test Team');
    expect(Array.isArray(body.data.agents)).toBe(true);
    expect(body.data.agents.length).toBe(1);
    expect(body.data.agents[0].role).toBe('leader');
    expect(body.data.agents[0].conversation_id).toBeTruthy();
    createdTeamId = body.data.id;
    createdSlotId = body.data.agents[0].slot_id;
  });

  it('GET /api/teams?user_id=... returns created team', async () => {
    // Without user_id param should return all teams
    const { status, body } = await fetchJson(`${baseUrl}/api/teams`, authHeaders());
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
    const created = body.data.find((t: any) => t.id === createdTeamId);
    expect(created).toBeTruthy();
    expect(created.name).toBe('Test Team');
  });

  it('GET /api/teams/:id returns single team', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/teams/${createdTeamId}`, authHeaders());
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.id).toBe(createdTeamId);
    expect(body.data.name).toBe('Test Team');
  });

  it('GET /api/teams/:id returns 404 for missing team', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/teams/nonexistent-team`, authHeaders());
    // The handler falls through to the 404 handler in server.ts
    expect(status).toBe(404);
    expect(body.success).toBe(false);
  });

  it('PATCH /api/teams/:id/name renames team', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/teams/${createdTeamId}/name`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify({ name: 'Renamed Team' }),
    });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.name).toBe('Renamed Team');
  });

  it('POST /api/teams/:id/agents adds agent', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/teams/${createdTeamId}/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify({ name: 'Teammate1', role: 'teammate', backend: 'codex', model: 'default' }),
    });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.added_slot_id).toBeTruthy();
    expect(body.data.agents.length).toBe(2);
  });

  it('DELETE /api/teams/:id/agents/:slot_id removes agent', async () => {
    // First get the team to find slot_id of the non-leader agent
    const getRes = await fetchJson(`${baseUrl}/api/teams/${createdTeamId}`, authHeaders());
    const nonLeader = getRes.body.data.agents.find((a: any) => a.role !== 'leader');
    expect(nonLeader).toBeTruthy();

    const { status, body } = await fetchJson(`${baseUrl}/api/teams/${createdTeamId}/agents/${nonLeader.slot_id}`, {
      method: 'DELETE',
      headers: { 'Authorization': 'Bearer mock-token' },
    });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  it('PATCH /api/teams/:id/agents/:slot_id/name renames agent', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/teams/${createdTeamId}/agents/${createdSlotId}/name`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify({ new_name: 'New Leader Name' }),
    });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.agent_name).toBe('New Leader Name');
  });

  it('POST /api/teams/:id/session-mode sets session mode', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/teams/${createdTeamId}/session-mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify({ session_mode: 'auto' }),
    });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.session_mode).toBe('auto');
  });

  it('DELETE /api/teams/:id deletes team', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/teams/${createdTeamId}`, {
      method: 'DELETE',
      headers: { 'Authorization': 'Bearer mock-token' },
    });
    expect(status).toBe(200);
    expect(body.success).toBe(true);

    // Verify it's gone
    const getRes = await fetchJson(`${baseUrl}/api/teams/${createdTeamId}`, authHeaders());
    expect(getRes.status).toBe(404);
  });

  it('POST /api/teams returns error for missing name', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/teams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      body: JSON.stringify({ agents: [] }),
    });
    expect(status).toBe(400);
    expect(body.success).toBe(false);
    expect(body.error).toBeTruthy();
  });

  it('returns 404 for unknown routes', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/nonexistent`, authHeaders());
    expect(status).toBe(404);
    expect(body.success).toBe(false);
    expect(body.error).toBeTruthy();
  });

  // -- Response format contract --------------------------------------------

  it('all responses include success field', async () => {
    const endpoints = [
      '/api/agents', '/api/providers', '/api/conversations',
      '/api/assistants', '/api/auth/status', '/api/settings/client',
    ];
    for (const endpoint of endpoints) {
      const { status, body } = await fetchJson(`${baseUrl}${endpoint}`, authHeaders());
      expect(status).toBe(200);
      expect(body).toHaveProperty('success');
    }
  });

  // -- FS Endpoints --------------------------------------------------------
  // Note: saveAssistants/providers ENOENT warnings are expected because
  // the mock getDataPath returns a fresh temp dir that's cleaned up.

  it('POST /api/fs/dir lists directory contents', async () => {
    const { status, body } = await postFS('/api/fs/dir', { dir: fsTmpDir });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.length).toBeGreaterThanOrEqual(1);
    expect(body.data.find((e: any) => e.name === 'hello.txt')).toBeTruthy();
  });

  it('POST /api/fs/list returns flat file list', async () => {
    const { status, body } = await postFS('/api/fs/list', { root: fsTmpDir });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
  });

  it('POST /api/fs/read reads file content', async () => {
    const { status, body } = await postFS('/api/fs/read', { path: path.join(fsTmpDir, 'hello.txt') });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toBe('Hello World');
  });

  it('POST /api/fs/read returns 404 for missing file', async () => {
    const { status, body } = await postFS('/api/fs/read', { path: path.join(fsTmpDir, 'nonexistent.txt') });
    expect(status).toBe(404);
    expect(body.success).toBe(false);
    expect(body.error).toMatch(/not found/i);
  });

  it('POST /api/fs/write creates a file', async () => {
    const filePath = path.join(fsTmpDir, 'new-file.txt');
    const { status, body } = await postFS('/api/fs/write', { path: filePath, data: 'new content' });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(fs.existsSync(filePath)).toBe(true);
    expect(fs.readFileSync(filePath, 'utf-8')).toBe('new content');
    fs.unlinkSync(filePath);
  });

  it('POST /api/fs/metadata returns file info', async () => {
    const { status, body } = await postFS('/api/fs/metadata', { path: path.join(fsTmpDir, 'hello.txt') });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.name).toBe('hello.txt');
    expect(body.data.size).toBe(11);
    expect(body.data.isDirectory).toBe(false);
  });

  it('POST /api/fs/metadata returns 404 for missing path', async () => {
    const { status, body } = await postFS('/api/fs/metadata', { path: path.join(fsTmpDir, 'nope') });
    expect(status).toBe(404);
    expect(body.success).toBe(false);
  });

  it('POST /api/fs/temp creates temp file path', async () => {
    const { status, body } = await postFS('/api/fs/temp', { file_name: 'test-tmp.txt' });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(typeof body.data).toBe('string');
    expect(body.data).toMatch(/test-tmp\.txt$/);
  });

  it('POST /api/fs/read-buffer returns base64 content', async () => {
    const { status, body } = await postFS('/api/fs/read-buffer', { path: path.join(fsTmpDir, 'hello.txt') });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(typeof body.data).toBe('string');
    const decoded = Buffer.from(body.data, 'base64').toString('utf-8');
    expect(decoded).toBe('Hello World');
  });

  it('POST /api/fs/rename renames a file', async () => {
    const oldPath = path.join(fsTmpDir, 'rename-src.txt');
    const newName = 'rename-dst.txt';
    const newPath = path.join(fsTmpDir, newName);
    fs.writeFileSync(oldPath, 'rename test', 'utf-8');
    const { status, body } = await postFS('/api/fs/rename', { path: oldPath, new_name: newName });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(fs.existsSync(newPath)).toBe(true);
    expect(fs.existsSync(oldPath)).toBe(false);
    fs.unlinkSync(newPath);
  });

  it('POST /api/fs/remove deletes a file', async () => {
    const filePath = path.join(fsTmpDir, 'to-delete.txt');
    fs.writeFileSync(filePath, 'bye', 'utf-8');
    const { status, body } = await postFS('/api/fs/remove', { path: filePath });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(fs.existsSync(filePath)).toBe(false);
  });

  it('POST /api/fs/remove returns 404 for missing file', async () => {
    const { status, body } = await postFS('/api/fs/remove', { path: path.join(fsTmpDir, 'ghost') });
    expect(status).toBe(404);
    expect(body.success).toBe(false);
  });

  it('POST /api/fs/dir returns error for invalid directory', async () => {
    const { status, body } = await postFS('/api/fs/dir', { dir: path.join(fsTmpDir, 'nonexistent') });
    expect(status).toBe(500);
    expect(body.success).toBe(false);
  });

  it('POST /api/fs/image-base64 reads image as base64', async () => {
    const imgPath = path.join(fsTmpDir, 'test.png');
    const pngBuffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    fs.writeFileSync(imgPath, pngBuffer);
    const { status, body } = await postFS('/api/fs/image-base64', { path: imgPath });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(typeof body.data).toBe('string');
    expect(body.data).toMatch(/^data:image\/png;base64,/);
    fs.unlinkSync(imgPath);
  });

  it('POST /api/fs/getFilesByDir works like dir', async () => {
    const { status, body } = await postFS('/api/fs/getFilesByDir', { dir: fsTmpDir });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  // -- WebSocket -----------------------------------------------------------

  it('WebSocket connects and receives pong', async () => {
    // The server now requires a valid JWT for WebSocket connections outside
    // Electron. The auth module is mocked above with authenticateAccessToken
    // always returning a user, so any token string authenticates — carry one
    // in the URL to exercise the authenticated path.
    const wsUrl = `ws://127.0.0.1:${server.port}/ws?token=mock-token`;
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timeout = setTimeout(() => { ws.close(); reject(new Error('WebSocket timeout')); }, 5000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'ping', id: '1', payload: {} }));
      });
      ws.on('message', (data: Buffer) => {
        try {
          const msg = JSON.parse(data.toString());
          expect(msg.type).toBe('pong');
          clearTimeout(timeout);
          ws.close();
          resolve();
        } catch (e) {
          clearTimeout(timeout);
          reject(e);
        }
      });
      ws.on('error', (err) => { clearTimeout(timeout); reject(err); });
    });
  }, 5000);

  // -- JWT enforcement on /api/* (regression: setup dialog 401) ------------

  describe('JWT enforcement on /api/*', () => {
    const providerPayload = JSON.stringify({
      name: 'deepseek',
      platform: 'deepseek',
      base_url: 'https://api.deepseek.com/v1',
      api_key: 'sk-test',
      models: ['deepseek-chat'],
    });

    it('POST /api/providers without token returns 401 (setup dialog raw-fetch bug)', async () => {
      const { status, body } = await fetchJson(`${baseUrl}/api/providers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: providerPayload,
      });
      expect(status).toBe(401);
      expect(body.success).toBe(false);
    });

    it('GET /api/providers without token returns 401 (setup-dialog provider check would misjudge)', async () => {
      const { status } = await fetchJson(`${baseUrl}/api/providers`, { method: 'GET' });
      expect(status).toBe(401);
    });

    it('POST /api/providers with token returns 200', async () => {
      const { status, body } = await fetchJson(`${baseUrl}/api/providers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
        body: providerPayload,
      });
      expect(status).toBe(200);
      expect(body.success).toBe(true);
    });
  });
});
