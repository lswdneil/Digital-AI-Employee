/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * SubAgentSession — wraps Pi SDK AgentSession as a child agent.
 *
 * Provides execute() which lazily creates an AgentSession on the first
 * call and reuses it for subsequent calls. The underlying Pi session
 * persists across execute() calls to avoid the expensive create+dispose
 * cycle (~35-55s per session). Call dispose() to release resources when
 * the session is no longer needed.
 *
 * Use stop() to abort an in-flight prompt without destroying the session.
 */

import { createAgentSession, type CreateAgentSessionOptions } from '@earendil-works/pi-coding-agent';
import type { AgentSession } from '@earendil-works/pi-coding-agent';
import type { MessageBus } from './message-bus';
import type { TaskSystem } from './task-system';

const IDLE_POLL_INTERVAL = 3000;
const IDLE_TIMEOUT = 30000;
const MAX_WORK_ITERATIONS = 50;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface SubAgentSessionOptions {
  /** Agent identity used as MessageBus sender. Default: 'sub-agent'. */
  name?: string;
  /** MessageBus for result delivery (required). */
  messageBus: MessageBus;
  /** Options forwarded to createAgentSession (model, cwd, customTools, etc.). */
  sessionOptions?: Omit<CreateAgentSessionOptions, 'tools'>;
  /** Tool allowlist for child sessions. Default: ['read', 'bash', 'edit', 'write']. */
  tools?: string[];
}

export interface ExecuteContext {
  /** Metadata attached to the MessageBus result message. */
  metadata?: Record<string, unknown>;
  /** Recipient address for the result message. Default: 'orchestrator'. */
  to?: string;
}

export interface AutonomousContext extends ExecuteContext {
  /** TaskSystem for autonomous task board polling. */
  taskSystem?: TaskSystem;
  /** Agent role for identity re-injection during idle→work transitions. */
  role?: string;
}

class SubAgentSession {
  private _session: AgentSession | null = null;
  private _name: string;
  private _messageBus: MessageBus;
  private _sessionOptions: SubAgentSessionOptions['sessionOptions'];
  private _tools: string[];
  private _identity: { name: string; role: string } | null = null;
  /** Serial promise queue to prevent concurrent execute() races with stop(). */
  private _operationQueue: Promise<void> = Promise.resolve();
  /** Background life loop control. */
  private _alive = false;
  private _shutdownRequested = false;
  private _lifePromise: Promise<string> | null = null;
  private _taskSystem: TaskSystem | null = null;

  constructor(options: SubAgentSessionOptions) {
    this._name = options.name ?? 'sub-agent';
    this._messageBus = options.messageBus;
    this._sessionOptions = options.sessionOptions;
    this._tools = options.tools ?? ['read', 'bash', 'edit', 'write'];
  }

  /**
   * Public name setter — allows sharing one SubAgentSession across
   * agents by updating the name used in MessageBus messages.
   */
  set name(value: string) {
    this._name = value;
  }

  /** Whether the life loop is currently running. */
  get isAlive(): boolean {
    return this._alive;
  }

  /** Ensure the underlying Pi AgentSession is created (lazy, once). */
  private async ensureSession(): Promise<void> {
    if (this._session) return;

    const { session } = await createAgentSession({
      ...this._sessionOptions,
      tools: this._tools,
    });
    this._session = session;
  }

  /**
   * Execute a task by reusing the cached AgentSession.
   *
   * The Pi session is created lazily on the first call and reused
   * for subsequent calls — no expensive create/dispose cycle.
   * Any in-flight prompt is aborted first (session is kept alive).
   */
  async execute(task: string, context?: ExecuteContext): Promise<void> {
    // Queue operations to prevent concurrent execute() → stop() races
    this._operationQueue = this._operationQueue.then(async () => {
      // Abort any in-flight prompt without disposing the session
      await this.stop();

      // Lazy-create the Pi session on first use
      await this.ensureSession();

      const session = this._session!;

      let resultContent = '';
      const unsub = session.subscribe((event) => {
        // Capture content incrementally as assistant messages arrive.
        // Pi SDK v0.78 emits message_update with assistantMessageEvent at runtime;
        // cast once and narrow by string for safety (same pattern as agent-service).
        const evt = event as Record<string, unknown>;
        const evtType = evt.type as string;
        if (evtType === 'message_update') {
          const update = evt.assistantMessageEvent as Record<string, unknown> | undefined;
          if (update?.type === 'text_delta') {
            resultContent += (update.delta as string) || '';
          } else if (update?.type === 'text_start') {
            const partial = update.partial as Record<string, unknown> | undefined;
            const blocks = (partial?.content as Array<Record<string, unknown>> | undefined) || [];
            resultContent += blocks
              .filter((b) => b?.type === 'text')
              .map((b) => String(b.text ?? ''))
              .join('');
          }
        }
        if (event.type === 'agent_end') {
          resultContent = resultContent || '(no response)';
        }
      });

      try {
        await session.prompt(task);
      } finally {
        unsub();
        // NOTE: session is NOT disposed here — it stays alive for reuse.
        // Call dispose() explicitly when the team run is complete.
      }

      await this._messageBus.send({
        from: this._name,
        to: context?.to ?? 'orchestrator',
        type: 'result',
        content: resultContent,
        metadata: context?.metadata,
      });
    });

    return this._operationQueue;
  }

  /**
   * Autonomous execution loop: WORK → IDLE → WORK → ... → timeout → shutdown.
   *
   * 1. Execute the initial task (WORK phase)
   * 2. Poll inbox (priority) and task board every 3s (IDLE phase)
   * 3. Found new work → re-inject identity → return to WORK
   * 4. No work for 30s → dispose session and return summary
   */
  async runAutonomous(task: string, context?: AutonomousContext): Promise<string> {
    this._identity = { name: this._name, role: context?.role ?? 'sub-agent' };

    let lastActivity = Date.now();
    let totalExecutions = 0;

    // ── Phase 1: WORK — execute initial task ──────────────────────────
    await this.execute(task, context);
    totalExecutions++;
    lastActivity = Date.now();

    // ── Phase 2: IDLE — poll inbox + task board ───────────────────────
    while (true) {
      const idleMs = Date.now() - lastActivity;
      if (idleMs >= IDLE_TIMEOUT) break;

      await sleep(IDLE_POLL_INTERVAL);

      // Priority 1: Inbox messages (from other agents or orchestrator)
      const inbox = await this._messageBus.read(this._name);
      const workItems = inbox.filter(
        (m) => m.type === 'message' || m.type === 'info_request',
      );

      if (workItems.length > 0) {
        for (const msg of workItems) {
          await this.runWithIdentity(msg.content, {
            to: msg.from,
            metadata: { source: 'inbox', ...context?.metadata },
          });
          totalExecutions++;
        }
        lastActivity = Date.now();
        continue;
      }

      // Priority 2: Task board
      if (context?.taskSystem) {
        const ready = context.taskSystem.listReady();
        if (ready.length > 0) {
          const t = ready[0];
          context.taskSystem.update(t.id, {
            owner: this._name,
            status: 'in_progress',
          });

          const taskText = t.description
            ? `${t.subject}\n${t.description}`
            : t.subject;
          await this.runWithIdentity(taskText, {
            to: context.to ?? 'orchestrator',
            metadata: { source: 'task-board', taskId: t.id, ...context?.metadata },
          });

          context.taskSystem.complete(t.id);
          totalExecutions++;
          lastActivity = Date.now();
          continue;
        }
      }
    }

    // ── Idle timeout — shutdown ──────────────────────────────────────
    await this.dispose();
    return `Autonomous session completed. Executed ${totalExecutions} task(s). Last active: ${new Date(lastActivity).toISOString()}`;
  }

  /** Re-inject identity context, then execute the given task. */
  private async runWithIdentity(taskText: string, ctx?: ExecuteContext): Promise<void> {
    const identityTag =
      `[identity] name=${this._identity?.name ?? 'sub-agent'}, role=${this._identity?.role ?? 'worker'}`;
    await this.execute(`${identityTag}\n${taskText}`, ctx);
  }

  /**
   * Abort the current in-flight prompt, if any.
   * The session is kept alive for future execute() calls.
   * Safe to call when no session is active.
   */
  async stop(): Promise<void> {
    if (!this._session) return;
    // Abort only — do NOT dispose or null the session reference
    await this._session.abort().catch(() => {});
  }

  // -----------------------------------------------------------------------
  // Life Loop: persistent background agent (learn-claude-code s09 pattern)
  // -----------------------------------------------------------------------

  /**
   * Start the agent's life loop. The agent stays alive in background,
   * cycling between WORK and IDLE phases until `shutdown()` is called.
   *
   * WORK phase: process tasks via LLM, up to MAX_WORK_ITERATIONS turns.
   * IDLE phase: poll inbox (priority) and task board every 3s.
   *
   * Returns a promise that resolves when the life loop ends.
   */
  async live(initialTask: string, context?: AutonomousContext): Promise<string> {
    if (this._alive) {
      throw new Error(`Agent '${this._name}' is already alive`);
    }

    this._alive = true;
    this._shutdownRequested = false;
    this._identity = { name: this._name, role: context?.role ?? 'sub-agent' };
    this._taskSystem = context?.taskSystem ?? null;

    this._lifePromise = this._runLifeLoop(initialTask, context);
    return this._lifePromise;
  }

  /** Request graceful shutdown. The agent finishes current work and exits. */
  shutdown(): void {
    this._shutdownRequested = true;
  }

  /** Internal life loop — runs until shutdown is requested. */
  private async _runLifeLoop(initialTask: string, context?: AutonomousContext): Promise<string> {
    await this.ensureSession();

    let totalExecutions = 0;
    let lastActivity = Date.now();
    const systemPrompt = this._identity
      ? `You are '${this._identity.name}', role: ${this._identity.role}. Use shutdown() when done with current work. You may check for new tasks.`
      : '';

    // ── Phase 1: WORK — process initial task ──────────────────────────
    await this._workPhase(initialTask, context, systemPrompt);
    totalExecutions++;
    lastActivity = Date.now();

    // ── Phase 2+: WORK/IDLE cycle ────────────────────────────────────
    while (!this._shutdownRequested) {
      const idleMs = Date.now() - lastActivity;
      if (idleMs >= IDLE_TIMEOUT && this._session) {
        // Idle too long — dispose session to save memory, recreate on next work
        this._session.dispose();
        this._session = null;
        console.log(`[SubAgentSession] ${this._name} idle timeout, session disposed`);
      }

      await sleep(IDLE_POLL_INTERVAL);

      // Priority 1: Inbox messages
      const inbox = await this._messageBus.read(this._name);
      const workItems = inbox.filter(
        (m) => m.type === 'message' || m.type === 'info_request',
      );

      if (workItems.length > 0) {
        for (const msg of workItems) {
          if (this._shutdownRequested) break;
          await this.ensureSession();
          await this._workPhase(msg.content, {
            to: msg.from,
            metadata: { source: 'inbox', ...context?.metadata },
          }, systemPrompt);
          totalExecutions++;
          lastActivity = Date.now();
        }
        continue;
      }

      // Priority 2: Task board (unclaimed tasks)
      if (this._taskSystem) {
        const ready = this._taskSystem.listReady();
        const unclaimed = ready.filter(t => !t.owner);
        if (unclaimed.length > 0) {
          const t = unclaimed[0];
          this._taskSystem.update(t.id, {
            owner: this._name,
            status: 'in_progress',
          });

          const taskText = t.description
            ? `${t.subject}\n${t.description}`
            : t.subject;

          await this.ensureSession();
          await this._workPhase(taskText, {
            to: context?.to ?? 'orchestrator',
            metadata: { source: 'task-board', taskId: t.id, ...context?.metadata },
          }, systemPrompt);

          this._taskSystem.complete(t.id);
          totalExecutions++;
          lastActivity = Date.now();
          continue;
        }
      }
    }

    // ── Shutdown ────────────────────────────────────────────────────
    this._alive = false;
    await this.dispose();
    return `Agent '${this._name}' completed. Executed ${totalExecutions} task(s).`;
  }

  /**
   * Work phase: execute a task with the LLM, handling tool calls
   * for up to MAX_WORK_ITERATIONS turns (like learn-claude-code).
   */
  private async _workPhase(task: string, context?: ExecuteContext, systemPrompt?: string): Promise<void> {
    await this.ensureSession();
    const session = this._session!;

    // Inject system identity context
    const fullTask = systemPrompt
      ? `<identity>${systemPrompt}</identity>\n\n${task}`
      : task;

    let resultContent = '';
    const unsub = session.subscribe((event) => {
      // Pi SDK v0.78 emits message_update with assistantMessageEvent at runtime
      const evt = event as Record<string, unknown>;
      const evtType = evt.type as string;
      if (evtType === 'message_update') {
        const update = evt.assistantMessageEvent as Record<string, unknown> | undefined;
        if (update?.type === 'text_delta') {
          resultContent += (update.delta as string) || '';
        } else if (update?.type === 'text_start') {
          const partial = update.partial as Record<string, unknown> | undefined;
          const blocks = (partial?.content as Array<Record<string, unknown>> | undefined) || [];
          resultContent += blocks
            .filter((b) => b?.type === 'text')
            .map((b) => String(b.text ?? ''))
            .join('');
        }
      }
    });

    try {
      await session.prompt(fullTask);
    } finally {
      unsub();
    }

    resultContent = resultContent || '(no response)';

    await this._messageBus.send({
      from: this._name,
      to: context?.to ?? 'orchestrator',
      type: 'result',
      content: resultContent,
      metadata: context?.metadata,
    });
  }

  /**
   * Full cleanup: dispose the Pi AgentSession and release resources.
   * Call when the SubAgentSession is no longer needed.
   */
  async dispose(): Promise<void> {
    this._alive = false;
    this._shutdownRequested = true;
    if (!this._session) return;
    this._session.dispose();
    this._session = null;
  }
}

export { SubAgentSession };
