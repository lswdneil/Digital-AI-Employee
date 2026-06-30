/**
 * AgentTeamEngine — Unit Tests (mocked MessageBus & SubAgentSession)
 *
 * Tests construction, strategy registration, executeTask, and dispose.
 * MessageBus and SubAgentSession are module-mocked so tests run without
 * real Pi SDK or filesystem I/O.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Mock references — vi.hoisted ensures factories see these at transform time
// ---------------------------------------------------------------------------

const { MockMessageBus, MockSubAgentSession, mockRead } = vi.hoisted(() => {
  const _mockRead = vi.fn(async () => [
    { from: 'analyzer', to: 'orchestrator', type: 'result', content: 'analysis complete' },
    { from: 'implementer', to: 'orchestrator', type: 'result', content: 'implementation complete' },
    { from: 'tester', to: 'orchestrator', type: 'result', content: 'tests passed' },
    { from: 'reviewer', to: 'orchestrator', type: 'result', content: 'review complete' },
  ]);

  class _MockMessageBus {
    send = vi.fn();
    read = _mockRead;
    readBySender = vi.fn((_recipient: string, sender: string) =>
      Promise.resolve([{ from: sender, to: _recipient, type: 'result', content: 'ok', id: '1', ts: Date.now() }])
    );
  }

  class _MockSubAgentSession {
    name = '';
    execute = vi.fn().mockResolvedValue(undefined);
    stop = vi.fn().mockResolvedValue(undefined);
    dispose = vi.fn().mockResolvedValue(undefined);
  }

  return { MockMessageBus: _MockMessageBus, MockSubAgentSession: _MockSubAgentSession, mockRead: _mockRead };
});

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock('@process/services/employee1/orchestration/message-bus', () => ({
  MessageBus: MockMessageBus,
}));

vi.mock('@process/services/employee1/orchestration/sub-agent-session', () => ({
  SubAgentSession: MockSubAgentSession,
}));

vi.mock('@process/utils/utils', () => ({
  getDataPath: vi.fn(() => '/tmp/test-teams'),
}));

// ---------------------------------------------------------------------------
// Subject under test
// ---------------------------------------------------------------------------

import { AgentTeamEngine } from '@process/services/employee1/orchestration/agent-team-engine';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('AgentTeamEngine', () => {
  const model = { id: 'gpt-4o', provider: 'openai' } as any;
  let engine: AgentTeamEngine;

  beforeEach(() => {
    vi.clearAllMocks();
    engine = new AgentTeamEngine({ model });
  });

  it('constructs without error', () => {
    expect(engine).toBeDefined();
    expect(engine).toBeInstanceOf(AgentTeamEngine);
  });

  it('accepts custom strategy registration', () => {
    const custom = { name: 'custom', description: 'Custom', canHandle: () => true, execute: vi.fn().mockResolvedValue([]) };
    engine.registerStrategy(custom);
  });

  it('executeTask returns a string for implementation tasks', async () => {
    const result = await engine.executeTask('Build the dashboard');
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('executeTask handles review tasks', async () => {
    const result = await engine.executeTask('Review the pull request');
    expect(typeof result).toBe('string');
  });

  it('executeTask handles scan tasks', async () => {
    const result = await engine.executeTask('Scan the project for issues');
    expect(typeof result).toBe('string');
  });

  it('executeTask defaults to sequential for unrecognised tasks', async () => {
    const result = await engine.executeTask('What is the weather?');
    expect(typeof result).toBe('string');
  });

  it('dispose does not throw', async () => {
    await engine.dispose();
    // If we got here without throwing, the test passes
  });

  it('can be disposed multiple times safely', async () => {
    await engine.dispose();
    await engine.dispose();
    // If we got here without throwing, the test passes
  });
});
