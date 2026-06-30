/**
 * SubAgentSession — Unit Tests (mocked Pi SDK)
 *
 * Tests session creation, lazy initialization, execute, result delivery,
 * stop (abort-only), session reuse, and dispose (full cleanup).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Shared mutable refs — vi.hoisted ensures factories see these at transform time
const _mocks = vi.hoisted(() => {
  const _store: Record<string, any> = {};
  return _store;
});

vi.mock('@earendil-works/pi-coding-agent', () => {
  const session = {
    getLastAssistantText: () => '(mock response)',
    prompt: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn((cb: any) => { cb({ type: 'agent_end' }); return vi.fn(); }),
    abort: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
  };
  const createAgentSession = vi.fn(async () => ({ session }));
  _mocks.mockSession = session;
  _mocks.createAgentSession = createAgentSession;
  return { createAgentSession, AgentSession: vi.fn() };
});

const _MockMessageBus = vi.hoisted(() => {
  return class {
    send = vi.fn().mockResolvedValue(undefined);
    read = vi.fn(async () => []);
  };
});

vi.mock('@process/services/employee1/orchestration/message-bus', () => ({
  MessageBus: _MockMessageBus,
}));

import { SubAgentSession } from '@process/services/employee1/orchestration/sub-agent-session';

describe('SubAgentSession', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses defaults when options are minimal', () => {
    const bus = new _MockMessageBus();
    const session = new SubAgentSession({ messageBus: bus as any });
    expect(session).toBeDefined();
  });

  it('accepts custom name, sessionOptions, and tools', () => {
    const bus = new _MockMessageBus();
    const session = new SubAgentSession({
      name: 'custom-agent',
      messageBus: bus as any,
      sessionOptions: { cwd: '/tmp' },
      tools: ['read', 'write'],
    });
    expect(session).toBeDefined();
  });

  it('creates an AgentSession lazily on first execute', async () => {
    const bus = new _MockMessageBus();
    const session = new SubAgentSession({ name: 'worker', messageBus: bus as any });
    const createAgentSession = _mocks.createAgentSession;
    // Before first execute, no Pi session should exist
    expect(createAgentSession).not.toHaveBeenCalled();

    await session.execute('do the work');
    expect(createAgentSession).toHaveBeenCalledTimes(1);
  });

  it('reuses the same Pi session across multiple execute calls', async () => {
    const bus = new _MockMessageBus();
    const session = new SubAgentSession({ name: 'worker', messageBus: bus as any });
    const createAgentSession = _mocks.createAgentSession;

    await session.execute('first task');
    await session.execute('second task');

    // createAgentSession should be called only once
    expect(createAgentSession).toHaveBeenCalledTimes(1);
  });

  it('sends result to orchestrator by default', async () => {
    const bus = new _MockMessageBus();
    const session = new SubAgentSession({ name: 'agent-x', messageBus: bus as any });
    await session.execute('task');
    expect(bus.send).toHaveBeenCalledWith(
      expect.objectContaining({ from: 'agent-x', to: 'orchestrator', type: 'result' })
    );
  });

  it('sends result to custom recipient', async () => {
    const bus = new _MockMessageBus();
    const session = new SubAgentSession({ name: 'agent-y', messageBus: bus as any });
    await session.execute('task', { to: 'controller' });
    expect(bus.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'controller' })
    );
  });

  it('includes metadata in result message', async () => {
    const bus = new _MockMessageBus();
    const session = new SubAgentSession({ name: 'agent-z', messageBus: bus as any });
    await session.execute('task', { metadata: { role: 'tester' } });
    expect(bus.send).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: { role: 'tester' } })
    );
  });

  it('uses name setter for dynamic agent identity', async () => {
    const bus = new _MockMessageBus();
    const session = new SubAgentSession({ name: 'default', messageBus: bus as any });

    session.name = 'agent-1';
    await session.execute('task 1');
    expect(bus.send).toHaveBeenCalledWith(
      expect.objectContaining({ from: 'agent-1' })
    );

    session.name = 'agent-2';
    await session.execute('task 2');
    expect(bus.send).toHaveBeenCalledWith(
      expect.objectContaining({ from: 'agent-2' })
    );
  });
});

describe('SubAgentSession — stop (abort-only, keeps session)', () => {
  let session: SubAgentSession;
  const bus = new _MockMessageBus();

  beforeEach(() => {
    vi.clearAllMocks();
    session = new SubAgentSession({ name: 'worker', messageBus: bus as any });
  });

  it('is safe to call when no session is active', async () => {
    await session.stop();
  });

  it('is safe to call multiple times', async () => {
    await session.stop();
    await session.stop();
    await session.stop();
  });

  it('does not dispose the Pi session', async () => {
    await session.execute('task');
    vi.clearAllMocks();

    await session.stop();
    expect(_mocks.mockSession.dispose).not.toHaveBeenCalled();
  });

  it('allows reuse after stop (session stays alive)', async () => {
    await session.execute('first');
    await session.stop();
    // stop does not destroy session — second execute reuses it
    await session.execute('second');

    expect(_mocks.createAgentSession).toHaveBeenCalledTimes(1);
    expect(_mocks.mockSession.abort).toHaveBeenCalled();
  });
});

describe('SubAgentSession — dispose (full cleanup)', () => {
  let session: SubAgentSession;
  const bus = new _MockMessageBus();

  beforeEach(() => {
    vi.clearAllMocks();
    session = new SubAgentSession({ name: 'worker', messageBus: bus as any });
  });

  it('disposes the Pi session only when dispose() is called', async () => {
    await session.execute('task');
    expect(_mocks.mockSession.dispose).not.toHaveBeenCalled();

    await session.dispose();
    expect(_mocks.mockSession.dispose).toHaveBeenCalledTimes(1);
  });

  it('is safe to call dispose() when no session exists', async () => {
    await session.dispose();
  });

  it('calling stop after dispose is safe', async () => {
    await session.dispose();
    await session.stop();
  });

  it('execute creates a new session after dispose', async () => {
    const createAgentSession = _mocks.createAgentSession;
    await session.execute('first');
    createAgentSession.mockClear();

    await session.dispose();
    await session.execute('second');
    expect(createAgentSession).toHaveBeenCalledTimes(1);
  });

  it('disposes even when prompt throws (session still alive for retry)', async () => {
    const createAgentSession = _mocks.createAgentSession;
    const badSession = {
      ..._mocks.mockSession,
      prompt: vi.fn().mockRejectedValue(new Error('prompt failed')),
    };
    createAgentSession.mockResolvedValueOnce({ session: badSession });

    await expect(session.execute('risky task')).rejects.toThrow('prompt failed');
    expect(badSession.dispose).not.toHaveBeenCalled();

    await session.dispose();
    expect(badSession.dispose).toHaveBeenCalledTimes(1);
  });
});
