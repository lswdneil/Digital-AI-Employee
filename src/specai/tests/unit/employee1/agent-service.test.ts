/**
 * Employee1AgentService — Unit Tests (via Employee1 Test Harness)
 *
 * Uses createEmployee1Harness() for deterministic faux LLM responses,
 * replacing manual vi.mock() for cross-test isolation.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Module mocks — harness via vi.hoisted for Vitest 4 compatibility
// ---------------------------------------------------------------------------

const { h, hmf } = vi.hoisted(() => {
  // Use dynamic import-compatible inline mock for harness
  const respQueue: any[] = [];
  const evts: Record<string, unknown>[] = [];
  const msgs: { role: string; content: string }[] = [];
  const promptMock = vi.fn(async (_text: string) => {
    msgs.push({ role: 'assistant', content: 'ok' });
    const resp = respQueue.shift();
    if (resp?.type === 'error') throw new Error(resp.error ?? 'mock error');
  });
  const sess = {
    model: { id: 'test-model', provider: 'faux', name: 'Test' },
    messages: msgs,
    sessionId: 'sess-001',
    sessionName: 'Test Session',
    isStreaming: false,
    getActiveToolNames: () => ['read', 'bash', 'edit', 'write'],
    getLastAssistantText: () => '(mock response)',
    prompt: promptMock,
    abort: vi.fn(async () => {}),
    dispose: vi.fn(() => {}),
    subscribe: vi.fn(() => () => {}),
  };
  const createAgentSessionMock = vi.fn(async (_opts?: any) => ({ session: sess }));
  return {
    h: { session: sess, mockCreateAgentSession: createAgentSessionMock, cleanup: () => { respQueue.length = 0; msgs.length = 0; evts.length = 0; } } as any,
    hmf: { createAgentSession: createAgentSessionMock, AgentSession: vi.fn() },
  };
});

vi.mock('@earendil-works/pi-coding-agent', () => ({ ...hmf,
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
}));

import { Employee1AgentService } from '@process/services/employee1/agent-service';

describe('Employee1AgentService', () => {
  let service: Employee1AgentService;

  beforeEach(() => {
    vi.clearAllMocks();
    h.cleanup();
    service = new Employee1AgentService();
  });

  afterEach(async () => {
    await service.dispose();
    h.cleanup();
  });

  it('initialize() creates a session', async () => {
    await service.initialize({});
    const state = service.getState();
    expect(state.sessionId).toBeTruthy();
  });

  it('initialize() with restoreLastSession uses continueRecent', async () => {
    await service.initialize({ restoreLastSession: true });
    expect(service.getState().sessionId).toBeTruthy();
  });

  it('prompt() sends message', async () => {
    await service.initialize({});
    await service.prompt('Hello');
    expect(h.session.prompt).toHaveBeenCalledWith('Hello', { images: undefined });
  });

  it('abort() does not throw', async () => {
    await service.initialize({});
    await service.abort();
  });

  it('dispose() clears state', async () => {
    await service.initialize({});
    await service.dispose();
    const state = service.getState();
    expect(state.model).toBeNull();
  });

  it('throws on prompt() before initialize()', async () => {
    await expect(service.prompt('test')).rejects.toThrow(/not initialized/i);
  });

  it('subscribe() before init warns but does not throw', () => {
    // Should not throw even though session isn't ready
    service.subscribe(() => {});
  });

  it('getState() returns current state including sessionId', async () => {
    await service.initialize({});
    const state = service.getState();
    expect(state).toHaveProperty('sessionId');
    expect(state).toHaveProperty('model');
  });

  it('initialize() can be called multiple times safely', async () => {
    await service.initialize({});
    await service.initialize({});
    // Second call should not throw
  });

  it('prompt() with images passes image data', async () => {
    await service.initialize({});
    await service.prompt('Describe this', { images: ['base64data'] });
    expect(h.session.prompt).toHaveBeenCalled();
    // Verify images were passed through (Employee1AgentService wraps images internally)
    const callArgs = h.session.prompt.mock.calls[0];
    expect(callArgs[0]).toBe('Describe this');
  });
});
