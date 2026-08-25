/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * ACP (Agent Client Protocol) stdio client — spawns a local CLI agent in ACP
 * server mode (e.g. `opencode acp`) and drives it via the official
 * @agentclientprotocol/sdk. Streams agent text chunks back through the same
 * message.stream channel the renderer's AcpChat already consumes.
 *
 * P1 scope: single-agent non-interactive prompts (session/new → prompt →
 * stream). Multi-agent parallel compare and session persistence are P2/P3.
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Writable, Readable } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk';

/** Renderer-facing stream event (mirrors Employee1AgentService.wsBroadcast). */
export type AcpStreamBroadcast = (type: string, payload: unknown) => void;

export interface AcpRunOptions {
  /** CLI command that speaks ACP on stdio (e.g. 'opencode', args: ['acp']). */
  cmd: string;
  args?: string[];
  /** Working directory for the agent session. */
  cwd: string;
  prompt: string;
  /** Conversation + message ids for streaming events. */
  conversationId: string;
  msgId: string;
  /** Emits message.stream events (text chunks + content finish). */
  broadcast: AcpStreamBroadcast;
  /** Overall time cap for one prompt round-trip. */
  timeoutMs?: number;
}

export interface AcpRunResult {
  ok: boolean;
  text: string;
  error?: string;
}

/** Client-side handler: accumulates text chunks and forwards them as stream events. */
class AcpPromptHandler {
  private broadcast: AcpStreamBroadcast;
  private conversationId: string;
  private msgId: string;
  private chunks: string[] = [];

  constructor(opts: { broadcast: AcpStreamBroadcast; conversationId: string; msgId: string }) {
    this.broadcast = opts.broadcast;
    this.conversationId = opts.conversationId;
    this.msgId = opts.msgId;
  }

  get text(): string {
    return this.chunks.join('');
  }

  async sessionUpdate(params: { update: Record<string, unknown> }): Promise<void> {
    const update = params.update as {
      sessionUpdate?: string;
      content?: { type?: string; text?: string };
      title?: string;
    };
    const kind = update.sessionUpdate;
    if (kind === 'agent_message_chunk' && update.content?.type === 'text' && update.content.text) {
      this.chunks.push(update.content.text);
      this.broadcast('message.stream', {
        type: 'text',
        conversation_id: this.conversationId,
        msg_id: this.msgId,
        data: update.content.text,
      });
    }
    // plan / agent_thought_chunk / tool_call / user_message_chunk: ignored in P1
    // (tool activity cards are a P2 enhancement).
  }

  /** Requests are never auto-approved in P1 — prompts run non-interactively. */
  async requestPermission(): Promise<{ outcome: { outcome: string } }> {
    return { outcome: { outcome: 'rejected' } };
  }

  // fs capability stubs — P1 runs prompts only (no file read/write from client side).
  async readTextFile(): Promise<{ content: string }> {
    return { content: '' };
  }

  async writeTextFile(): Promise<Record<string, never>> {
    return {};
  }
}

/**
 * Run a single non-interactive ACP prompt against a local CLI agent.
 * Streams text chunks as they arrive and returns the full accumulated text.
 */
export async function runAcpPrompt(opts: AcpRunOptions): Promise<AcpRunResult> {
  const { cmd, args = [], cwd, prompt, conversationId, msgId, broadcast, timeoutMs = 120_000 } = opts;

  let proc: ChildProcessWithoutNullStreams;
  try {
    proc = spawn(cmd, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      // npm-installed CLIs are `.cmd` shims on Windows that a bare spawn cannot
      // resolve (ENOENT); shell:true lets cmd.exe resolve them. `cmd`/`args`
      // are fixed allowlisted values (CLI_AGENTS), never user input.
      shell: process.platform === 'win32',
      windowsHide: true,
      env: {
        ...process.env,
        // opencode blocks on update checks; keep the agent silent/headless.
        OPENCODE_DISABLE_AUTOUPDATE: '1',
      },
    });
  } catch (e) {
    return { ok: false, text: '', error: e instanceof Error ? e.message : String(e) };
  }

  // Timeout guard: kill the agent if a single prompt round-trip exceeds the cap.
  const timer = setTimeout(() => {
    try {
      proc.kill('SIGKILL');
    } catch {
      // already dead
    }
  }, timeoutMs);

  try {
    // Bridge Node streams to web streams for the SDK.
    const input = Writable.toWeb(proc.stdin) as unknown as WritableStream<Uint8Array>;
    const output = Readable.toWeb(proc.stdout) as unknown as ReadableStream<Uint8Array>;

    const handler = new AcpPromptHandler({ broadcast, conversationId, msgId });
    const stream = acp.ndJsonStream(input, output);
    const connection = new acp.ClientSideConnection(() => handler as unknown as acp.Client, stream);

    await connection.initialize({
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: {},
      clientInfo: { name: 'SPEC Employee 1', version: '1.0.0' },
    });

    const session = await connection.newSession({ cwd, mcpServers: [] });

    await connection.prompt({
      sessionId: session.sessionId,
      prompt: [{ type: 'text', text: prompt }],
    });

    const text = handler.text.trim();
    clearTimeout(timer);
    return { ok: true, text: text || '(空回复)' };
  } catch (e) {
    clearTimeout(timer);
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, text: '', error: message };
  } finally {
    try {
      proc.kill();
    } catch {
      // already dead
    }
  }
}
