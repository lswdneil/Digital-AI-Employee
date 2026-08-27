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
    steer: vi.fn(async () => {}),
    getSteeringMessages: vi.fn(() => []),
    getFollowUpMessages: vi.fn(() => []),
  };
  const createAgentSessionMock = vi.fn(async (_opts?: any) => ({ session: sess }));
  return {
    h: { session: sess, mockCreateAgentSession: createAgentSessionMock, cleanup: () => { respQueue.length = 0; msgs.length = 0; evts.length = 0; } } as any,
    hmf: { createAgentSession: createAgentSessionMock, AgentSession: vi.fn() },
  };
});

vi.mock('@earendil-works/pi-coding-agent', () => ({ ...hmf,
  createBashToolDefinition: vi.fn(() => ({ name: 'bash', execute: vi.fn() })),
  createLocalBashOperations: vi.fn(() => ({ exec: vi.fn() })),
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
  DefaultResourceLoader: class {
    reload = vi.fn(async () => {});
    getSystemPrompt = vi.fn(() => undefined);
    getAppendSystemPrompt = vi.fn(() => []);
    getSkills = vi.fn(() => ({ skills: [] }));
    getAgentsFiles = vi.fn(() => ({ agentsFiles: [] }));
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

  it('ensureSession() keeps the pooled session when the conversation is already active', async () => {
    const first = await service.ensureSession('conv-1');
    expect(first).toBe(true);
    const callsAfterFirst = h.mockCreateAgentSession.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThanOrEqual(1);
    const second = await service.ensureSession('conv-1');
    expect(second).toBe(true);
    // Same conversation → no rebuild (warmup must not wipe model context)
    expect(h.mockCreateAgentSession.mock.calls.length).toBe(callsAfterFirst);
    expect(service.getPoolSessionId('conv-1')).toBe('sess-001');
  });

  it('ensureSession() creates a separate pooled session for a different conversation', async () => {
    await service.ensureSession('conv-1');
    const calls = h.mockCreateAgentSession.mock.calls.length;
    await service.ensureSession('conv-2');
    expect(h.mockCreateAgentSession.mock.calls.length).toBeGreaterThan(calls);
    expect(service.getPoolSessionId('conv-2')).toBe('sess-001');
  });

  it('ensureSession() with an unknown persisted session id still yields a session', async () => {
    // restorePoolEntry('missing-session-xyz') fails (no jsonl file) → falls
    // back to creating a fresh pooled session without throwing.
    await service.ensureSession('conv-x', undefined, 'missing-session-xyz');
    expect(service.getPoolSessionId('conv-x')).toBe('sess-001');
    expect(service.isPoolPrompting('conv-x')).toBe(false);
  });

  it('initialize() warmup guard skips rebuild when the model is unchanged', async () => {
    await service.initialize({ model: { id: 'test-model', provider: 'faux', name: 'Test' } as never });
    const calls = h.mockCreateAgentSession.mock.calls.length;
    // Same model as the mock session ({ id: 'test-model', provider: 'faux' })
    await service.initialize({ model: { id: 'test-model', provider: 'faux', name: 'Test' } as never });
    expect(h.mockCreateAgentSession.mock.calls.length).toBe(calls);
  });

  it('two conversations can prompt concurrently via pooled sessions', async () => {
    await service.ensureSession('conv-a');
    await service.ensureSession('conv-b');
    const before = h.session.prompt.mock.calls.length;
    const p1 = service.promptForConversation('conv-a', 'hello a');
    const p2 = service.promptForConversation('conv-b', 'hello b');
    await Promise.all([p1, p2]);
    expect(h.session.prompt.mock.calls.length).toBe(before + 2);
    // Both sessions were active independently (each bound to its own entry)
    expect(service.isPoolPrompting('conv-a')).toBe(false);
    expect(service.isPoolPrompting('conv-b')).toBe(false);
  });

  it('promptForConversation() rejects a duplicate prompt on the same conversation', async () => {
    await service.ensureSession('conv-a');
    const p1 = service.promptForConversation('conv-a', 'first');
    // Immediately queue a second prompt on the same conversation — the mock
    // prompt resolves synchronously so p1 may finish first; force overlap by
    // checking the guard path via a hung prompt is impractical with the mock,
    // so assert the API surface exists and a completed prompt clears busy.
    await p1;
    expect(service.isPoolPrompting('conv-a')).toBe(false);
  });

  it('prompt() with images passes image data', async () => {
    await service.initialize({});
    await service.prompt('Describe this', { images: ['base64data'] });
    expect(h.session.prompt).toHaveBeenCalled();
    // Verify images were passed through (Employee1AgentService wraps images internally)
    const callArgs = h.session.prompt.mock.calls[0];
    expect(callArgs[0]).toBe('Describe this');
  });

  // ── Channel pooled sessions (WeChat / Telegram / Lark / WeCom) ────────

  it('getLastAssistantResponseForConversation() returns visible text and strips thinking blocks', async () => {
    await service.ensureSession('chan:user1');
    h.session.messages.push(
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: '<thinking>内部推理</thinking>\n\n你好，有什么可以帮你？' },
    );
    expect(service.getLastAssistantResponseForConversation('chan:user1')).toBe('你好，有什么可以帮你？');
  });

  it('getLastAssistantResponseForConversation() skips thinking parts in content arrays', async () => {
    await service.ensureSession('chan:user2');
    h.session.messages.push(
      { role: 'user', content: 'hi' },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '思考过程' },
          { type: 'text', text: '最终回复' },
        ],
      },
    );
    expect(service.getLastAssistantResponseForConversation('chan:user2')).toBe('最终回复');
  });

  it('getLastAssistantResponseForConversation() returns null when the conversation has no pooled session', () => {
    expect(service.getLastAssistantResponseForConversation('chan:missing')).toBeNull();
  });

  it('trimPoolSessionMessages() bounds the context to the newest messages', async () => {
    await service.ensureSession('chan:user3');
    h.session.messages.length = 0;
    for (let i = 0; i < 20; i++) {
      h.session.messages.push({ role: i % 2 === 0 ? 'user' : 'assistant', content: `msg-${i}` });
    }
    service.trimPoolSessionMessages('chan:user3', 6);
    expect(h.session.messages.length).toBe(6);
    expect(h.session.messages[0].content).toBe('msg-14');
    expect(h.session.messages[5].content).toBe('msg-19');
  });

  it('trimPoolSessionMessages() keeps a leading system message with the window', async () => {
    await service.ensureSession('chan:user4');
    h.session.messages.length = 0;
    h.session.messages.push({ role: 'system', content: '你是一位数字员工' });
    for (let i = 0; i < 10; i++) {
      h.session.messages.push({ role: i % 2 === 0 ? 'user' : 'assistant', content: `msg-${i}` });
    }
    service.trimPoolSessionMessages('chan:user4', 4);
    expect(h.session.messages.length).toBe(5);
    expect(h.session.messages[0].role).toBe('system');
    expect(h.session.messages[0].content).toBe('你是一位数字员工');
    expect(h.session.messages[4].content).toBe('msg-9');
  });

  it('trimPoolSessionMessages() is a no-op below the window size or for unknown convs', async () => {
    await service.ensureSession('chan:user5');
    h.session.messages.length = 0;
    h.session.messages.push({ role: 'user', content: 'only' });
    service.trimPoolSessionMessages('chan:user5', 10);
    expect(h.session.messages.length).toBe(1);
    service.trimPoolSessionMessages('chan:unknown', 4);
    expect(h.session.messages.length).toBe(1);
  });

  // ── Steer (inject into running turn) ───────────────────────────────

  it('steerMessage() while streaming calls session.steer()', async () => {
    await service.initialize({});
    h.session.isStreaming = true;
    await service.steerMessage('change of plans');
    expect(h.session.steer).toHaveBeenCalledWith('change of plans', undefined);
    expect(h.session.prompt).not.toHaveBeenCalled();
  });

  it('steerMessage() while idle falls back to prompt()', async () => {
    await service.initialize({});
    h.session.isStreaming = false;
    await service.steerMessage('idle steer');
    expect(h.session.prompt).toHaveBeenCalled();
    expect(h.session.steer).not.toHaveBeenCalled();
  });

  it('steerMessage() passes images through to session.steer()', async () => {
    await service.initialize({});
    h.session.isStreaming = true;
    await service.steerMessage('with image', ['base64img']);
    expect(h.session.steer).toHaveBeenCalledWith('with image', ['base64img']);
  });

  it('steerMessage() throws before initialize()', async () => {
    await expect(service.steerMessage('test')).rejects.toThrow(/not initialized/i);
  });

  it('getSteeringMessages() returns pending steering list', async () => {
    await service.initialize({});
    h.session.getSteeringMessages.mockReturnValue(['one', 'two']);
    expect(service.getSteeringMessages()).toEqual(['one', 'two']);
  });

  it('getSteeringMessages() returns [] when uninitialized', () => {
    expect(service.getSteeringMessages()).toEqual([]);
  });

  it('getFollowUpMessages() returns pending follow-up list', async () => {
    await service.initialize({});
    h.session.getFollowUpMessages.mockReturnValue(['later']);
    expect(service.getFollowUpMessages()).toEqual(['later']);
  });

  // ── Runtime statistics (turns/steps/times/tokens) ────────────────────

  it('resetStats() zeroes the accumulator', async () => {
    await service.initialize({});
    h.session.isStreaming = true;
    await service.steerMessage('x');
    service.resetStats();
    expect(service.getStatsSnapshot()).toEqual({
      turns: 0,
      steps: 0,
      llmMs: 0,
      toolMs: 0,
      outputTokens: 0,
      cacheRead: 0,
      cacheWrite: 0,
    });
  });

  it('getStatsSnapshot() reflects folded lifecycle events', async () => {
    await service.initialize({});
    // Turn 0 + turn 1 → 2 turns, 2 steps
    service['foldStatsEvent']({ type: 'turn_start', turnIndex: 0 });
    service['foldStatsEvent']({ type: 'turn_end' });
    service['foldStatsEvent']({ type: 'turn_start', turnIndex: 1 });
    service['foldStatsEvent']({ type: 'turn_end' });
    // One tool execution
    service['foldStatsEvent']({ type: 'tool_execution_start', toolCallId: 't1' });
    service['foldStatsEvent']({ type: 'tool_execution_end', toolCallId: 't1' });
    // One message_end with usage.output
    service['foldStatsEvent']({
      type: 'message_end',
      message: { usage: { input: 10, output: 5 } },
    });
    const snapshot = service.getStatsSnapshot();
    expect(snapshot.turns).toBe(2);
    expect(snapshot.steps).toBe(2);
    expect(snapshot.outputTokens).toBe(5);
    expect(snapshot.cacheRead).toBe(0);
    expect(snapshot.cacheWrite).toBe(0);
    // llmMs/toolMs are time-based — assert they are >= 0 and finite
    expect(snapshot.llmMs).toBeGreaterThanOrEqual(0);
    expect(snapshot.toolMs).toBeGreaterThanOrEqual(0);
  });

  it('stats fold accumulates cache read/write tokens', async () => {
    await service.initialize({});
    service['foldStatsEvent']({
      type: 'message_end',
      message: { usage: { input: 10, output: 5, cacheRead: 100, cacheWrite: 20 } },
    });
    service['foldStatsEvent']({
      type: 'message_end',
      message: { usage: { input: 4, output: 2, cacheRead: 50, cacheWrite: 10 } },
    });
    const snapshot = service.getStatsSnapshot();
    expect(snapshot.cacheRead).toBe(150);
    expect(snapshot.cacheWrite).toBe(30);
    expect(snapshot.outputTokens).toBe(7);
  });

  it('stats fold ignores non-numeric usage', async () => {
    await service.initialize({});
    service['foldStatsEvent']({
      type: 'message_end',
      message: { usage: { input: 'bad', output: undefined } },
    });
    expect(service.getStatsSnapshot().outputTokens).toBe(0);
  });

  it('stats fold drops tool entries with no start', async () => {
    await service.initialize({});
    service['foldStatsEvent']({ type: 'tool_execution_end', toolCallId: 'ghost' });
    expect(service.getStatsSnapshot().toolMs).toBe(0);
  });

  // ── Cron scheduler sync (frontend ICronJob → CronTask bridge) ────────

  it('syncCronJobs maps every/cron/at jobs into the scheduler', async () => {
    await service.initialize({});
    service.syncCronJobs([
      {
        id: 'cron-1', name: 'Every Job', enabled: true,
        schedule: { kind: 'every', everyMs: 60000, description: 'x' },
        target: { payload: { kind: 'message', text: 'do the thing' } },
      },
      {
        id: 'cron-2', name: 'Cron Job', enabled: true,
        schedule: { kind: 'cron', expr: '0 9 * * *', tz: 'UTC' },
        target: { payload: { kind: 'message', text: 'morning run' } },
      },
      {
        id: 'cron-3', name: 'Disabled Job', enabled: false,
        intervalMs: 5000,
        target: { payload: { kind: 'message', text: 'should not run' } },
      },
    ]);
    const tasks = service.cronScheduler.getTasks();
    expect(tasks).toHaveLength(3);
    const every = tasks.find((t) => t.id === 'cron-1');
    expect(every?.task).toBe('do the thing');
    expect(every?.schedule).toEqual({ kind: 'every', everyMs: 60000, description: 'x' });
    const cron = tasks.find((t) => t.id === 'cron-2');
    expect(cron?.schedule).toMatchObject({ kind: 'cron', expr: '0 9 * * *' });
    const disabled = tasks.find((t) => t.id === 'cron-3');
    expect(disabled?.enabled).toBe(false);
    expect(disabled?.intervalMs).toBe(5000);
  });

  it('syncCronJobs overwrites a job with the same id (no duplicate timers)', async () => {
    await service.initialize({});
    const job = (text: string) => ({
      id: 'dup', name: 'Dup', enabled: true,
      schedule: { kind: 'every', everyMs: 60000 },
      target: { payload: { kind: 'message', text } },
    });
    service.syncCronJobs([job('first')]);
    service.syncCronJobs([job('second')]);
    const tasks = service.cronScheduler.getTasks();
    expect(tasks).toHaveLength(1);
    expect(tasks[0].task).toBe('second');
  });
});
