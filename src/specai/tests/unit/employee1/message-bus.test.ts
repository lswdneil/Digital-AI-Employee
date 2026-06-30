/**
 * MessageBus & Protocol — Unit Tests
 *
 * Tests the production MessageBus file-based JSON inbox and Protocol state machine.
 * Pure Node.js (fs/path/crypto), no ESM issues.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';

import { MessageBus, Protocol } from '@process/services/employee1/orchestration/message-bus';

describe('MessageBus', () => {
  const tmpDir = path.join(os.tmpdir(), `e1-mb-test-${Date.now()}`);
  let bus: MessageBus;

  beforeEach(() => {
    bus = new MessageBus(tmpDir);
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignore cleanup errors */
    }
  });

  it('send and read one message', async () => {
    await bus.send({ from: 'alice', to: 'bob', type: 'message', content: 'hello' });
    const msgs = await bus.read('bob');
    expect(msgs).toHaveLength(1);
    expect(msgs[0].content).toBe('hello');
    expect(msgs[0].from).toBe('alice');
    expect(msgs[0].id).toBeDefined();
    expect(typeof msgs[0].ts).toBe('number');
  });

  it('send and read multiple messages', async () => {
    await bus.send({ from: 'alice', to: 'bob', type: 'message', content: 'first' });
    await bus.send({ from: 'alice', to: 'bob', type: 'message', content: 'second' });
    const msgs = await bus.read('bob');
    expect(msgs).toHaveLength(2);
    expect(msgs.map((m) => m.content)).toContain('first');
    expect(msgs.map((m) => m.content)).toContain('second');
  });

  it('read returns empty for unknown recipient', async () => {
    const msgs = await bus.read('nobody');
    expect(msgs).toEqual([]);
  });

  it('read consumes messages (inbox is cleared)', async () => {
    await bus.send({ from: 'alice', to: 'bob', type: 'message', content: 'ephemeral' });
    await bus.read('bob');
    const msgs = await bus.read('bob');
    expect(msgs).toEqual([]);
  });

  it('supports different message types', async () => {
    await bus.send({ from: 'orchestrator', to: 'agent1', type: 'result', content: 'done' });
    await bus.send({ from: 'agent1', to: 'orchestrator', type: 'shutdown_request', content: '' });

    const agentMsgs = await bus.read('agent1');
    expect(agentMsgs).toHaveLength(1);
    expect(agentMsgs[0].type).toBe('result');

    const orchestratorMsgs = await bus.read('orchestrator');
    expect(orchestratorMsgs).toHaveLength(1);
    expect(orchestratorMsgs[0].type).toBe('shutdown_request');
  });

  it('handles concurrent sends to same recipient', async () => {
    await Promise.all([
      bus.send({ from: 'a', to: 'x', type: 'message', content: 'from-a' }),
      bus.send({ from: 'b', to: 'x', type: 'message', content: 'from-b' }),
      bus.send({ from: 'c', to: 'x', type: 'message', content: 'from-c' }),
    ]);
    const msgs = await bus.read('x');
    expect(msgs).toHaveLength(3);
  });
});

describe('Protocol', () => {
  let protocol: Protocol;

  beforeEach(() => {
    protocol = new Protocol();
  });

  it('requestShutdown creates a pending state', () => {
    const state = protocol.requestShutdown('agent1');
    expect(state.requestId).toBeDefined();
    expect(state.type).toBe('shutdown');
    expect(state.sender).toBe('agent1');
    expect(state.status).toBe('pending');
    expect(state.createdAt).toBeGreaterThan(0);
  });

  it('resolveShutdown sets status approved', () => {
    const state = protocol.requestShutdown('agent1');
    protocol.resolveShutdown(state.requestId, true);
    const retrieved = protocol.getState(state.requestId);
    expect(retrieved?.status).toBe('approved');
  });

  it('resolveShutdown sets status rejected', () => {
    const state = protocol.requestShutdown('agent1');
    protocol.resolveShutdown(state.requestId, false);
    const retrieved = protocol.getState(state.requestId);
    expect(retrieved?.status).toBe('rejected');
  });

  it('requestApproval creates state with payload', () => {
    const state = protocol.requestApproval('lead', 'delete file X');
    expect(state.type).toBe('approval');
    expect(state.payload).toBe('delete file X');
    expect(state.status).toBe('pending');
  });

  it('resolveApproval changes status', () => {
    const state = protocol.requestApproval('lead', 'restart service');
    protocol.resolveApproval(state.requestId, true);
    expect(protocol.getState(state.requestId)?.status).toBe('approved');
  });

  it('getState returns undefined for unknown id', () => {
    expect(protocol.getState('non-existent-id')).toBeUndefined();
  });
});
