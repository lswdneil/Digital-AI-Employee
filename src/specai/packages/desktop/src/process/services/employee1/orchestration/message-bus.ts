/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * MessageBus — hybrid in-memory queue + JSONL persistence.
 *
 * Design (inspired by learn-claude-code s09):
 * - Memory queue: μs-level latency for active agents
 * - JSONL persistence: crash recovery + audit trail
 * - One JSONL file per agent inbox
 * - Subscribe/notify pattern: no polling needed
 *
 * Flow:
 *   send(to, msg) → push to MemoryQueue[to] → append to inbox/{to}.jsonl → notify subscribers
 *   read(name)     → drain MemoryQueue[name] + recover orphaned JSONL entries
 *   subscribe(name, cb) → callback fired on each new message
 */

import * as path from 'path'
import * as fs from 'fs'
import { generateId } from '../utils'

// ---------------------------------------------------------------------------
// Message type — same shape as before for backward compat
// ---------------------------------------------------------------------------

export interface Message {
  id: string
  from: string
  to: string
  type: 'message' | 'result' | 'shutdown_request' | 'shutdown_response'
        | 'approval_request' | 'approval_response' | 'info_request'
  content: string
  metadata?: Record<string, unknown>
  ts: number
}

// ---------------------------------------------------------------------------
// In-memory queue (one per recipient)
// ---------------------------------------------------------------------------

class MemoryQueue {
  private queue: Message[] = []
  private resolvers: Array<(msg: Message) => void> = []

  push(msg: Message): void {
    this.queue.push(msg)
    // Resolve the oldest pending waiter, if any
    const resolve = this.resolvers.shift()
    if (resolve) resolve(msg)
  }

  /** Drain all currently queued messages (non-blocking). */
  drain(): Message[] {
    const items = this.queue
    this.queue = []
    return items
  }

  /** Block until a message arrives (with optional timeout). Returns null on timeout. */
  async wait(timeoutMs?: number): Promise<Message | null> {
    // Check if already queued
    const immediate = this.queue.shift()
    if (immediate) return immediate

    return new Promise((resolve) => {
      this.resolvers.push(resolve)
      if (timeoutMs && timeoutMs > 0) {
        setTimeout(() => {
          const idx = this.resolvers.indexOf(resolve)
          if (idx >= 0) {
            this.resolvers.splice(idx, 1)
            resolve(null)
          }
        }, timeoutMs)
      }
    })
  }

  get length(): number {
    return this.queue.length
  }
}

// ---------------------------------------------------------------------------
// Subscription types
// ---------------------------------------------------------------------------

type MessageCallback = (msg: Message) => void

// ---------------------------------------------------------------------------
// MessageBus
// ---------------------------------------------------------------------------

class MessageBus {
  private mailDir: string
  private queues = new Map<string, MemoryQueue>()
  private subscribers = new Map<string, Set<MessageCallback>>()
  private persisting = false

  constructor(teamDir: string) {
    this.mailDir = path.join(teamDir, 'mailboxes')
  }

  // -----------------------------------------------------------------------
  // Public API (backward-compatible)
  // -----------------------------------------------------------------------

  /**
   * Send a message. Writes to memory queue + persists to JSONL.
   * Fires subscriber callbacks for the recipient.
   */
  async send(msg: Omit<Message, 'id' | 'ts'>): Promise<void> {
    const full: Message = {
      ...msg,
      id: generateId(),
      ts: Date.now(),
    }

    // 1. Push to memory queue
    this.getOrCreateQueue(msg.to).push(full)

    // 2. Persist to JSONL (async, non-blocking)
    this.persist(full).catch((err) =>
      console.error('[MessageBus] persist error:', err)
    )

    // 3. Notify subscribers
    const subs = this.subscribers.get(msg.to)
    if (subs) {
      for (const cb of subs) {
        try { cb(full) } catch { /* never crash subscriber */ }
      }
    }
  }

  /**
   * Read and drain all pending messages for a recipient.
   * Checks memory queue first, then recovers orphaned JSONL entries.
   */
  async read(name: string): Promise<Message[]> {
    const messages: Message[] = []

    // 1. Drain memory queue first
    const queue = this.queues.get(name)
    if (queue) {
      messages.push(...queue.drain())
    }

    // 2. If the memory queue was empty, try crash recovery from JSONL.
    //    Otherwise, messages came from memory and were already persisted,
    //    so skip JSONL recovery to avoid double-counting.
    if (messages.length === 0) {
      const recovered = await this.recover(name)
      messages.push(...recovered)
    } else {
      // Drain any orphaned JSONL entries (crash recovery only) and merge
      const recovered = await this.recover(name)
      // Deduplicate by id — keep memory versions, add any orphaned entries
      const existingIds = new Set(messages.map(m => m.id))
      for (const m of recovered) {
        if (!existingIds.has(m.id)) messages.push(m)
      }
    }

    return messages
  }

  /**
   * Read messages from a specific sender.
   * Only drains messages matching the sender; leaves others in the queue.
   */
  async readBySender(recipient: string, sender: string): Promise<Message[]> {
    const messages: Message[] = []

    // 1. Drain matching from memory queue, put back non-matching
    const queue = this.queues.get(recipient)
    if (queue) {
      const all = queue.drain()
      const matched: Message[] = []
      const unmatched: Message[] = []
      for (const m of all) {
        if (m.from === sender) matched.push(m)
        else unmatched.push(m)
      }
      // Put unmatched back
      for (const m of unmatched) {
        queue.push(m)
      }
      messages.push(...matched)
    }

    // 2. Recover orphaned JSONL entries, filter by sender
    const recovered = await this.recover(recipient)
    for (const m of recovered) {
      if (m.from === sender) messages.push(m)
    }
    // Non-matching recovered messages are lost on truncation — acceptable
    // for crash recovery (better to lose unprocessed orphaned messages than
    // to double-process them).

    return messages
  }

  // -----------------------------------------------------------------------
  // Subscription API (new — enables push-based consumption)
  // -----------------------------------------------------------------------

  /**
   * Subscribe to new messages for a given agent name.
   * Returns an unsubscribe function.
   */
  subscribe(name: string, callback: MessageCallback): () => void {
    if (!this.subscribers.has(name)) {
      this.subscribers.set(name, new Set())
    }
    this.subscribers.get(name)!.add(callback)
    return () => {
      this.subscribers.get(name)?.delete(callback)
    }
  }

  /**
   * Block until the next message arrives for the given agent.
   * Returns null on timeout.
   */
  async waitForMessage(name: string, timeoutMs?: number): Promise<Message | null> {
    const queue = this.getOrCreateQueue(name)
    return queue.wait(timeoutMs)
  }

  // -----------------------------------------------------------------------
  // Internal
  // -----------------------------------------------------------------------

  private getOrCreateQueue(name: string): MemoryQueue {
    let q = this.queues.get(name)
    if (!q) {
      q = new MemoryQueue()
      this.queues.set(name, q)
    }
    return q
  }

  /** Persist a message to JSONL (append-only, one file per recipient). */
  private async persist(msg: Message): Promise<void> {
    const inboxPath = this.inboxPath(msg.to)
    const dir = path.dirname(inboxPath)
    // Use sync mkdir + appendFile for Windows compatibility (async versions can fail
    // with ENOENT on Windows extended-length paths starting with \\?\)
    try {
      fs.mkdirSync(dir, { recursive: true })
    } catch {
      // If mkdirSync fails too, throw so caller can handle
      throw new Error(`Failed to create directory: ${dir}`)
    }
    const line = JSON.stringify(msg) + '\n'
    try {
      fs.appendFileSync(inboxPath, line, 'utf-8')
    } catch (err) {
      throw new Error(`Failed to persist message to ${inboxPath}: ${(err as Error).message}`)
    }
  }

  /** Recover messages that were persisted but never consumed (crash recovery). */
  private async recover(name: string): Promise<Message[]> {
    const inboxPath = this.inboxPath(name)
    try {
      await fs.promises.access(inboxPath)
    } catch {
      return []
    }

    try {
      const content = await fs.promises.readFile(inboxPath, 'utf-8')
      // Truncate the file after reading
      await fs.promises.writeFile(inboxPath, '', 'utf-8')
      const messages: Message[] = []
      for (const line of content.split('\n').filter(Boolean)) {
        try {
          messages.push(JSON.parse(line))
        } catch {
          // Skip malformed lines
        }
      }
      return messages
    } catch {
      return []
    }
  }

  private inboxPath(name: string): string {
    return path.join(this.mailDir, `${name}.jsonl`)
  }
}

// ---------------------------------------------------------------------------
// Protocol — unchanged, kept as-is for backward compat
// ---------------------------------------------------------------------------

interface ProtocolState {
  requestId: string
  type: string
  sender: string
  target: string
  status: 'pending' | 'approved' | 'rejected' | 'completed'
  payload?: string
  createdAt: number
}

const protocolStates = new Map<string, ProtocolState>();

const PROTOCOL_STATE_TTL_MS = 5 * 60 * 1000;

function evictStaleProtocolStates(): void {
  const now = Date.now();
  for (const [id, state] of protocolStates) {
    if (now - state.createdAt > PROTOCOL_STATE_TTL_MS) {
      protocolStates.delete(id);
    }
  }
}

let evictionTimer: ReturnType<typeof setInterval> | null = null;
function ensureEvictionScheduled(): void {
  if (evictionTimer) return;
  evictionTimer = setInterval(evictStaleProtocolStates, 60_000);
  if (evictionTimer && typeof evictionTimer.unref === 'function') {
    evictionTimer.unref();
  }
}

class Protocol {
  requestShutdown(agentName: string): ProtocolState { ensureEvictionScheduled();
    const state: ProtocolState = {
      requestId: generateId(),
      type: 'shutdown',
      sender: agentName,
      target: '',
      status: 'pending',
      createdAt: Date.now(),
    };
    protocolStates.set(state.requestId, state);
    return state;
  }

  resolveShutdown(requestId: string, approved: boolean): void {
    const state = protocolStates.get(requestId);
    if (state) {
      state.status = approved ? 'approved' : 'rejected';
    }
  }

  requestApproval(agentName: string, action: string): ProtocolState { ensureEvictionScheduled();
    const state: ProtocolState = {
      requestId: generateId(),
      type: 'approval',
      sender: agentName,
      target: '',
      status: 'pending',
      payload: action,
      createdAt: Date.now(),
    };
    protocolStates.set(state.requestId, state);
    return state;
  }

  resolveApproval(requestId: string, approved: boolean): void {
    const state = protocolStates.get(requestId);
    if (state) {
      state.status = approved ? 'approved' : 'rejected';
    }
  }

  getState(requestId: string): ProtocolState | undefined {
    return protocolStates.get(requestId);
  }

  getActiveStateCount(): number {
    evictStaleProtocolStates();
    return protocolStates.size;
  }

  clearAll(): void {
    protocolStates.clear();
  }
}

export { MessageBus, Protocol }
export type { Message, ProtocolState }
