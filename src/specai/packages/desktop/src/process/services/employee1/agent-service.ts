/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Employee1AgentService — in-process wrapper around Pi's AgentSession.
 *
 * Embeds @earendil-works/pi-coding-agent directly in the Electron main process,
 * eliminating subprocess/IPC overhead. Agent events are forwarded to the
 * renderer via @office-ai/platform's bridge event system.
 *
 * @see docs/02-agent-core.md
 */

import type { AgentSessionEvent, CreateAgentSessionOptions, SessionInfo } from '@earendil-works/pi-coding-agent';
import { createAgentSession, SessionManager, AuthStorage, ModelRegistry, createBashToolDefinition, createLocalBashOperations, type BashOperations, type AgentSession } from '@earendil-works/pi-coding-agent';
import type { ImageContent } from '@earendil-works/pi-ai';
import { getModel } from '@earendil-works/pi-ai';
import { bridge } from '@office-ai/platform';
import * as path from 'path';
import * as fs from 'fs/promises';
import { existsSync, mkdirSync, readdirSync } from 'fs';
import * as fsp from 'fs/promises';
import { getDataPath } from '@process/utils/utils';
import type { ProviderPoolOptions } from './provider-pool';
import { ProviderPool, safeGetModel } from './provider-pool';
import { AgentTeamEngine } from './orchestration/agent-team-engine';
import { ChannelManager } from './channels/channel-plugin';
import { CronScheduler, type CronSchedule } from './channels/cron-scheduler'
import { TelegramChannel } from './channels/telegram'
import type { SkillRegistryEntry } from './orchestration/team-strategy'
import { tracer } from './tracing';
import { guardrails, type GuardrailResult } from './guardrails';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Employee1InitializeOptions {
  /** LLM model to use. Defaults to Claude Sonnet 4 (2025-05-14). */
  model?: CreateAgentSessionOptions['model'];
  /** Provider pool config — auto-detect available providers. */
  providerPool?: ProviderPoolOptions;
  /** Working directory for the agent session. */
  cwd?: string;
  /** Tool allowlist. Defaults to ['read', 'bash', 'edit', 'write']. */
  tools?: string[];
  /** Custom tool definitions to register alongside built-in tools. */
  customTools?: CreateAgentSessionOptions['customTools'];
  /** Session directory for persistence. */
  sessionDir?: string;
  /** Restore last session on startup. */
  restoreLastSession?: boolean;
}

export interface Employee1SessionState {
  model: string | null;
  modelProvider: string | null;
  isStreaming: boolean;
  messageCount: number;
  sessionId: string;
  sessionName: string | undefined;
  activeTools: string[];
  retryAttempt: number;
  isCompacting: boolean;
  memoryUsageBytes: number | undefined;
  /** Number of persisted session files. */
  savedSessionsCount?: number;
  /** Human-readable name of the current model. */
  currentModelName?: string;
}

/**
 * Default timeout (seconds) applied to bash commands when the model does not
 * pass one. The Pi SDK bash tool has no default timeout — a stuck command
 * (e.g. a process waiting on stdin) would otherwise hold the agent turn until
 * the conversations route's 120s fallback. 60s covers normal dev commands
 * (ls, grep, build steps, short tests) while bounding runaway ones; models
 * can still pass an explicit `timeout` argument for longer operations.
 */
const DEFAULT_BASH_TIMEOUT_SECS = 60;

/** Bash operations wrapper that injects the default timeout when absent. */
function createBashOperationsWithDefaultTimeout(): BashOperations {
  const base = createLocalBashOperations();
  return {
    exec: async (command, cwd, options) => {
      const timeout =
        options.timeout !== undefined && options.timeout > 0
          ? options.timeout
          : DEFAULT_BASH_TIMEOUT_SECS;
      return base.exec(command, cwd, { ...options, timeout });
    },
  };
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export class Employee1AgentService {
  /** Reference to the Pi SDK SessionManager for metadata access. */
  private sessionManager: SessionManager | null = null;
  private session: AgentSession | null = null;
  private subscriberCleanup: (() => void) | null = null;
  private sessionDir: string = '';
  /** In-memory cache of all saved sessions, rebuilt at startup. */
  private static _allSessions: Map<string, SessionInfo> | null = null;
  private static _allSessionsCacheTime = 0;
  private static readonly ALL_SESSIONS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 min
  private providerPool: import('./provider-pool').ProviderPool | null = null;
  channelManager: ChannelManager = new ChannelManager();
  cronScheduler: CronScheduler = new CronScheduler()
  skills: Map<string, SkillRegistryEntry> = new Map()

  // -----------------------------------------------------------------------
  // Performance Stats
  // -----------------------------------------------------------------------

  /** Total number of prompts executed. */
  promptCount: number = 0
  /** Cumulative tokens spent (estimated via message length). */
  totalTokens: number = 0
  /** Cumulative prompt latency in milliseconds. */
  totalLatencyMs: number = 0
  /** Total number of failed prompts. */
  errorCount: number = 0
  /** Last error message, if any. */
  lastError: string | null = null

  /** Tracing and guardrails (v3.0 Agent Collaboration). */
  tracer: typeof tracer = tracer;
  guardrails: typeof guardrails = guardrails;
  private _currentTraceSpanId: string | null = null
  private _compactingPromise: Promise<void> | undefined = undefined
  private static readonly MESSAGE_COMPACT_THRESHOLD = 30;
  /** 上次自动压缩时间（配合 MIN_COMPACT_INTERVAL_MS 限频） */
  private _lastCompactTime: number | null = null;
  private static readonly MIN_COMPACT_INTERVAL_MS = 60_000;

  /**
   * Max tool executions per prompt. Above this the agent loop is aborted so a
   * runaway tool loop (e.g. the model investigating a trivial chat message)
   * cannot spin until the route's 120s timeout and leave the user without a
   * reply. The route persists the partial assistant text accumulated so far.
   */
  private static readonly MAX_TOOL_STEPS_PER_PROMPT = 12;
  /** Tool executions counted in the current prompt (reset on each prompt()). */
  private _toolStepCount = 0;

  /** Broadcast msg_id for streamed events of the current prompt. Set by the
   * conversations route to the server-assigned message id so the renderer's
   * active-request filter does not drop thought/tool events (it compares
   * against the id of the last sent message). */
  private _broadcastMsgId: string | null = null;

  /** True while a prompt is in flight. initialize() must never dispose the
   * session mid-prompt — the conversations route's warmup fires on every
   * conversation mount and would otherwise tear down the running agent,
   * leaving the user with a bare "已收到" ack instead of a real reply. */
  private _isPrompting = false;

  /** Conversation id the current session belongs to. Tracks per-conversation
   * session switching so switching chats restores each chat's own model
   * context instead of losing it (or sharing another chat's messages). */
  private _sessionConvId: string | null = null;

  /** Whether a prompt is currently running. */
  get isPrompting(): boolean {
    return this._isPrompting;
  }

  /** Session id of the current session, if any. */
  getSessionId(): string | null {
    return this.session?.sessionId ?? null;
  }

  /** Set the message id used for stream broadcasts of the current prompt. */
  setBroadcastMsgId(id: string | null): void {
    this._broadcastMsgId = id;
  }

  // -----------------------------------------------------------------------
  // Lifecycle
  // -----------------------------------------------------------------------

  /**
   * Initialise the Pi AgentSession with the given options.
   * Creates a new session or restores an existing persisted session.
   */
  async initialize(options: Employee1InitializeOptions = {}): Promise<void> {
    if (this.session && this._isPrompting) {
      // Never tear down a session that is mid-prompt: warmup fires whenever a
      // conversation mounts, and disposing here would abort the running turn
      // so its route persists only a "已收到" fallback. The next prompt's
      // needsRefresh check re-initializes when the model actually changed.
      console.warn('[Employee1AgentService] initialize skipped: prompt in progress');
      return;
    }
    // Idempotent warmup: the conversations route (and the UI warmup endpoint)
    // call initialize on every conversation mount. When the session already
    // uses the requested model, rebuilding it would wipe the conversation's
    // model context — skip instead so chat history/memory survives switching.
    if (this.session && options.model && !this._isPrompting) {
      const cur = this.session.model;
      const same = !!cur && cur.provider === options.model.provider && cur.id === options.model.id;
      if (same) {
        console.log('[Employee1AgentService] initialize skipped: model unchanged');
        return;
      }
    }
    if (this.session) {
      await this.dispose();
    }
    // Reset stats on re-initialization so they reflect the new session
    this.promptCount = 0;
    this.totalLatencyMs = 0;
    this.totalTokens = 0;
    this.errorCount = 0;
    this.lastError = null;
    this.resetStats();

    this.sessionDir = options.sessionDir ?? this.getDefaultSessionDir();

    // Resolve model — prefer explicit model, then providerPool, then default
    let model = options.model;
    if (!model && options.providerPool) {
      const pool = new ProviderPool(options.providerPool);
      await pool.initialize();
      model = pool.getCurrentModel();
      this.providerPool = pool;
    }

    // Create persisted SessionManager so Pi auto-saves messages in JSONL format.
    // When restoreLastSession is true, continue the most recent session.
    const sessionDir = this.getSessionDir();
    const sessionManager = options.restoreLastSession
      ? SessionManager.continueRecent(options.cwd ?? process.cwd(), sessionDir)
      : SessionManager.create(options.cwd ?? process.cwd(), sessionDir);

    // Build handoff tool(s) if we have registered targets
    let handoffTools: Array<{ name: string; label: string; description: string; parameters: { type: string; properties: Record<string, unknown>; required: string[] }; execute: (args: Record<string, unknown>) => Promise<string> }> = [];
    if (this._handoffTargets.size > 0) {
      handoffTools = this.buildHandoffToolDefinitions();
    }
    const allCustomTools = [
      ...(options.customTools || []),
      ...handoffTools,
      // Override the built-in bash tool with one that enforces a default
      // timeout (see createBashOperationsWithDefaultTimeout). The SDK tool
      // registry replaces built-ins by name, so registering 'bash' here swaps
      // in the guarded version while keeping the standard behaviour and
      // rendering. The model can still pass an explicit timeout per command.
      createBashToolDefinition(options.cwd ?? process.cwd(), {
        operations: createBashOperationsWithDefaultTimeout(),
      }),
    ];

    let result: Awaited<ReturnType<typeof createAgentSession>>;
    try {
      // AuthStorage + ModelRegistry are required: without them Pi's agent
      // loop cannot resolve the API key and fails with
      // "Cannot continue from message role: assistant" (verified via SDK
      // repro — same session+pipeline resolves cleanly once provided).
      const authStorage = AuthStorage.create();
      const modelRegistry = ModelRegistry.create(authStorage);
      result = await createAgentSession({
        model: model ?? getModel('anthropic', 'claude-sonnet-4-20250514'),
        tools: options.tools ?? ['read', 'bash', 'edit', 'write'],
        customTools: allCustomTools as NonNullable<Parameters<typeof createAgentSession>[0]>['customTools'],
        cwd: options.cwd ?? process.cwd(),
        sessionManager,
        authStorage,
        modelRegistry,
      });
    } catch (err) {
      // Session creation failed after the previous session was disposed above.
      // Clear the stale reference so prompt() fails cleanly instead of using a
      // disposed session, and let the caller retry initialization.
      this.session = null;
      this.sessionManager = null;
      throw err;
    }

    this.session = result.session;
    this.sessionManager = sessionManager;
    this.setupEventForwarding();

    // Inject provider API keys into the Pi SDK auth storage (runtime
    // overrides) so model calls don't depend on process.env — fixes
    // "No API key found for <provider>" on fresh machines and providers
    // saved under the Custom platform.
    await this.syncProviderApiKeys();

    // Warm the session list cache so savedSessionsCount is accurate
    Employee1AgentService.getAllSessions().catch(() => {/* background warm */});
  }

  /**
   * Ensure the live session belongs to the given conversation.
   *
   * Conversations keep their own Pi SDK session (persisted to a per-session
   * jsonl file, referenced by conv.extra.session_id). Switching conversations
   * restores that chat's own model context instead of wiping it (warmup used
   * to rebuild an empty session on every mount) or leaking another chat's
   * messages into this one.
   *
   * - Same conversation already active → no-op (rebuilds only if the model
   *   differs from the requested one).
   * - A persisted session id is provided → loadSession() restores it.
   * - Otherwise → create a fresh session (tearing down the previous one via
   *   the light teardown, not the full dispose that stops channels/cron).
   *
   * @returns true when the live session is bound to `convId` after the call.
   *          false when a prompt is in flight and the swap was skipped — the
   *          caller must NOT persist a session id in that case (getSessionId()
   *          would return the other conversation's session and misbind it).
   */
  async ensureSession(
    convId: string,
    model?: CreateAgentSessionOptions['model'],
    sessionId?: string | null
  ): Promise<boolean> {
    if (this._isPrompting) {
      // Cannot swap sessions mid-prompt. Keep the current one; the next
      // prompt (after this turn settles) re-enters ensureSession and then
      // switches over. Multi-conversation concurrent prompts stay unsupported
      // by design (single session architecture) — documented limitation.
      console.warn('[Employee1AgentService] ensureSession skipped: prompt in progress');
      return false;
    }
    if (this.session && this._sessionConvId === convId) {
      if (model && this.session.model && (this.session.model.provider !== model.provider || this.session.model.id !== model.id)) {
        await this.initialize({ model });
      }
      return true;
    }
    // Try restoring this conversation's own persisted session.
    if (sessionId && (await this.loadSession(sessionId))) {
      this._sessionConvId = convId;
      if (model && this.session && this.session.model && (this.session.model.provider !== model.provider || this.session.model.id !== model.id)) {
        await this.initialize({ model });
      }
      return true;
    }
    // No persisted session (or load failed) — create a fresh one. Drop the
    // current session reference first so the idempotent warmup guard in
    // initialize() (model unchanged) does not skip the rebuild.
    this.teardownEventForwarding();
    this.session = null;
    this.sessionManager = null;
    await this.initialize({ model: model as never });
    this._sessionConvId = convId;
    return true;
  }

  /** Clear the session↔conversation binding (used on dispose/reset). */
  clearSessionBinding(): void {
    this._sessionConvId = null;
  }

  /**
   * Push all configured provider API keys into the Pi SDK auth storage as
   * runtime overrides (highest priority in getApiKey resolution). Safe to
   * call after provider CRUD or session (re)initialization.
   */
  async syncProviderApiKeys(): Promise<void> {
    try {
      const authStorage = (this.session as { modelRegistry?: { authStorage?: { setRuntimeApiKey(p: string, k: string): void } } } | null)?.modelRegistry?.authStorage;
      if (!authStorage) return;
      const { ProviderPool } = await import('./provider-pool');
      const pool = await ProviderPool.getInstance();
      const providers = pool.getProviders();
      let injected = 0;
      for (const p of providers) {
        if (p.apiKey) {
          authStorage.setRuntimeApiKey(p.type || p.id, p.apiKey);
          injected++;
        }
      }
      if (injected > 0) {
        console.log(`[Employee1AgentService] Injected ${injected} provider API key(s) into Pi SDK runtime auth`);
      }
    } catch (err) {
      console.warn('[Employee1AgentService] syncProviderApiKeys failed:', err);
    }
  }

  /**
   * Send a prompt to the agent. The agent streams back events via the
   * event forwarding system rather than returning a single response.
   *
   * v3.0: Includes guardrail checks and tracing for Agent Collaboration.
   */
  async prompt(message: string, images?: ImageContent[]): Promise<void> {
    if (!this.session) {
      throw new Error('Employee1AgentService not initialized. Call initialize() first.');
    }

    // v3.0: Input guardrail check
    const inputCheck = await this.guardrails.checkInput(message);
    if (inputCheck.action === 'block') {
      throw new Error(`Input blocked by guardrail: ${inputCheck.message}`);
    }
    if (inputCheck.action === 'warn') {
      console.warn('[Employee1AgentService] Input guardrail warning:', inputCheck.message);
    }

    // v3.0: Start trace span
    const traceSpanId = this.tracer.startSpan('prompt', `prompt: ${message.substring(0, 80)}`, {
      parentId: this._currentTraceSpanId,
      metadata: { messageLength: message.length },
    });
    this._currentTraceSpanId = traceSpanId;

    // Auto-compact: trigger compression when conversation grows beyond threshold.
    // Guard with a local promise to prevent TOCTOU between isCompacting check and compact() call.
    if (this.session.messages.length >= Employee1AgentService.MESSAGE_COMPACT_THRESHOLD && !this.session.isCompacting && !this._compactingPromise && (!this._lastCompactTime || Date.now() - this._lastCompactTime > Employee1AgentService.MIN_COMPACT_INTERVAL_MS)) {
      this._lastCompactTime = Date.now();
      this._compactingPromise = (async () => {
        console.log(`[Employee1AgentService] Auto-compacting (${this.session!.messages.length} messages)...`);
        try {
          await this.session!.compact();
          console.log('[Employee1AgentService] Compact completed');
        } catch (err) {
          console.warn('[Employee1AgentService] Compact failed (non-blocking):', err);
        } finally {
          this._compactingPromise = undefined;
        }
      })();
      // Don't await — compact runs in background
    }

    const t0 = performance.now();
    this._toolStepCount = 0;
    this._isPrompting = true;
    console.log(`[Employee1AgentService] prompt() start: "${message.substring(0, 40)}" conv=${this._currentConversationId ?? 'n/a'} session=${!!this.session} model=${this.session?.model?.provider ?? '?'}/${this.session?.model?.id ?? '?'}`);

    try {
      // Pre-prompt: inject handoff targets if available (Agent-as-Tool)
      const handoffPrompt = this.buildHandoffSystemPrompt()
      const fullMessage = handoffPrompt
        ? `<system_context>${handoffPrompt}</system_context>\n\n${message}`
        : message

      await this.session.prompt(fullMessage, { images });
      console.log(`[Employee1AgentService] prompt() resolved in ${(performance.now() - t0).toFixed(0)}ms, session messages=${this.session?.messages?.length ?? '?'}`);

      // v3.0: Output guardrail check on the last assistant message
      if (this.session) {
        const msgs = this.session.messages;
        for (let i = msgs.length - 1; i >= 0; i--) {
          // Pi SDK 消息类型用字面量 role 判别（assistant content 为数组），展开窄化会成 never
          const m = msgs[i] as { role?: string; content?: unknown };
          if (m.role === 'assistant' && typeof m.content === 'string' && m.content.length > 0) {
            const outputCheck = await this.guardrails.checkOutput(m.content);
            if (outputCheck.action === 'warn') {
              console.warn('[Employee1AgentService] Output guardrail warning:', outputCheck.message);
            }
            break;
          }
        }
      }
    } catch (err) {
      this.errorCount++;
      this.lastError = String(err);
      console.error(`[Employee1AgentService] prompt() FAILED after ${(performance.now() - t0).toFixed(0)}ms:`, err);
      this.tracer.endSpan(traceSpanId, {
        error: String(err),
        tokens: message.length * 2,
      });
      this._currentTraceSpanId = null;

      // Emit error event through wsBroadcast so the frontend (including health
      // check) receives a notification instead of timing out silently.
      if (Employee1AgentService.wsBroadcast) {
        Employee1AgentService.wsBroadcast('message.stream', {
          type: 'error',
          conversation_id: this._currentConversationId ?? this.session?.sessionId,
          data: { type: 'error', error: String(err), content: '' },
        });
      }

      throw err;
    } finally {
      this._isPrompting = false;
      const duration = performance.now() - t0;
      this.promptCount++;
      this.totalLatencyMs += duration;
      this.totalTokens += message.length * 2;

      // Only endSpan in finally if catch didn't already handle it
      // (catch sets _currentTraceSpanId = null to signal completion)
      if (this._currentTraceSpanId !== null) {
        this.tracer.endSpan(traceSpanId, {
          tokens: message.length * 2,
          metadata: { duration },
        });
      }
      this._currentTraceSpanId = null;

      // Pi SDK SessionManager auto-persists messages to .jsonl.
      // No additional save needed.
    }
  }

  /**
   * Get the last assistant message content from the current session.
   * Used by WeChat bridge to extract the AI response after prompt() completes.
   */
  getLastAssistantResponse(): string | null {
    if (!this.session) return null;
    const msgs = this.session.messages;
    if (!msgs) return null;
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i] as { role?: string; content?: unknown };
      if (m.role !== 'assistant') continue;
      // Pi SDK content may be a string or an array of content parts
      if (typeof m.content === 'string' && m.content.length > 0) return m.content;
      if (Array.isArray(m.content)) {
        for (const part of m.content) {
          if (part && typeof part === 'object' && part.type === 'text' && typeof part.text === 'string' && part.text.length > 0) {
            return part.text;
          }
        }
      }
    }
    return null;
  }

  /** All messages from the current agent session (empty when none). */
  getSessionMessages(): AgentSession['messages'] {
    return this.session?.messages ?? [];
  }

  /** Sanitize handoff input to prevent XML injection and limit length. */
  private sanitizeHandoffInput(input: string): string {
    return input.replace(/[<>"']/g, '').substring(0, 200);
  }
  
  /**
   * Send a handoff prompt — a focused task delegation to a specific assistant.
   * Used internally by executeHandoff() and also exposed as a custom tool.
   */
  async handoffPrompt(targetName: string, targetDescription: string, task: string): Promise<string> {
    if (!this.session) throw new Error('Agent not initialized')

    // Sanitize inputs to prevent XML/tag injection
    const safeName = this.sanitizeHandoffInput(targetName);
    const safeDesc = this.sanitizeHandoffInput(targetDescription);

    // Guardrail checks
    const inputCheck = await this.guardrails.checkInput(task);
    if (inputCheck.action === 'block') {
      throw new Error('Handoff blocked by input guardrail: ' + inputCheck.message);
    }

    const handoffMsg = `<handoff target="${safeName}">\nYou are now acting as "${safeName}".\nDescription: ${safeDesc}\n\nTask: ${task}\n\nComplete this task and provide the result below.\n</handoff>`

    await this.session.prompt(handoffMsg)

    // Extract the last assistant message as result
    const msgs = this.session.messages
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i] as { role?: string; content?: unknown }
      if (m.role === 'assistant' && typeof m.content === 'string' && m.content.length > 0) {
        // Output guardrail check
        const outputCheck = await this.guardrails.checkOutput(m.content);
        if (outputCheck.action === 'block') {
          throw new Error('Handoff blocked by output guardrail: ' + outputCheck.message);
        }
        return m.content
      }
    }
    return '(no result produced)'
  }

  /**
   * Abort the current agent operation (streaming, tool execution, etc.).
   */
  async abort(): Promise<void> {
    if (!this.session) return;
    await this.session.abort();
  }

  /**
   * Steer the running agent: queue a user message that is delivered at the
   * next step boundary (after the current assistant turn finishes its tool
   * calls, before the next LLM call) — without aborting the in-flight request.
   *
   * Uses the Pi SDK's native `session.steer()` (same semantics as
   * deepseek-harness-desktop's `agent.steer()` → next-step inbox). When the
   * agent is idle, the message is sent as a normal prompt instead.
   *
   * @param text - user message to inject into the current turn.
   * @param images - optional image attachments.
   */
  async steerMessage(text: string, images?: ImageContent[]): Promise<void> {
    if (!this.session) {
      throw new Error('Employee1AgentService not initialized. Call initialize() first.');
    }
    if (this.session.isStreaming) {
      // Running: queue for the next step boundary. Pi SDK expands skill
      // commands and prompt templates, and errors on extension commands.
      await this.session.steer(text, images);
      return;
    }
    // Idle: a plain prompt is the correct delivery (matches dsh: steer while
    // idle becomes a woken prompt turn).
    await this.prompt(text, images);
  }

  /** Read-only list of pending steering messages (for queue UI). */
  getSteeringMessages(): string[] {
    if (!this.session) return [];
    try {
      return [...this.session.getSteeringMessages()];
    } catch {
      return [];
    }
  }

  /** Read-only list of pending follow-up messages (for queue UI). */
  getFollowUpMessages(): string[] {
    if (!this.session) return [];
    try {
      return [...this.session.getFollowUpMessages()];
    } catch {
      return [];
    }
  }

  /**
   * Return a snapshot of the current session state for the IPC consumer.
   */
  getState(): Employee1SessionState {
    if (!this.session) {
      return {
        model: null,
        modelProvider: null,
        isStreaming: false,
        messageCount: 0,
        sessionId: '',
        sessionName: undefined,
        activeTools: [],
        retryAttempt: 0,
        isCompacting: false,
        memoryUsageBytes: undefined,
      };
    }

    const model = this.session.model;
    const messages = this.session.messages;

    // Refresh the session list cache asynchronously if stale
    this.refreshSessionCacheIfStale();

    return {
      model: model?.id ?? null,
      modelProvider: model?.provider ?? null,
      isStreaming: this.session.isStreaming,
      messageCount: messages.length,
      sessionId: this.session.sessionId,
      sessionName: this.sessionManager?.getSessionName?.() ?? this.session.sessionName,
      activeTools: this.session.getActiveToolNames(),
      retryAttempt: this.session.retryAttempt,
      isCompacting: this.session.isCompacting,
      memoryUsageBytes: undefined,
      currentModelName: model?.name,
      savedSessionsCount: Employee1AgentService._allSessions?.size ?? 0,
    };
  }

  /**
   * Return backend status for health checks.
   */
  getBackendStatus(): { running: boolean; agentType: string; model: string } {
    return {
      running: true,
      agentType: 'employee1',
      model: this.session?.model?.id ?? 'unknown',
    };
  }

  // -----------------------------------------------------------------------
  // Session Persistence
  // -----------------------------------------------------------------------

  /**
   * Load a session from disk by session ID.
   * Disposes the current session and creates a new one with the saved model.
   * Returns true on success, false if the session file is not found or invalid.
   */
  async loadSession(sessionId: string): Promise<boolean> {
    const sessionDir = this.getSessionDir();

    // Find the .jsonl file matching this session ID
    let sessionFile: string | undefined;
    try {
      const files = await fsp.readdir(sessionDir);
      for (const file of files) {
        if (file.endsWith('.jsonl') && file.includes(sessionId)) {
          sessionFile = path.join(sessionDir, file);
          break;
        }
      }
    } catch (err) {
      console.warn('[Employee1AgentService] loadSession: failed to read session dir', sessionDir, err);
      return false;
    }
    if (!sessionFile) return false;

    // Save old session state in case recovery is needed
    const oldSession = this.session;
    const oldCleanup = this.subscriberCleanup;

    this.teardownEventForwarding();
    this.session = null;

    try {
      // Open the saved session file
      const sessionManager = SessionManager.open(sessionFile, sessionDir, process.cwd());
      const result = await createAgentSession({
        cwd: process.cwd(),
        sessionManager,
      });

      this.session = result.session;
      this.sessionManager = sessionManager;
      this.setupEventForwarding();

      // Dispose old session only after new one is fully ready
      if (oldSession) {
        oldSession.dispose();
      }

      return true;
    } catch (err) {
      // Recovery: restore the old session if createAgentSession failed
      console.error('[Employee1AgentService] loadSession failed, restoring old session:', err);
      this.session = oldSession;
      if (oldSession) this.setupEventForwarding();
      return false;
    }
  }

  /**
   * Refresh the session cache in background if it's stale.
   * Fire-and-forget — doesn't block getState().
   */
  private refreshSessionCacheIfStale(): void {
    const now = Date.now();
    const stale = !Employee1AgentService._allSessions ||
      (now - Employee1AgentService._allSessionsCacheTime) >= Employee1AgentService.ALL_SESSIONS_CACHE_TTL_MS;
    if (stale) {
      Employee1AgentService.getAllSessions().catch(() => {/* background refresh */});
    }
  }

  /**
   * Get all saved sessions using Pi SDK SessionManager.
   * Results are cached in memory (built on first call).
   * Call with forceRefresh=true to rescan all JSONL files.
   * Returns sessions sorted by modification time (newest first).
   */
  static async getAllSessions(forceRefresh = false): Promise<import('@earendil-works/pi-coding-agent').SessionInfo[]> {
    const now = Date.now();
    if (Employee1AgentService._allSessions && !forceRefresh &&
        (now - Employee1AgentService._allSessionsCacheTime) < Employee1AgentService.ALL_SESSIONS_CACHE_TTL_MS) {
      return Array.from(Employee1AgentService._allSessions.values())
        .sort((a, b) => b.modified.getTime() - a.modified.getTime());
    }
    const sessions = await SessionManager.listAll();
    Employee1AgentService._allSessions = new Map(
      sessions.map((s) => [s.id, s])
    );
    Employee1AgentService._allSessionsCacheTime = now;
    return sessions;
  }

  // Execute a multi-agent team task
  async executeTeamTask(task: string): Promise<string> {
    if (!this.session) throw new Error('Employee #1 session not initialized. Call initialize() first.');
    const model = this.session.model;
    if (!model) throw new Error('No model available');
    const engine = new AgentTeamEngine({ model });

    // Forward status events to IPC
    bridge.emit('e1:event', { type: 'team_task_start', payload: { task: task.substring(0, 200) } });

    let result: string;
    let timer: NodeJS.Timeout | undefined;
    try {
      // Guard against a hung LLM/agent crew: the engine has no internal
      // timeout, so race the task against a deadline and dispose on timeout.
      const TEAM_TASK_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Team task timed out after 10 minutes')), TEAM_TASK_TIMEOUT_MS);
      });
      result = await Promise.race([engine.executeTask(task), timeoutPromise]);
      clearTimeout(timer);
    } catch (err) {
      if (timer) clearTimeout(timer);
      bridge.emit('e1:event', { type: 'team_task_error', payload: { error: String(err) } });
      // Dispose engine before throwing to avoid masking the original error
      try { await engine.dispose(); } catch { /* ignore dispose error */ }
      throw err;
    }

    // Only emit success and cleanup on happy path
    try { await engine.dispose(); } catch { /* ignore */ }
    bridge.emit('e1:event', { type: 'team_task_complete', payload: { result: result.substring(0, 500) } });
    return result;
  }

  /** Pending listeners queued before session is ready. */
  private pendingListeners: Array<(event: AgentSessionEvent) => void> = [];

  /** Subscribe to agent session events. Returns cleanup function. */
  subscribe(listener: (event: AgentSessionEvent) => void): () => void {
    if (this.session) {
      return this.session.subscribe(listener);
    }
    // Queue listener; setupEventForwarding will drain the queue
    console.warn('[Employee1AgentService] subscribe called before session is ready, queuing');
    this.pendingListeners.push(listener);
    return () => {
      const idx = this.pendingListeners.indexOf(listener);
      if (idx >= 0) this.pendingListeners.splice(idx, 1);
    };
  }

  /** Get the directory for session persistence files. */
  private getSessionDir(): string {
    return this.sessionDir || this.getDefaultSessionDir();
  }

  /** Default session storage directory: {userData}/employee1-sessions */
  private getDefaultSessionDir(): string {
    try {
      return path.join(getDataPath(), 'employee1-sessions');
    } catch {
      return path.join(process.cwd(), '.employee1-sessions');
    }
  }

  /**
   * Full cleanup: tear down the session, unsubscribe listeners.
   */
  async dispose(): Promise<void> {
    this.teardownEventForwarding();

    // Stop channel plugins to release resources
    if (this.channelManager) {
      try { await this.channelManager.stopAll?.(); } catch (e) {
        console.warn('[AgentService] channelManager stopAll failed:', e);
      }
    }
    // Stop cron scheduler to prevent leftover timers
    if (this.cronScheduler) {
      try { this.cronScheduler.stopAll?.(); } catch (e) {
        console.warn('[AgentService] cronScheduler stopAll failed:', e);
      }
    }

    if (this.session) {
      this.session.dispose();
      this.session = null;
    }
  }

  /** Initialize channel plugins. Called after session is ready. */
  async initChannels(config?: { telegramBotToken?: string }): Promise<void> {
    // Guard: prevent duplicate initialization
    if (this.channelManager.getPlugin('telegram')?.isRunning()) {
      console.warn('[Channels] Telegram already initialized, skipping');
      return;
    }

    if (config?.telegramBotToken) {
      const tg = new TelegramChannel()
      tg.setMessageHandler(async (msg) => {
        try {
          await this.prompt(msg.text)
        } catch (err) {
          console.error('[Channels] Telegram handler failed:', err);
          return `❌ Failed to process: ${(err as Error).message}`;
        }
        return `✅ Received your message. Full response is available in the desktop app.`
      })
      try {
        await tg.initialize({ enabled: true, botToken: config.telegramBotToken })
      } catch (err) {
        console.error('[Channels] Telegram init failed, cleaning up:', err);
        (tg as { dispose?: () => void }).dispose?.();
        throw err;
      }
      this.channelManager.register(tg)
      await this.channelManager.startAll()
    }
  }

  /** Initialize cron scheduler. */
  initCronScheduler(): void {
    this.cronScheduler.onTask(async (task) => {
      if (!this.session) {
        console.warn('[Cron] Task skipped: session not ready');
        return 'Session not ready';
      }
      return await this.executeTeamTask(task.task)
    })
    this.cronScheduler.startAll()
  }

  /**
   * Sync persisted cron jobs into the scheduler (startup + CRUD bridge).
   * Each job is mapped from the frontend ICronJob shape to a CronTask:
   * schedule.kind: 'every' → interval, 'cron' → croner expression, 'at' → one-shot.
   * @param onRun - optional callback fired after each task run so the owning
   * layer (server) can persist last-run state back into the job record.
   */
  syncCronJobs(
    jobs: Array<Record<string, unknown>>,
    onRun?: (id: string, outcome: { ok: boolean; result?: string; error?: string }) => void,
  ): void {
    for (const job of jobs) {
      const id = String(job.id ?? '')
      const name = String(job.name ?? id)
      const enabled = job.enabled !== false
      const target = job.target as { payload?: { kind?: string; text?: string } } | undefined
      const text = target?.payload?.text ?? String(job.prompt ?? '')
      const schedule = job.schedule as CronSchedule | undefined
      const intervalMs = typeof job.intervalMs === 'number' ? job.intervalMs : undefined
      this.cronScheduler.addTask({
        id,
        name,
        task: text,
        enabled,
        ...(schedule ? { schedule } : intervalMs !== undefined ? { intervalMs } : {}),
        lastRun: typeof job.last_run_at_ms === 'number' ? new Date(job.last_run_at_ms as number).toISOString() : undefined,
        ...(onRun ? { onRun: (task, outcome) => onRun(task.id, outcome) } : {}),
      })
    }
  }

  // -----------------------------------------------------------------------
  // Skill Registry
  // -----------------------------------------------------------------------

  /** Register a single skill. */
  registerSkill(entry: SkillRegistryEntry): void {
    this.skills.set(entry.name, entry)
  }

  /** Register multiple skills at once. */
  registerSkills(entries: SkillRegistryEntry[]): void {
    for (const e of entries) this.skills.set(e.name, e)
  }

  /** Get available skill names+descriptions (Layer 1 — system prompt). */
  getAvailableSkills(): Array<{ name: string; description: string }> {
    return Array.from(this.skills.values()).map(s => ({
      name: s.name,
      description: s.description,
    }))
  }

  /** Load full skill content by name (Layer 2 — tool_result). */
  loadSkill(name: string): string | null {
    const skill = this.skills.get(name)
    // SkillRegistryEntry 的字段为 context（此前写 content 导致运行时恒为 null）
    return skill ? skill.context : null
  }

  // -----------------------------------------------------------------------
  // Agent Collaboration: Handoff + Agent-as-Tool (v3.0)
  // -----------------------------------------------------------------------

  /** Available handoff targets (other assistants). */
  private _handoffTargets: Map<string, { name: string; description: string }> = new Map()

  /**
   * Register an assistant as a handoff target (Agent-as-Tool).
   * Makes the assistant available for other agents to delegate tasks to.
   */
  registerHandoffTarget(id: string, name: string, description: string): void {
    this._handoffTargets.set(id, { name, description })
  }

  /** Register multiple handoff targets at once. */
  registerHandoffTargets(targets: Array<{ id: string; name: string; description: string }>): void {
    for (const t of targets) {
      this._handoffTargets.set(t.id, { name: t.name, description: t.description })
    }
  }

  /** Get list of available handoff targets for the Agent-as-Tool prompt injection. */
  getHandoffTargets(): Array<{ id: string; name: string; description: string }> {
    return Array.from(this._handoffTargets.entries()).map(([id, info]) => ({
      id,
      name: info.name,
      description: info.description,
    }))
  }

  /**
   * Execute a handoff: delegate a task to another assistant.
   * The target assistant is identified by `targetId`.
   * The task description is passed as `task`.
   * Returns the result from the target assistant.
   *
   * v3.0: Includes cross-assistant context relay (recent conversation
   * context is bundled into the handoff prompt) and tracing.
   */
  async executeHandoff(targetId: string, task: string): Promise<string> {
    const target = this._handoffTargets.get(targetId)
    if (!target) {
      throw new Error(`Handoff target '${targetId}' not found`)
    }

    if (!this.session) {
      throw new Error('Agent not initialized')
    }

    // Guardrail check before handoff
    const inputCheck = await this.guardrails.checkInput(task);
    if (inputCheck.action === 'block') {
      throw new Error('Handoff blocked by input guardrail: ' + inputCheck.message);
    }

    // v3.0: Trace the handoff
    const handoffSpanId = this.tracer.startSpan('handoff', `handoff to ${target.name}`, {
      parentId: this._currentTraceSpanId,
      metadata: { targetId, targetName: target.name, taskLength: task.length },
    });

    try {
      // Sanitize target name/description to prevent XML injection
      const safeName = this.sanitizeHandoffInput(target.name);
      const safeDesc = this.sanitizeHandoffInput(target.description);

      // v3.0: Cross-assistant context relay — include recent conversation context
      const recentContext = this._buildHandoffContext();

      const handoffPrompt = `<handoff target="${safeName}">
You are now acting as "${safeName}".
Description: ${safeDesc}

${recentContext}

Task from the requesting agent:
${task}

Complete this task and provide your result below.
</handoff>`

      await this.session.prompt(handoffPrompt)

      // Return the last assistant message as the result
      const messages = this.session.messages
      let result = ''
      for (let i = messages.length - 1; i >= 0; i--) {
        const msg = messages[i]
        if (msg.role === 'assistant' && msg.content && typeof msg.content === 'string') {
          result = msg.content
          break
        }
      }

      // Output guardrail check on the handoff result
      if (result) {
        const outputCheck = await this.guardrails.checkOutput(result);
        if (outputCheck.action === 'block') {
          throw new Error('Handoff blocked by output guardrail: ' + outputCheck.message);
        }
      }

      this.tracer.endSpan(handoffSpanId, {
        tokens: (task.length + result.length) * 2,
        metadata: { resultLength: result.length },
      });

      return result || '(no result)'
    } catch (err) {
      this.tracer.endSpan(handoffSpanId, {
        error: String(err),
      });
      throw err;
    }
  }

  /**
   * Build a context summary from recent conversation messages for handoff relay.
   * Includes the last 5 user messages and their assistant responses, truncated.
   */
  private _buildHandoffContext(): string {
    if (!this.session) return '';

    const messages = this.session.messages;
    const recentMessages = messages.slice(-10); // last 5 exchanges (user + assistant)

    if (recentMessages.length === 0) return '';

    let context = '## Conversation Context (recent messages)\n\n';
    for (const rawMsg of recentMessages) {
      const msg = rawMsg as { role?: string; content?: unknown };
      if (msg.role === 'user' && typeof msg.content === 'string') {
        const truncated = msg.content.length > 500
          ? msg.content.substring(0, 500) + '...'
          : msg.content;
        context += `User: ${truncated}\n\n`;
      } else if (msg.role === 'assistant' && typeof msg.content === 'string') {
        const truncated = msg.content.length > 300
          ? msg.content.substring(0, 300) + '...'
          : msg.content;
        context += `Assistant: ${truncated}\n\n`;
      }
    }
    return context;
  }

  /**
   * Build Pi SDK custom tool definitions for available handoff targets.
   * Allows the AI to delegate tasks using standard tool-call syntax.
   */
  buildHandoffToolDefinitions(): Array<{
    name: string;
    label: string;
    description: string;
    parameters: { type: string; properties: Record<string, unknown>; required: string[] };
    execute: (args: Record<string, unknown>) => Promise<string>;
  }> {
    const targets = this.getHandoffTargets();
    if (targets.length === 0) return [];

    // Build a list of available specialists as a JSON string for the tool description
    const specialistList = targets
      .map((t) => `- ${t.name} (${t.id}): ${t.description}`)
      .join('\n');

    return [{
      name: 'handoff_to_agent',
      label: 'Handoff to Specialist',
      description: `Delegate a sub-task to a specialist assistant. Available specialists:\n${specialistList}\n\nUse this when a task requires expertise you don't have. Provide a clear task description so the specialist can work independently.`,
      parameters: {
        type: 'object',
        properties: {
          targetId: {
            type: 'string',
            description: `The ID of the target specialist. Choose from: ${targets.map(t => t.id).join(', ')}`,
          },
          task: {
            type: 'string',
            description: 'The task to delegate. Be specific about what needs to be done.',
          },
        },
        required: ['targetId', 'task'],
      },
      execute: async (args: Record<string, unknown>): Promise<string> => {
        const targetId = String(args.targetId || '');
        const task = String(args.task || '');
        return this.executeHandoff(targetId, task);
      },
    }];
  }

  /**
   * Build the Agent-as-Tool prompt fragment that tells the AI which
   * assistants are available for handoff.
   */
  buildHandoffSystemPrompt(): string {
    const targets = this.getHandoffTargets()
    if (targets.length === 0) return ''

    let prompt = `\n\n## Available Specialists\n\nYou can delegate sub-tasks to these specialists using the \`handoff_to_agent\` tool:\n\n`
    for (const t of targets) {
      prompt += `- **${t.name}** (\`${t.id}\`): ${t.description}\n`
    }
    prompt += `\nWhen a task requires expertise outside your capabilities, use handoff_to_agent to delegate the appropriate specialist. They will return their results for you to incorporate.\n`
    return prompt
  }

  // -----------------------------------------------------------------------
  // Event forwarding
  // -----------------------------------------------------------------------

  /** Optional callback: broadcast an event to all WebSocket clients.
   *  Set by server.ts to forward Pi SDK events to the frontend.
   *  This bridges the gap between Pi SDK's internal events and the
   *  WebSocket message.stream events that the conversation page expects. */
  static wsBroadcast: ((type: string, payload: unknown) => void) | null = null;

  /**
   * The HTTP conversation ID that the current prompt belongs to.
   * Set by the conversations handler BEFORE calling prompt(),
   * so wsBroadcast can include the correct conversation_id in events.
   * The Pi SDK sessionId is different from the HTTP conversation ID,
   * and the frontend uses the HTTP conversation ID to filter events.
   */
  private _currentConversationId: string | null = null;

  /**
   * Runtime turn/tool/token statistics for the current session, folded from
   * Pi SDK lifecycle events (turn_start/end, tool_execution_start/end,
   * message_end usage). Mirrors the sessionStats projection of
   * deepseek-harness-desktop, but computed live on the event stream instead
   * of replayed from a durable log.
   */
  private stats: {
    turns: number;
    steps: number;
    llmMs: number;
    toolMs: number;
    outputTokens: number;
    cacheRead: number;
    cacheWrite: number;
    lastTurnIndex: number | null;
    turnStartTs: number | null;
    toolStartTs: Map<string, number>;
  } = {
    turns: 0,
    steps: 0,
    llmMs: 0,
    toolMs: 0,
    outputTokens: 0,
    cacheRead: 0,
    cacheWrite: 0,
    lastTurnIndex: null,
    turnStartTs: null,
    toolStartTs: new Map(),
  };

  /** Reset the runtime statistics accumulator (called on initialize). */
  resetStats(): void {
    this.stats = {
      turns: 0,
      steps: 0,
      llmMs: 0,
      toolMs: 0,
      outputTokens: 0,
      cacheRead: 0,
      cacheWrite: 0,
      lastTurnIndex: null,
      turnStartTs: null,
      toolStartTs: new Map(),
    };
  }

  /** Snapshot of the current runtime statistics (for the finish payload). */
  getStatsSnapshot(): {
    turns: number;
    steps: number;
    llmMs: number;
    toolMs: number;
    outputTokens: number;
    cacheRead: number;
    cacheWrite: number;
  } {
    return {
      turns: this.stats.turns,
      steps: this.stats.steps,
      llmMs: this.stats.llmMs,
      toolMs: this.stats.toolMs,
      outputTokens: this.stats.outputTokens,
      cacheRead: this.stats.cacheRead,
      cacheWrite: this.stats.cacheWrite,
    };
  }

  /** Fold one Pi SDK lifecycle event into the runtime statistics. */
  private foldStatsEvent(event: Record<string, unknown>): void {
    const evtType = event.type as string;
    const now = Date.now();
    if (evtType === 'turn_start') {
      const turnIndex = event.turnIndex as number | undefined;
      this.stats.steps += 1;
      this.stats.turnStartTs = now;
      if (turnIndex !== undefined && this.stats.lastTurnIndex !== turnIndex) {
        this.stats.turns += 1;
        this.stats.lastTurnIndex = turnIndex;
      }
    } else if (evtType === 'turn_end') {
      if (this.stats.turnStartTs !== null) {
        this.stats.llmMs += Math.max(0, now - this.stats.turnStartTs);
        this.stats.turnStartTs = null;
      }
    } else if (evtType === 'tool_execution_start') {
      const toolCallId = event.toolCallId as string | undefined;
      if (toolCallId !== undefined) {
        this.stats.toolStartTs.set(toolCallId, now);
      }
    } else if (evtType === 'tool_execution_end') {
      const toolCallId = event.toolCallId as string | undefined;
      if (toolCallId !== undefined) {
        const started = this.stats.toolStartTs.get(toolCallId);
        if (started !== undefined) {
          this.stats.toolMs += Math.max(0, now - started);
          this.stats.toolStartTs.delete(toolCallId);
        }
      }
    } else if (evtType === 'message_end') {
      const msg = event.message as Record<string, unknown> | undefined;
      const usage = msg?.usage as Record<string, unknown> | undefined;
      if (usage && typeof usage === 'object') {
        const output = usage.output as number | undefined;
        if (typeof output === 'number' && Number.isFinite(output) && output >= 0) {
          this.stats.outputTokens += output;
        }
        // Prompt-side cache buckets (billed as input, but cheap) — folded so
        // the stats line can show a cache-hit share like the dsh reference.
        const cacheRead = usage.cacheRead as number | undefined;
        if (typeof cacheRead === 'number' && Number.isFinite(cacheRead) && cacheRead >= 0) {
          this.stats.cacheRead += cacheRead;
        }
        const cacheWrite = usage.cacheWrite as number | undefined;
        if (typeof cacheWrite === 'number' && Number.isFinite(cacheWrite) && cacheWrite >= 0) {
          this.stats.cacheWrite += cacheWrite;
        }
      }
    }
  }

  /** Set the conversation ID for the next prompt. */
  setConversationId(id: string | null): void {
    this._currentConversationId = id;
  }

  /** Get the current conversation ID. */
  getConversationId(): string | null {
    return this._currentConversationId;
  }

  private setupEventForwarding(): void {
    if (!this.session) return;

    // Drain listeners queued before session was ready (P2-1)
    if (this.pendingListeners.length > 0) {
      const session = this.session;
      for (const listener of this.pendingListeners.splice(0)) {
        session.subscribe(listener);
      }
    }

    this.subscriberCleanup = this.session.subscribe((event: AgentSessionEvent) => {
      // bridge.emit may throw in non-Electron environments (e.g. vitest).
      // Wrap in try-catch so wsBroadcast still fires.
      try { bridge.emit('e1:event', event); } catch { /* bridge not available */ }

      if (Employee1AgentService.wsBroadcast) {
        const convId = this._currentConversationId ?? this.session?.sessionId;
        const msgId = this._broadcastMsgId ?? `${convId}_msg`;

        // Pi SDK v0.78 emits events with runtime types beyond AgentSessionEvent's
        // static type (message_update with assistantMessageEvent, etc.).
        // We cast once at the entry point since the Pi SDK type union doesn't cover
        // all runtime shapes, then use string-based narrowing for safety.
        const evt = event as Record<string, unknown>;
        const evtType = evt.type as string;

        // Fold lifecycle events into runtime statistics (turns/steps/times/tokens).
        this.foldStatsEvent(evt);

        // Runaway-loop guard: count tool executions per prompt and abort once
        // the cap is exceeded. The abort kills the current bash process tree
        // (bash tool listens on the signal) and the agent loop settles with a
        // final aborted message, so prompt() resolves and the route persists
        // whatever partial assistant text was produced.
        if (evtType === 'tool_execution_start') {
          this._toolStepCount++;
          if (this._toolStepCount > Employee1AgentService.MAX_TOOL_STEPS_PER_PROMPT) {
            console.warn(`[Employee1AgentService] Tool step cap reached (${this._toolStepCount} > ${Employee1AgentService.MAX_TOOL_STEPS_PER_PROMPT}) — aborting runaway loop`);
            void this.session?.abort();
          }
        }

        // Stream tool activity as tool_group cards so the user sees the agent
        // working (read/bash/edit/write steps) instead of a silent
        // "processing" state. The renderer merges these into the View Steps
        // summary via normalizeToolGroup ({name, call_id, description, status}).
        const summarizeToolArgs = (args: unknown): string => {
          if (!args) return '';
          if (typeof args === 'string') return args.slice(0, 80);
          if (typeof args === 'object') {
            const a = args as Record<string, unknown>;
            for (const key of ['command', 'file_path', 'path', 'pattern', 'file_name', 'query', 'url']) {
              const v = a[key];
              if (typeof v === 'string' && v) return v.slice(0, 80);
            }
          }
          try { return JSON.stringify(args).slice(0, 80); } catch { return ''; }
        };
        if (evtType === 'tool_execution_start') {
          const te = evt as { toolCallId?: string; toolName?: string; args?: unknown };
          Employee1AgentService.wsBroadcast('message.stream', {
            type: 'tool_group',
            conversation_id: convId,
            msg_id: msgId,
            data: [{
              status: 'Executing',
              call_id: te.toolCallId ?? '',
              name: te.toolName ?? 'tool',
              description: summarizeToolArgs(te.args),
            }],
          });
          return;
        }
        if (evtType === 'tool_execution_end') {
          const te = evt as { toolCallId?: string; toolName?: string; isError?: boolean; result?: unknown };
          Employee1AgentService.wsBroadcast('message.stream', {
            type: 'tool_group',
            conversation_id: convId,
            msg_id: msgId,
            data: [{
              status: te.isError ? 'Error' : 'Success',
              call_id: te.toolCallId ?? '',
              name: te.toolName ?? 'tool',
              description: summarizeToolArgs(te.result),
            }],
          });
          return;
        }
        if (evtType === 'tool_execution_update') {
          // Streaming output of a running tool — not rendered per step to
          // avoid flooding the message list.
          return;
        }

        let frontendType = evtType;
        let data: unknown = evt;

        if (evtType === 'message_update') {
          const update = evt.assistantMessageEvent as Record<string, unknown> | undefined;
          if (update?.type === 'text_delta') {
            frontendType = 'text';
            data = (update.delta as string) || '';
          } else if (update?.type === 'text_start') {
            frontendType = 'text';
            const partial = update.partial as Record<string, unknown> | undefined;
            const content = partial?.content as Array<Record<string, unknown>> | undefined;
            const texts = (content || [])
              .filter((b) => b?.type === 'text')
              .map((b) => String(b.text ?? ''))
              .join('');
            data = texts;
          } else {
            // Skip thinking, signature, citation — no user-visible content
            return;
          }
        } else if (evtType === 'message_end' || evtType === 'turn_end' || evtType === 'agent_end') {
          frontendType = 'finish';
          // Extract final assistant text from message.content array
          const msg = evt.message as Record<string, unknown> | undefined;
          let finalText = '';
          if (msg?.content) {
            const content = Array.isArray(msg.content) ? msg.content as Array<Record<string, unknown>> : [];
            const texts = content.filter((c) => c?.type === 'text');
            finalText = texts.map((t) => t.text as string).join('');
          }
          // 携带真实 token usage（对齐 aionrs 的 finish 行为，供 renderer 存 last_token_usage）
          // Pi 运行时 usage 形状为 camelCase: { input, output, cacheRead, cacheWrite, totalTokens, cost }
          // 归一化为 renderer 期望的 snake_case（input_tokens/output_tokens/total_tokens）+ cost
          const usage = msg?.usage as Record<string, unknown> | undefined;
          const payload: Record<string, unknown> = {};
          if (usage && typeof usage === 'object') {
            const u = usage as { input?: number; output?: number; totalTokens?: number; cost?: unknown };
            const inputTokens = u.input ?? 0;
            const outputTokens = u.output ?? 0;
            payload.input_tokens = inputTokens;
            payload.output_tokens = outputTokens;
            payload.total_tokens = u.totalTokens ?? inputTokens + outputTokens;
            if (u.cost !== undefined) payload.cost = u.cost;
          }
          // Attach the runtime session statistics (turns/steps/llm+tool wall
          // time/output tokens/cache buckets) so the renderer can render a
          // dsh-style stats line without replaying the event log.
          payload.runtime_stats = this.getStatsSnapshot();
          // Keep the pure-text shape when no usage/stats enrich the message;
          // otherwise deliver the object (both shapes are handled downstream).
          data = Object.keys(payload).length > 0 ? (finalText ? { ...payload, text: finalText } : payload) : finalText;
        } else if (evtType === 'error') {
          frontendType = 'error';
          data = { error: (evt.error as string) || String(evt) || 'Unknown error' };
        } else if (evtType === 'message_start' || evtType === 'agent_start' || evtType === 'turn_start') {
          // Infrastructure — skip to avoid cluttering the message list
          return;
        } else {
          // Pass-through for legacy or mock event types ('text', 'finish')
          data = evt;
        }

        Employee1AgentService.wsBroadcast('message.stream', {
          type: frontendType,
          conversation_id: convId,
          msg_id: msgId,
          data,
        });
      }
    });
  }

  private teardownEventForwarding(): void {
    if (this.subscriberCleanup) {
      this.subscriberCleanup();
      this.subscriberCleanup = null;
    }
  }
}
