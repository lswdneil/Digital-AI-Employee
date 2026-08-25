/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Unit tests for the ACP stdio client (acp-client.ts) — verifies it spawns the
 * agent, performs the initialize/newSession/prompt handshake via the official
 * SDK, streams text chunks, and surfaces failures cleanly.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Writable, Readable } from 'node:stream';

// Mocks are hoisted by vitest; the module-under-test is imported dynamically
// inside each test so the mocks are in place first.
const mInitialize = vi.fn();
const mNewSession = vi.fn();
const mPrompt = vi.fn();
const mFactoryCalls: Array<(agent: unknown) => unknown> = [];

vi.mock('@agentclientprotocol/sdk', () => ({
  PROTOCOL_VERSION: 1,
  ndJsonStream: vi.fn(() => ({ kind: 'stream' })),
  // Must be a class (new ClientSideConnection) — a plain fn mock is not a constructor.
  ClientSideConnection: class {
    constructor(factory: (agent: unknown) => unknown) {
      mFactoryCalls.push(factory);
    }
    initialize = mInitialize;
    newSession = mNewSession;
    prompt = mPrompt;
  },
}));

vi.mock('node:child_process', () => {
  const { EventEmitter } = require('node:events');
  const makeProc = () => {
    const proc = new EventEmitter();
    proc.stdin = new Writable({ write(_c: unknown, _e: unknown, cb: () => void) { cb(); } });
    proc.stdout = new Readable({ read() {} });
    proc.stderr = new Readable({ read() {} });
    proc.kill = vi.fn();
    return proc;
  };
  return { spawn: vi.fn(() => makeProc()) };
});

import { spawn } from 'node:child_process';
import { runAcpPrompt, type AcpRunOptions } from '@process/services/employee1/routes/acp-client';

const baseOpts: AcpRunOptions = {
  cmd: 'opencode',
  args: ['acp'],
  cwd: '/tmp',
  prompt: 'hello',
  conversationId: 'c1',
  msgId: 'm1',
  broadcast: vi.fn(),
};

describe('runAcpPrompt', () => {
  const spawnMock = vi.mocked(spawn);

  beforeEach(() => {
    vi.clearAllMocks();
    mFactoryCalls.length = 0;
    mInitialize.mockResolvedValue({ protocolVersion: 1 });
    mNewSession.mockResolvedValue({ sessionId: 'ses_1' });
    mPrompt.mockResolvedValue({ stopReason: 'end_turn' });
  });

  it('spawns the agent with ACP args and correct stdio', async () => {
    await runAcpPrompt(baseOpts);
    expect(spawnMock).toHaveBeenCalledWith(
      'opencode',
      ['acp'],
      expect.objectContaining({
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: process.platform === 'win32', // npm .cmd shims need shell on Windows
      })
    );
  });

  it('performs initialize → newSession → prompt handshake', async () => {
    await runAcpPrompt(baseOpts);
    expect(mInitialize).toHaveBeenCalled();
    expect(mNewSession).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/tmp', mcpServers: [] }));
    expect(mPrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'ses_1',
        prompt: [{ type: 'text', text: 'hello' }],
      })
    );
  });

  it('returns ok:true and streams text chunks via sessionUpdate', async () => {
    const broadcast = vi.fn();
    const p = runAcpPrompt({ ...baseOpts, broadcast });
    // The SDK factory is invoked synchronously during construction; grab the handler.
    const factory = mFactoryCalls[0];
    const handler = factory({}) as { sessionUpdate(p: { update: Record<string, unknown> }): Promise<void> };
    await handler.sessionUpdate({
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '你好' } },
    });
    await handler.sessionUpdate({
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '世界' } },
    });
    const result = await p;
    expect(result.ok).toBe(true);
    expect(result.text).toContain('你好');
    expect(result.text).toContain('世界');
    expect(broadcast).toHaveBeenCalledWith('message.stream', expect.objectContaining({ type: 'text' }));
  });

  it('returns ok:false with error when prompt throws', async () => {
    mPrompt.mockRejectedValue(new Error('agent crashed'));
    const result = await runAcpPrompt(baseOpts);
    expect(result.ok).toBe(false);
    expect(result.error).toContain('agent crashed');
  });
});
