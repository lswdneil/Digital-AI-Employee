/**
 * Integration test: POST /messages → WebSocket message.stream bridge
 *
 * Tests the 3-layer event pipeline that was previously broken:
 *   Layer 1: POST /api/conversations/:id/messages stores message
 *   Layer 2: handler calls agentService.prompt()
 *   Layer 3: Pi SDK events forwarded via wsBroadcast → WebSocket clients
 *
 * Uses a REAL Employee1AgentService + REAL server, with only the Pi SDK mocked.
 * This catches regressions where Pi SDK events fail to reach the frontend.
 */

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import * as http from 'http';
import { WebSocket } from 'ws';

// ---------------------------------------------------------------------------
// Pi SDK mock — fires real events through subscribe() so setupEventForwarding
// and wsBroadcast are exercised end-to-end.
// ---------------------------------------------------------------------------

/** Captured subscribe() callbacks from the real agentService's setupEventForwarding */
const subscribeCallbacks: Array<(event: Record<string, unknown>) => void> = [];

const mockSession = {
  sessionId: 'test-ws-session-001',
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
    // Return cleanup function
    return () => {
      const idx = subscribeCallbacks.indexOf(cb);
      if (idx >= 0) subscribeCallbacks.splice(idx, 1);
    };
  }),
  prompt: vi.fn(async (_msg: string, _opts?: unknown) => {
    // Simulate Pi SDK emitting events after a prompt call.
    // This exercises the real setupEventForwarding → wsBroadcast path.
    for (const cb of subscribeCallbacks) {
      cb({ type: 'text', content: 'Hello from mock LLM', delta: 'Hello' });
    }
    for (const cb of subscribeCallbacks) {
      cb({ type: 'text', content: 'Hello from mock LLM world', delta: ' world' });
    }
    for (const cb of subscribeCallbacks) {
      cb({ type: 'finish', content: '', finishReason: 'stop' });
    }
  }),
};

vi.mock('@earendil-works/pi-coding-agent', () => ({
  createAgentSession: vi.fn(async (_opts: unknown) => ({ session: mockSession })),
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

// Mock auth to avoid loading native better-sqlite3 on Windows
vi.mock('@process/services/employee1/auth', () => ({
  UserStore: vi.fn(function () {
    return {
      needsSetup: vi.fn(() => true),
      setupFirstUser: vi.fn(() => ({
        success: true,
        tokens: {
          accessToken: 'mock-token',
          refreshToken: 'mock-refresh',
          tokenType: 'Bearer',
          expiresIn: 3600,
        },
        user: { id: 'admin', username: 'admin' },
      })),
      login: vi.fn(() => ({
        success: true,
        tokens: {
          accessToken: 'mock-token',
          refreshToken: 'mock-refresh',
          tokenType: 'Bearer',
          expiresIn: 3600,
        },
        user: { id: 'admin', username: 'admin' },
      })),
      authenticateAccessToken: vi.fn(() => ({
        id: 'admin',
        username: 'admin',
      })),
      refreshTokens: vi.fn(() => ({
        success: true,
        tokens: {
          accessToken: 'mock-token',
          refreshToken: 'mock-refresh',
          tokenType: 'Bearer',
          expiresIn: 3600,
        },
      })),
      logout: vi.fn(),
      changePassword: vi.fn(() => ({ success: true })),
      changeUsername: vi.fn(() => ({ success: true })),
      generateQrToken: vi.fn(() => ({ token: 'mock-qr-token' })),
      getUserCount: vi.fn(() => 1),
    };
  }),
}));

// Mock utils to avoid filesystem issues in test
vi.mock('@process/utils/utils', () => ({
  getDataPath: vi.fn(() => {
    const os = require('os');
    const path = require('path');
    const dir = path.join(os.tmpdir(), `e1-ws-test-${Date.now()}`);
    try {
      require('fs').mkdirSync(dir, { recursive: true });
    } catch {}
    return dir;
  }),
}));

// ---------------------------------------------------------------------------
// Import real modules (after mocks are set up)
// ---------------------------------------------------------------------------

import { Employee1AgentService } from '@process/services/employee1/agent-service';
import { startEmployee1Server } from '@process/services/employee1/server';
import { UserStore } from '@process/services/employee1/auth';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fetchJson(
  url: string,
  options?: http.RequestOptions & { body?: string },
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const req = http.request(url, options ?? { method: 'GET' }, (res) => {
      let data = '';
      res.on('data', (chunk: string) => (data += chunk));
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

function authHeaders(): http.RequestOptions {
  return { headers: { Authorization: 'Bearer mock-token' } };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('POST /messages → WebSocket event bridge', () => {
  let server: { port: number; close: () => Promise<void> };
  let baseUrl: string;
  let agentService: Employee1AgentService;

  beforeAll(async () => {
    vi.clearAllMocks();
    subscribeCallbacks.length = 0;

    // Create a REAL agentService
    agentService = new Employee1AgentService();

    // Pre-initialize with a model so the conversations handler skips ProviderPool
    await agentService.initialize({
      model: { id: 'test-model', provider: 'test', name: 'Test Model' } as any,
    });

    // Create a mock UserStore to avoid native SQLite module loading
    const mockUserStore = new (UserStore as any)();

    // Start a REAL server — this sets wsBroadcast and wires up everything
    server = await startEmployee1Server(agentService, mockUserStore);
    baseUrl = `http://127.0.0.1:${server.port}`;
  }, 10000);

  afterAll(async () => {
    if (agentService) await agentService.dispose();
    if (server) {
      await Promise.race([
        server.close(),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]);
    }
  }, 5000);

  it('creates a conversation via HTTP', async () => {
    const { status, body } = await fetchJson(`${baseUrl}/api/conversations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer mock-token',
      },
      body: JSON.stringify({ title: 'WS Bridge Test' }),
    });
    expect(status).toBe(200);
    expect((body as any).success).toBe(true);
    expect((body as any).data?.id).toBeTruthy();
  });

  it('sends message → WebSocket receives message.stream events', async () => {
    // 1. Create a conversation
    const createRes = await fetchJson(`${baseUrl}/api/conversations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer mock-token',
      },
      body: JSON.stringify({ title: 'Event Bridge Test' }),
    });
    const convId = (createRes.body as any).data?.id;
    expect(convId).toBeTruthy();

    // 2. Connect WebSocket. The server requires a valid JWT outside Electron;
    //    auth is mocked above so 'mock-token' authenticates.
    const wsUrl = `ws://127.0.0.1:${server.port}/ws?token=mock-token`;
    const ws = new WebSocket(wsUrl);

    // 3. Collect WebSocket messages into a promise
    const wsMessages: unknown[] = [];
    const wsPromise = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Timeout: WebSocket did not receive message.stream within 5s'));
      }, 5000);

      ws.on('open', () => {
        // 4. Send the message AFTER WebSocket is connected
        fetchJson(`${baseUrl}/api/conversations/${convId}/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer mock-token',
          },
          body: JSON.stringify({ content: 'Hello, Employee #1!' }),
        }).catch(reject);
      });

      ws.on('message', (data: Buffer) => {
        try {
          const msg = JSON.parse(data.toString());
          wsMessages.push(msg);

          // We expect message.stream events with type 'finish' as the last event
          if (msg.name === 'message.stream' && msg.data?.type === 'finish') {
            clearTimeout(timeout);
            ws.close();
            resolve();
          }
        } catch {
          // Ignore parse errors (e.g., pong messages)
        }
      });

      ws.on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });

    await wsPromise;

    // 5. Verify the events
    // WebSocket message structure:
    //   { name: 'message.stream', data: { type, conversation_id, data: { type, content, ... } } }
    // The outer 'data' is the bridge wrapper, inner 'data' is the original Pi SDK event.
    const streamEvents = wsMessages.filter(
      (m: any) => m.name === 'message.stream',
    );
    expect(streamEvents.length).toBeGreaterThanOrEqual(3);

    // Pooled conversations broadcast under the conversation's own id; the
    // main-session forwarder (which shares the same mock session in tests)
    // may also emit with its own id — filter to this conversation's events.
    const eventsForConv = streamEvents.filter((m: any) => m.data?.conversation_id === convId);
    expect(eventsForConv.length).toBeGreaterThanOrEqual(3);

    // First event should be 'text' (original Pi SDK type, not translated)
    const firstBridge = (eventsForConv as any[])[0];
    const firstPayload = firstBridge.data; // { type, conversation_id, msg_id, data }
    expect(firstPayload.type).toBe('text');
    // data contains the full Pi SDK event object
    expect((firstPayload.data as any)?.content).toContain('mock LLM');

    // Events should carry the HTTP conversation_id (not Pi SDK sessionId)
    expect(firstPayload.conversation_id).toBeTruthy();
    expect(firstPayload.conversation_id).toBe(convId);

    // Events should carry msg_id for the frontend's dedup logic
    expect(firstPayload.msg_id).toBeTruthy();

    // Last event should be 'finish'
    const lastBridge = (eventsForConv as any[]).at(-1);
    const lastPayload = lastBridge.data;
    expect(lastPayload.type).toBe('finish');
  }, 10000);

  it('Pi SDK subscribe callback was registered (setupEventForwarding works)', () => {
    // The real agentService.setupEventForwarding() calls session.subscribe(),
    // which we mocked to push into subscribeCallbacks
    expect(subscribeCallbacks.length).toBeGreaterThanOrEqual(1);
    expect(mockSession.subscribe).toHaveBeenCalled();
  });

  it('prompt() was called on the agent service', () => {
    // The mock session's prompt should have been called.
    // Note: agent-service wraps user message with system context (handoff targets),
    // so the raw prompt contains 'Hello, Employee #1!' as part of a larger string.
    expect(mockSession.prompt).toHaveBeenCalled();
    const firstCallArg = mockSession.prompt.mock.calls[0][0];
    expect(firstCallArg).toContain('Hello, Employee #1!');
  });

  it('on prompt error, wsBroadcast error event is emitted', async () => {
    // Directly call agentService.prompt() with a failing mock.
    // This tests that the catch block in prompt() emits an error event
    // via wsBroadcast before re-throwing.
    const originalPrompt = mockSession.prompt;
    mockSession.prompt = vi.fn(async () => {
      throw new Error('Simulated API failure');
    });

    // Collect wsBroadcast events
    const errorEvents: any[] = [];
    const originalWsBroadcast = Employee1AgentService.wsBroadcast;
    Employee1AgentService.wsBroadcast = (type: string, payload: unknown) => {
      if (type === 'message.stream' && (payload as any)?.type === 'error') {
        errorEvents.push(payload);
      }
      // Still forward to the real broadcast
      originalWsBroadcast?.(type, payload);
    };

    // Call prompt() — it will throw, but we catch it
    try {
      agentService.setConversationId('error-test-conv-id');
      await agentService.prompt('trigger error');
    } catch {
      // Expected — prompt re-throws after emitting error event
    }

    // Verify error event was emitted via wsBroadcast
    expect(errorEvents.length).toBeGreaterThanOrEqual(1);
    const errorEvent = errorEvents[0];
    expect(errorEvent.type).toBe('error');
    expect(errorEvent.conversation_id).toBe('error-test-conv-id');
    // Error data format: { error: 'Simulated API failure' }
    expect((errorEvent.data as any)?.error).toContain('Simulated API failure');

    // Restore
    Employee1AgentService.wsBroadcast = originalWsBroadcast;
    mockSession.prompt = originalPrompt;
  });
});
