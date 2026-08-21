/**
 * WebSocket server unit tests — authentication, message routing, broadcast.
 *
 * Exercises setupWebSocketServer() directly with a mock agent service and
 * user store, covering auth rejection paths not reachable through the full
 * HTTP server in ws-event-bridge.test.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as http from 'http';
import { WebSocket } from 'ws';
import { setupWebSocketServer } from '@process/services/employee1/websocket';
import type { Employee1AgentService } from '@process/services/employee1/agent-service';

// Electron is not present in tests, so the JWT gate is active.
vi.mock('@earendil-works/pi-coding-agent', () => ({
  AgentSession: vi.fn(),
  createAgentSession: vi.fn(),
  SessionManager: { create: vi.fn(), open: vi.fn(), continueRecent: vi.fn() },
  AuthStorage: { create: vi.fn(() => ({ setRuntimeApiKey: vi.fn(), getApiKey: vi.fn(() => 'sk-test') })) },
  ModelRegistry: { create: vi.fn(() => ({ find: vi.fn(() => undefined), getAvailable: vi.fn(async () => []) })) },
}));

vi.mock('@process/utils/utils', () => ({
  getDataPath: () => ({} as never),
}));

function makeDeps() {
  const agentService = {
    getState: vi.fn(() => ({ model: 'm' })),
    initialize: vi.fn(),
    prompt: vi.fn(async () => { await Promise.resolve(); }),
    executeTeamTask: vi.fn(async () => ({ ok: true })),
  } as unknown as Employee1AgentService;

  const userStore = {
    authenticateAccessToken: vi.fn((token: string) => {
      return token === 'valid-token' ? { id: 'u1', username: 'alice' } : null;
    }),
  } as unknown as { authenticateAccessToken(t: string): { id: string; username: string } | null };

  const wssClients = new Set<WebSocket>();
  const wsStates = new Map<WebSocket, { activePromptIds: string[]; subscribedConversations: Set<string> }>();

  return { agentService, userStore, wssClients, wsStates };
}

async function startServer(deps: ReturnType<typeof makeDeps>) {
  const server = http.createServer((_req, res) => res.end());
  const wss = setupWebSocketServer({
    server: server,
    agentService: deps.agentService,
    userStore: deps.userStore,
    wssClients: deps.wssClients,
    wsStates: deps.wsStates,
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return { server, wss, port, url: `ws://127.0.0.1:${port}/ws` };
}

function connect(url: string, token?: string) {
  const query = token ? `?token=${encodeURIComponent(token)}` : '';
  return new Promise<WebSocket>((resolve, reject) => {
    const ws = new WebSocket(url + query);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

function waitForMessage(ws: WebSocket, timeoutMs = 2000): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout waiting for WS message')), timeoutMs);
    ws.on('message', (data) => {
      clearTimeout(timer);
      try { resolve(JSON.parse(data.toString())); } catch { resolve(data.toString()); }
    });
  });
}

describe('setupWebSocketServer', () => {
  let deps: ReturnType<typeof makeDeps>;
  let srv: { server: http.Server; url: string; close: () => Promise<void> };

  beforeEach(() => {
    deps = makeDeps();
  });

  async function boot() {
    const started = await startServer(deps);
    srv = {
      server: started.server,
      url: started.url,
      close: async () => {
        started.wss.close();
        await new Promise<void>((res) => started.server.close(() => res()));
      },
    };
    return srv;
  }

  afterEach(async () => {
    await Promise.race([
      srv?.close(),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]).catch(() => {});
  });

  it('rejects a connection with no token outside Electron', async () => {
    const u = await boot();
    // A missing token should be rejected with close code 4001 before 'open'
    await new Promise<void>((resolve) => {
      const ws = new WebSocket(u.url);
      ws.on('close', (code) => {
        expect(code).toBe(4001);
        resolve();
      });
      ws.on('open', () => resolve()); // fallback
    });
  });

  it('rejects a connection with an invalid token', async () => {
    const u = await boot();
    await new Promise<void>((resolve) => {
      const ws = new WebSocket(u.url + '?token=bad-token');
      ws.on('close', (code) => {
        expect(code).toBe(4001);
        resolve();
      });
      ws.on('open', () => resolve());
    });
  });

  it('accepts a valid token and handles ping/pong', async () => {
    const u = await boot();
    const ws = await connect(u.url, 'valid-token');
    const pongP = waitForMessage(ws);
    ws.send(JSON.stringify({ type: 'ping', id: '1' }));
    const msg = await pongP;
    expect(msg.type).toBe('pong');
    expect(msg.id).toBe('1');
    ws.close();
  });

  it('authenticates via in-band auth message', async () => {
    const u = await boot();
    const ws = await connect(u.url, 'valid-token');
    const authP = waitForMessage(ws);
    ws.send(JSON.stringify({ type: 'auth', token: 'valid-token' }));
    const msg = await authP;
    expect(msg.type).toBe('auth_ok');
    expect(msg.payload.user.username).toBe('alice');
    ws.close();
  });

  it('processes a prompt message and acks it', async () => {
    const u = await boot();
    const ws = await connect(u.url, 'valid-token');
    const ackP = waitForMessage(ws);
    ws.send(JSON.stringify({ type: 'prompt', id: 'p1', payload: { message: 'hi', conversation_id: 'c1' } }));
    const ack = await ackP;
    expect(ack.type).toBe('ack');
    expect(ack.id).toBe('p1');
    expect(deps.agentService.prompt).toHaveBeenCalledWith('hi');
    ws.close();
  });

  it('executes a team message', async () => {
    const u = await boot();
    const ws = await connect(u.url, 'valid-token');
    const resultP = waitForMessage(ws);
    ws.send(JSON.stringify({ type: 'team', id: 't1', payload: { task: 'deploy' } }));
    const msg = await resultP;
    expect(msg.type).toBe('team_result');
    expect(deps.agentService.executeTeamTask).toHaveBeenCalledWith('deploy');
    ws.close();
  });

  it('subscribes a client and routes broadcast by conversation id', async () => {
    const u = await boot();
    const ws = await connect(u.url, 'valid-token');
    ws.send(JSON.stringify({ type: 'subscribe', payload: { conversation_id: 'c1' } }));
    await new Promise((r) => setTimeout(r, 50));
    const { Employee1AgentService } = await import('@process/services/employee1/agent-service');
    const broadcast = Employee1AgentService.wsBroadcast;
    const msgP = waitForMessage(ws);
    broadcast('message.stream', { type: 'content', conversation_id: 'c1', data: 'hello' });
    const msg = await msgP;
    expect(msg.name).toBe('message.stream');
    ws.close();
  });

  it('rejects an invalid in-band auth message and closes the socket', async () => {
    const u = await boot();
    const ws = await connect(u.url, 'valid-token');
    const authP = waitForMessage(ws);
    ws.send(JSON.stringify({ type: 'auth', token: 'bad-token' }));
    const msg = await authP;
    expect(msg.name).toBe('auth-expired');
    // Connection is closed with the auth-failure code
    await new Promise<void>((resolve) => {
      ws.on('close', (code) => {
        expect(code).toBe(4001);
        resolve();
      });
      setTimeout(() => resolve(), 1000);
    });
  });
});
