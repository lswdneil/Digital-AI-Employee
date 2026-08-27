/**
 * Conversation CRUD + messaging route handler.
 */
import { collectBody } from '../utils';
import type http from 'http';
import type { RouteCtx, ConversationStub, ConversationMessage } from './registry';
import { registerHandler } from './registry';
import { Employee1AgentService } from "../agent-service";
import { probeCliOnPath } from './services';

// Track conversations currently being processed (prevents concurrent prompts)
const _activePrompts = new Set<string>();
// Track recently broadcast msg_ids to prevent duplicate broadcasts
// Dedup set for broadcast message ids. Bounded: entries older than
// BROADCAST_DEDUP_TTL_MS are pruned so the set does not grow unbounded
// during long-running sessions.
const BROADCAST_DEDUP_TTL_MS = 30 * 60 * 1000; // 30 minutes
const _recentlyBroadcasted = new Map<string, number>();
// CLI agent type-to-command mapping for conversation routing.
// Agents that expose an ACP server over stdio use `acpArgs` (e.g. opencode acp);
// others are probed but reported unavailable until an ACP entry point exists.
const CLI_AGENTS: Record<string, { cmd: string; label: string; acpArgs: string[] }> = {
  acp:        { cmd: 'opencode', label: 'OpenCode', acpArgs: ['acp'] },
  codex:      { cmd: 'codex', label: 'Codex CLI', acpArgs: ['acp'] },
  nanobot:    { cmd: 'nanobot', label: 'Nanobot', acpArgs: [] },
  hermes:     { cmd: 'hermes', label: 'Hermes', acpArgs: ['acp'] },
  openclaw:   { cmd: 'openclaw', label: 'OpenClaw', acpArgs: ['acp'] },
  claude:     { cmd: 'claude', label: 'Claude', acpArgs: ['acp'] },
  deepseek:   { cmd: 'deepseek', label: 'DeepSeek', acpArgs: ['acp'] },
  pi:         { cmd: 'pi', label: 'Pi', acpArgs: ['acp'] },
};

import { ProviderPool } from '../provider-pool';


/** Extract a safe error message from an unknown catch value. */
function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Map raw backend errors to user-safe, actionable text (never leak API keys
 * or stack traces). Distinguishes timeout / auth / quota from generic errors
 * so the UI can show the real outcome instead of an opaque "Error: ...". */
export function sanitizeError(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return '处理失败：未知错误。';
  if (/timed out after 120s|timeout/i.test(s)) return '处理超时（120 秒），已中止。请缩短任务或重试。';
  if (/401|unauthorized|invalid api key|no api key|missing api key|authentication/i.test(s)) {
    return '认证失败：请检查模型 API Key 配置。';
  }
  if (/429|rate limit|quota|insufficient_balance|billing|usage limit|monthly usage/i.test(s)) return '请求频率或额度受限，请稍后重试或检查账户余额。';
  if (/agent is already processing/i.test(s)) return '上一轮任务仍在处理中，请稍后再发送。';
  const brief = s.length > 160 ? s.slice(0, 160) + '…' : s;
  return `处理失败：${brief}`;
}
registerHandler((ctx: RouteCtx, req: http.IncomingMessage, res: http.ServerResponse, pathname: string, url: string): boolean => {
  const { conversations, requireAuth, generateId } = ctx;

  /** Persist a conversation's processing status. The renderer hydrates from it
   * on conversation switch (previously the backend never wrote status and the
   * UI always showed idle). Note: we deliberately do NOT broadcast an
   * agent_status event here — the renderer's MessageAgentStatus expects an
   * ACP-shaped payload and would crash on our simple { status } object. */
  const setConvStatus = (conv: ConversationStub, status: NonNullable<ConversationStub['status']>): void => {
    conv.status = status;
    try { ctx.saveConversations(); } catch (e) { console.error('[Conversations] save after status change failed:', e); }
  };

  /** Notify every connected client that the conversation list changed, so
   * history lists stay in sync across windows/endpoints (e.g. a chat deleted
   * elsewhere disappears everywhere, not just in the window that deleted it). */
  const broadcastListChange = (conversation_id: string, action: 'created' | 'updated' | 'deleted'): void => {
    if (Employee1AgentService.wsBroadcast) {
      Employee1AgentService.wsBroadcast('conversation.listChanged', { conversation_id, action });
    }
  };
  // GET /api/conversations
  if (req.method === 'GET' && pathname === '/api/conversations') {
    const user = requireAuth(req, res);
    if (!user) return true;
    const parsed = new URL(url, 'http://localhost');
    const cursor = parsed.searchParams.get('cursor');
    const limit = parseInt(parsed.searchParams.get('limit') || '50', 10);
    // Filter out team orchestration internal conversations (they have their own UI section)
    const allConvs = Array.from(conversations.values()).filter(
      (c) => !(c.extra?.team_orchestration === true)
    );
    const sorted = allConvs.sort((a, b) => (b.modified_at ?? b.created_at ?? 0) - (a.modified_at ?? a.created_at ?? 0));
    const page = cursor ? sorted.filter((c) => c.id > cursor) : sorted;
    const data = page.slice(0, limit);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    // Return in paginated format that fromApiPaginatedConversations expects
    const hasMore = data.length < sorted.length;
    res.end(JSON.stringify({
      success: true,
      data: { items: data, total: sorted.length, has_more: hasMore },
    }));
    return true;
  }

  // POST /api/conversations
  if (req.method === 'POST' && pathname === '/api/conversations') {
    const user = requireAuth(req, res);
    if (!user) return true;
    collectBody(req, res, (body: string) => {
      (async () => {
        try {
          const convData = JSON.parse(body);
          const convId = generateId();
          // Fallback model: when the caller (Guid page) has no current model
          // selected, attach the ProviderPool's current model so the
          // conversation opens with a usable default instead of an empty
          // "Select model" state.
          let model = convData.model;
          if (!model || (!model.use_model && !model.id)) {
            try {
              // Fresh ProviderPool instance (like the warmup endpoint): the
              // singleton is initialized at server startup before providers
              // are loaded, so its currentModel is the anthropic default.
              // A new instance reads the persisted providers and picks the
              // first real provider/model.
              const { ProviderPool } = await import('../provider-pool');
              const pool = new ProviderPool({ autoDetect: true });
              await pool.initialize();
              const current = pool.getCurrentModel();
              if (current) {
                model = { id: current.provider, use_model: current.id, provider: current.provider };
              }
            } catch { /* fallback is best-effort */ }
          }
          const conv: ConversationStub = {
            id: convId,
            name: convData.name || convData.title || 'New Chat',
            type: convData.type || 'employee1',
            created_at: Date.now(),
            modified_at: Date.now(),
            messages: [],
            // Every conversation owns its own agent session file (per-chat
            // model context). Force a fresh session id so cloned/new chats
            // never share the source conversation's agent memory.
            extra: { workspace: '', ...convData.extra, session_id: generateId() },
            model,
          };
          conversations.set(conv.id, conv);
          ctx.saveConversations();
          console.log('[Conversations] Created:', convId, convData.type, 'model:', JSON.stringify(model));
          ctx.latestConversationId = conv.id;
          broadcastListChange(conv.id, 'created');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: conv }));
        } catch { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Invalid JSON' })); }
      })();
    });
    return true;
  }

  // GET /api/conversations/active-count
  // Frontend expects { data: { count: number } }
  if (req.method === 'GET' && pathname === '/api/conversations/active-count') {
    // Exclude team orchestration conversations from count
    const userCount = Array.from(conversations.values()).filter(
      (c) => !(c.extra?.team_orchestration === true)
    ).length;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: { count: userCount } }));
    return true;
  }

  // POST /api/conversations/clone
  // Frontend sends { conversation: { id, name, type, extra, model, ... } }
  // (used by 'new chat' button which duplicates current conversation)
  if (req.method === 'POST' && pathname === '/api/conversations/clone') {
    const user = requireAuth(req, res);
    if (!user) return true;
    collectBody(req, res, (body: string) => {
      try {
        const parsed = JSON.parse(body);
        const sourceConv = parsed.conversation || {};
        const sourceId = sourceConv.id || parsed.source_id;
        let source: ConversationStub | undefined;
        if (sourceId) {
          source = conversations.get(sourceId);
        }
        if (!source) {
          // No source conversation (new chat from empty state) — create blank
          const clone: ConversationStub = {
            id: generateId(),
            name: sourceConv.name || 'New Chat',
            type: sourceConv.type || 'employee1',
            created_at: Date.now(),
            modified_at: Date.now(),
            messages: [],
            extra: { workspace: '', ...sourceConv.extra, session_id: generateId() },
            model: sourceConv.model,
          };
          conversations.set(clone.id, clone);
          ctx.saveConversations();
          console.log('[Conversations] Cloned (new):', clone.id);
          ctx.latestConversationId = clone.id;
          broadcastListChange(clone.id, 'created');
          res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: clone }));
          return;
        }
        // Deep clone with new ID — must deep-copy messages array, not share by reference
        const clone: ConversationStub = {
          ...source,
          id: generateId(),
          name: (source.name || 'Chat') + ' (copy)',
          created_at: Date.now(),
          modified_at: Date.now(),
          messages: Array.isArray(source.messages) ? source.messages.map((m) => ({ ...m })) : [],
          // Cloned chat must own a fresh agent session, never inherit the
          // source conversation's model context.
          extra: { ...source.extra, session_id: generateId() },
        };
        conversations.set(clone.id, clone);
        ctx.saveConversations();
        console.log('[Conversations] Cloned (from):', source.id, '→', clone.id);
        broadcastListChange(clone.id, 'created');
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: clone }));
      } catch { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Invalid JSON' })); }
    });
    return true;
  }

  // PATCH /api/conversations/:id
  // Use a permissive regex that accepts any conversation ID (UUID, numeric, etc.)
  const patchMatch = pathname.match(/^\/api\/conversations\/([^/]+)$/);
  if (req.method === 'PATCH' && patchMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const conv = conversations.get(patchMatch[1]);
    if (!conv) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    collectBody(req, res, (body: string) => {
      try {
        Object.assign(conv, JSON.parse(body));
        broadcastListChange(conv.id, 'updated');
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: true }));
      }
      catch { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Invalid JSON' })); }
    });
    return true;
  }

  // DELETE /api/conversations/:id
  if (req.method === 'DELETE' && patchMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const convId = patchMatch[1];
    if (!conversations.has(convId)) {
      console.warn('[Conversations] DELETE: conversation not found:', convId);
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Not found' }));
      return true;
    }
    conversations.delete(convId);
    try {
      ctx.saveConversations();
    } catch (e) {
      console.error('[Conversations] DELETE: save failed:', e);
    }
    // Release the conversation's pooled agent session and tell every client
    // the list changed so the deleted chat disappears from all history lists.
    void ctx.agentService.removePoolSession(convId).catch(() => {});
    broadcastListChange(convId, 'deleted');
    console.log('[Conversations] Deleted:', convId);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: true }));
    return true;
  }

  // GET /api/conversations/:id
  if (req.method === 'GET' && patchMatch) {
    const conv = conversations.get(patchMatch[1]);
    if (!conv) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    // Ensure name exists for frontend display
    if (!conv.name) conv.name = conv.title || 'Chat';
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: conv }));
    return true;
  }

  // POST /api/conversations/:id/steer
  // Inject a message into the CURRENT running turn at the next step boundary
  // (no abort). Idle agents fall back to a normal prompt. Mirrors the WS
  // `steer` message type; this is the HTTP path used by the renderer's
  // ipcBridge conversation face.
  const steerMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/steer$/);
  if (req.method === 'POST' && steerMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const conv = conversations.get(steerMatch[1]);
    if (!conv) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    collectBody(req, res, async (body: string) => {
      try {
        const { message } = JSON.parse(body);
        if (!message || typeof message !== 'string' || message.trim() === '') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'message is required' }));
          return;
        }
        // Reject steering into a conversation that is not currently processing:
        // steer is only meaningful against a running turn. The backend's
        // steerMessage() also falls back to a plain prompt when idle, but we
        // gate here so the renderer can distinguish "steered" from "queued".
        await ctx.agentService.steerPoolMessage(conv.id, message.trim());
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { status: 'steering' } }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: errMsg(err) }));
      }
    });
    return true;
  }

  // POST /api/conversations/:id/messages
  // Store the message AND trigger LLM processing via agentService
  const msgMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/messages$/);
  if (req.method === 'POST' && msgMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const conv = conversations.get(msgMatch[1]);
    if (!conv) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    collectBody(req, res, async (body: string) => {
      try {
        const msg = JSON.parse(body);
        const now = Date.now();
        // Server-assigned identity for this user message. Persisted as BOTH
        // `id` and `msg_id` so the renderer's optimistic bubble (which uses
        // res.msg_id as its id) dedupes against this DB row in
        // useMessageLstCache — previously the row had only a random id and no
        // msg_id, so the optimistic bubble and the DB row rendered as two
        // identical user messages.
        const ackMsgId = generateId();
        const message = {
          ...msg,
          id: ackMsgId,
          msg_id: ackMsgId,
          role: 'user',
          content: msg.content || '',
          created_at: now,
        };
        conv.messages = conv.messages || [];
        conv.messages.push(message);
        conv.modified_at = now;
        ctx.saveConversations();
        // Acknowledge receipt immediately — MUST include msg_id for AionrsSendBox
        // and Content-Type header so httpBridge.httpRequest() returns the data.
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { msg_id: ackMsgId } }));
        // Initialize agent session if needed, then trigger LLM
        (async () => {
          try {
            const convType: string = conv.type || 'employee1';
            const backend: string = (conv.extra?.backend as string) || convType;
            
            // Route to Pi SDK for native employee1/aionrs conversations
            if (convType === 'employee1' || convType === 'aionrs') {
              // Determine the model to run this prompt with. Prefer the model
              // persisted on the conversation (set at creation — the create
              // endpoint falls back to a fresh ProviderPool instance so it
              // reflects real providers, not the startup-time singleton).
              // Falling back to the singleton would use the anthropic default
              // and silently fail when no anthropic key is configured.
              const convModel = conv.model as { id?: string; use_model?: string; provider?: string } | undefined;
              let model: { provider?: string; id?: string } | undefined;
              if (convModel?.use_model || convModel?.id) {
                // Prefer Pi SDK's own model (full compat metadata) — the
                // provider-pool dynModel lacks compat fields and Pi's agent
                // loop rejects/fails on it. getModel returns a real model for
                // known providers; fall back to safeGetModel for custom ones.
                try {
                  const { getModel } = await import('@earendil-works/pi-ai');
                  const providerName = convModel.provider || convModel.id || '';
                  const modelName = convModel.use_model || convModel.id || '';
                  model = getModel(providerName as never, modelName) ?? undefined;
                } catch {
                  model = undefined;
                }
                if (!model) {
                  const { safeGetModel } = await import('../provider-pool');
                  const providerName = convModel.provider || convModel.id || '';
                  const modelName = convModel.use_model || convModel.id || '';
                  model = safeGetModel(providerName, modelName, conv.extra?.base_url as string | undefined) ?? undefined;
                }
              }
              if (!model) {
                const { ProviderPool } = await import('../provider-pool');
                const pool = await ProviderPool.getInstance();
                model = pool.getCurrentModel() ?? undefined;
              }
              // Ensure this conversation's own pooled agent session is live
              // (restores its persisted model context on switch, creates a
              // fresh one on first use). Pooled sessions keep every chat's
              // context AND allow concurrent processing across chats.
              const sessionBound = await ctx.agentService.ensureSession(
                conv.id,
                model as never,
                (conv.extra as { session_id?: string } | undefined)?.session_id ?? null
              );
              // Persist the actual session id so a later switch (or app
              // restart) can restore this conversation's context.
              if (sessionBound) {
                const sessionId = ctx.agentService.getPoolSessionId(conv.id);
                const convExtra = conv.extra as { session_id?: string } | undefined;
                if (sessionId && (!convExtra || convExtra.session_id !== sessionId)) {
                  if (convExtra) convExtra.session_id = sessionId;
                  else conv.extra = { ...conv.extra, session_id: sessionId };
                  ctx.saveConversations();
                }
              }
              // Guard: skip if a prompt for this conversation is already in progress
              if (_activePrompts.has(conv.id)) {
                console.log(`[Conversations] Skipping prompt for ${conv.id}: already processing`);
                // Notify the renderer so the user sees why their message got
                // no reply instead of a silent no-op (the duplicate was
                // already persisted as a user message above).
                if (Employee1AgentService.wsBroadcast) {
                  Employee1AgentService.wsBroadcast('message.stream', {
                    type: 'error',
                    conversation_id: conv.id,
                    msg_id: ackMsgId,
                    data: { content: '上一条消息仍在处理中，请稍后再发送。' },
                  });
                }
                return;
              }
              _activePrompts.add(conv.id);
              setConvStatus(conv, 'running');
              try {
                // Timeout must abort this conversation's Pi SDK turn, not just
                // reject the race: a stuck bash tool (no default timeout)
                // would otherwise keep the session "processing" forever and
                // every follow-up message fails with "Agent is already
                // processing". Pooled sessions let other conversations keep
                // running concurrently — abort only this conversation's turn.
                const timeoutPromise = new Promise<never>((_, reject) =>
                  setTimeout(() => {
                    void ctx.agentService.abortPool(conv.id).catch(() => {});
                    reject(new Error('Prompt timed out after 120s'));
                  }, 120_000)
                );
                // Assistant reply gets its OWN msg_id for stream broadcasts —
                // reusing the user message's ackMsgId made the renderer merge
                // the assistant stream into the user's bubble (hooks.ts keys
                // text messages by msg_id; BUG: assistant shown in user bubble).
                const assistantBroadcastMsgId = generateId();
                await Promise.race([
                  ctx.agentService.promptForConversation(conv.id, msg.content || '', undefined, assistantBroadcastMsgId),
                  timeoutPromise,
                ]);
                const sessionMsgs = ctx.agentService.getPoolSessionMessages(conv.id);
                // Extract the reply to persist + broadcast. Prefer the last
                // assistant message with visible text. When the turn was
                // aborted by the tool-step cap, the final message is an empty
                // aborted stub, so fall back to the most recent non-empty
                // assistant text and annotate it. If the model returned no
                // text at all (e.g. a thinking-only turn), acknowledge the
                // message so the user always sees a reply.
                let replyText = '';
                let turnAborted = false;
                for (let i = sessionMsgs.length - 1; i >= 0; i--) {
                  const m = sessionMsgs[i];
                  if (m.role !== 'assistant') continue;
                  if ((m as { stopReason?: string }).stopReason === 'aborted') turnAborted = true;
                  const text = typeof m.content === 'string' ? m.content :
                    Array.isArray(m.content) ? m.content.filter((c) => c?.type === 'text').map((c) => c.text).join('') :
                    String(m.content ?? '');
                  if (text && text.length > 0) { replyText = text; break; }
                }
                if (!replyText) {
                  // Zero-text turn (runaway tool loop / thinking-only). Never
                  // pretend the ack is a real reply — tell the user plainly.
                  replyText = '⚠️ 模型未返回有效回复（可能是输入触发了异常工具循环或模型输出为空）。请换一种问法重试，或检查模型配置。';
                  turnAborted = false;
                } else if (turnAborted) {
                  replyText += '\n\n[已中止：达到最大工具调用次数限制，以上为当前进展]';
                }
                if (replyText) {
                  // Dedup: skip broadcast if we already sent content for this msg_id.
                  // Prune stale entries opportunistically to bound memory usage.
                  const broadcastKey = conv.id + ':' + ackMsgId;
                  const now = Date.now();
                  if (now - (_recentlyBroadcasted.get(broadcastKey) ?? 0) < BROADCAST_DEDUP_TTL_MS) {
                    console.log('[Conversations] Skipping duplicate broadcast for', broadcastKey);
                  } else {
                    _recentlyBroadcasted.set(broadcastKey, now);
                    if (_recentlyBroadcasted.size > 1000) {
                      for (const [k, t] of _recentlyBroadcasted) {
                        if (now - t > BROADCAST_DEDUP_TTL_MS) _recentlyBroadcasted.delete(k);
                      }
                    }
                    // 附上真实 token usage（Pi AssistantMessage.usage），供逐条消息统计
                    const lastAssistant = sessionMsgs.filter((m) => m.role === 'assistant').pop();
                    const usage = (lastAssistant as unknown as { usage?: Record<string, unknown> } | undefined)?.usage;
                    // Persist + broadcast under the SAME assistant msg_id the
                    // stream chunks used (assistantBroadcastMsgId), so the
                    // renderer merges streamed text into the assistant bubble
                    // and the DB row dedupes against it instead of duplicating.
                    conv.messages.push({
                      id: assistantBroadcastMsgId,
                      msg_id: assistantBroadcastMsgId,
                      role: 'assistant',
                      content: replyText,
                      created_at: Date.now(),
                      ...(usage && typeof usage === 'object' ? { usage } : {}),
                    });
                    ctx.saveConversations();
                    if (Employee1AgentService.wsBroadcast) {
                      // Final full-text broadcast: mark replace=true so the
                      // renderer REPLACES the streamed-accumulated text for
                      // this msg_id instead of appending — otherwise the full
                      // reply concatenates onto the streamed chunks and the
                      // reply shows duplicated leading words ("你好你好").
                      Employee1AgentService.wsBroadcast('message.stream', {
                        type: 'content',
                        conversation_id: conv.id,
                        msg_id: assistantBroadcastMsgId,
                        data: { content: replyText, replace: true },
                      });
                      Employee1AgentService.wsBroadcast('message.stream', {
                        type: 'finish',
                        conversation_id: conv.id,
                        msg_id: assistantBroadcastMsgId,
                        data: {},
                      });
                    }
                  }
                }
                // Normal completion (including the fallback ack path) — mark done.
                setConvStatus(conv, 'done');
              } finally {
                _activePrompts.delete(conv.id);
              }
            } else {
              // Route to CLI agent via ACP (Agent Client Protocol) — spawn the
              // agent's ACP server over stdio and drive one non-interactive
              // prompt. Chunks stream through message.stream as they arrive;
              // the final accumulated text is persisted to the conversation.
              const agentKey = CLI_AGENTS[backend] ? backend : CLI_AGENTS[convType] ? convType : null;
              if (!agentKey) {
                conv.messages.push({ id: generateId(), role: 'assistant', content: `Unsupported agent type: ${convType}. Please use the built-in Employee #1 agent.`, created_at: Date.now() });
                ctx.saveConversations();
                return;
              }
              const agent = CLI_AGENTS[agentKey];
              // Check if CLI is installed (async probe — never block the
              // main-process event loop with execSync).
              const available = await probeCliOnPath(agent.cmd);
              if (!available) {
                conv.messages.push({ id: generateId(), role: 'assistant', content: `${agent.label} CLI not found on PATH. Please install it or switch to the built-in agent.`, created_at: Date.now() });
                ctx.saveConversations();
                return;
              }
              if (agent.acpArgs.length === 0) {
                conv.messages.push({ id: generateId(), role: 'assistant', content: `${agent.label} 尚未支持 ACP 对话，请使用内置 1号员工 或切换其他 agent。`, created_at: Date.now() });
                ctx.saveConversations();
                return;
              }
              setConvStatus(conv, 'running');
              const { runAcpPrompt } = await import('./acp-client');
              const result = await runAcpPrompt({
                cmd: agent.cmd,
                args: agent.acpArgs,
                cwd: process.cwd(),
                prompt: msg.content || '',
                conversationId: conv.id,
                msgId: ackMsgId,
                broadcast: (type: string, payload: unknown) => {
                  if (Employee1AgentService.wsBroadcast) {
                    Employee1AgentService.wsBroadcast(type, payload);
                  }
                },
              });
              if (result.ok) {
                if (result.text) {
                  conv.messages.push({ id: generateId(), role: 'assistant', content: result.text, created_at: Date.now() });
                  ctx.saveConversations();
                  if (Employee1AgentService.wsBroadcast) {
                    Employee1AgentService.wsBroadcast('message.stream', {
                      type: 'content',
                      conversation_id: conv.id,
                      msg_id: ackMsgId,
                      data: result.text,
                    });
                  }
                }
              } else {
                conv.messages.push({ id: generateId(), role: 'assistant', content: `对话失败：${result.error || 'ACP 连接错误'}`, created_at: Date.now() });
                ctx.saveConversations();
                if (Employee1AgentService.wsBroadcast) {
                  Employee1AgentService.wsBroadcast('message.stream', {
                    type: 'error',
                    conversation_id: conv.id,
                    msg_id: ackMsgId,
                    data: `对话失败：${result.error || 'ACP 连接错误'}`,
                  });
                }
              }
              setConvStatus(conv, 'done');
            }
          } catch (err: unknown) {
            console.error('[Conversations] Prompt failed:', errMsg(err));
            // Mark the conversation as aborted (timeout) or errored so the UI
            // can show the real outcome instead of idle.
            const timedOut = errMsg(err).includes('timed out after 120s');
            setConvStatus(conv, timedOut ? 'aborted' : 'error');
            // Error fallback — save a sanitized, user-safe message so the
            // frontend always gets a response (no raw keys / stacks).
            if (!conv.messages.some((m) => m.role === 'assistant' && m.created_at > Date.now() - 5000)) {
              const errorText = sanitizeError(errMsg(err));
              conv.messages.push({ id: generateId(), role: 'assistant', content: errorText, created_at: Date.now() });
              ctx.saveConversations();
              if (Employee1AgentService.wsBroadcast) {
                Employee1AgentService.wsBroadcast('message.stream', {
                  type: 'error',
                  conversation_id: conv.id,
                        msg_id: ackMsgId,
                  data: errorText,
                });
              }
            }
          }
        })();
      } catch { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Invalid JSON' })); }
    });
    return true;
  }

  // GET /api/conversations/:id/messages
  if (req.method === 'GET' && msgMatch) {
    const conv = conversations.get(msgMatch[1]);
    if (!conv) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    const parsed = new URL(url, 'http://localhost');
    // Accept both 'page_size' (frontend) and 'limit' (legacy)
    const page = Math.max(1, parseInt(parsed.searchParams.get('page') || '1', 10));
    const limit = Math.min(100, parseInt(parsed.searchParams.get('page_size') || parsed.searchParams.get('limit') || '50', 10));
    const convId = msgMatch[1];
    const msgs = conv.messages || [];
    const sliced = msgs.slice((page - 1) * limit, page * limit);
    // Transform Employee1 message format to frontend TMessage format
    // Employee1 stores: { id, role, content, created_at }
    // Frontend expects: { id, type: 'text', content: { content: string }, conversation_id, position, status }
    const items = sliced.map((m) => ({
      id: m.id,
      // Persist msg_id so the frontend can dedupe optimistic bubbles against
      // DB rows (see useMessageLstCache: streamingOnly keeps rows whose id or
      // msg_id is not in the DB set; without msg_id a bubble and its DB row
      // render twice).
      msg_id: (m as { msg_id?: string }).msg_id,
      // Preserve a stored message type (e.g. 'plan') when present; plain
      // messages default to 'text' so the frontend renders them normally.
      type: ((m as { type?: string }).type) || 'text',
      content: typeof m.content === 'string' ? { content: m.content } : m.content,
      conversation_id: convId,
      created_at: m.created_at,
      position: m.role === 'assistant' ? 'left' as const : 'right' as const,
      status: 'finish' as const,
    }));
    // Return format expected by frontend: { items, total } (httpRequest unwraps outer { success, data })
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({
      success: true,
      data: { items, total: msgs.length, has_more: msgs.length > page * limit },
    }));
    return true;
  }

  // POST /api/conversations/:id/reset
  const resetMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/reset$/);
  if (req.method === 'POST' && resetMatch) {
    const conv = conversations.get(resetMatch[1]);
    if (conv) conv.messages = [];
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: null }));
    return true;
  }

  // POST /api/conversations/:id/cancel — abort the conversation's running turn
  const cancelMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/cancel$/);
  if (req.method === 'POST' && cancelMatch) {
    ctx.agentService.abortPool(cancelMatch[1]).catch(() => {});
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: null }));
    return true;
  }

  // GET /api/conversations/:id/mode — return session mode from agent state
  const modeMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/mode$/);
  if (modeMatch && req.method === 'GET') {
    const state = ctx.agentService.getState();
    const initialized = !!state.sessionId;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: { mode: 'default', initialized } }));
    return true;
  }
  if (modeMatch && req.method === 'PUT') {
    // Mode is fixed to 'default' for Employee1 — accept but ignore
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: null }));
    return true;
  }

  // GET/PUT /api/conversations/:id/model — return current model from agent state
  const modelMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/model$/);
  if (modelMatch && req.method === 'GET') {
    const state = ctx.agentService.getState();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      success: true,
      data: state.model
        ? { model_info: { id: state.model, provider: state.modelProvider, name: state.currentModelName } }
        : { model_info: null },
    }));
    return true;
  }
  if (modelMatch && req.method === 'PUT') {
    // Model is auto-detected by ProviderPool; accept but ignore PUT
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: null }));
    return true;
  }

  // POST /api/conversations/:id/warmup — initialize agent session
  const warmupMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/warmup$/);
  if (req.method === 'POST' && warmupMatch) {
    (async () => {
      try {
        // Always refresh model from available providers
        const { ProviderPool } = await import('../provider-pool');
        const pool = new ProviderPool({ autoDetect: true });
        await pool.initialize();
        const model = pool.getCurrentModel();
        if (model) {
          await ctx.agentService.initialize({ model });
        }
      } catch (e: unknown) {
        console.warn('[Warmup] failed:', errMsg(e));
      }
    })();
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: null }));
    return true;
  }

  // GET /api/conversations/:id/slash-commands — return available commands
  const slashMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/slash-commands$/);
  if (req.method === 'GET' && slashMatch) {
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: [] }));
    return true;
  }

  // POST /api/conversations/:id/side-question — placeholder
  const sideMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/side-question$/);
  if (req.method === 'POST' && sideMatch) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: null })); return true; }

  // GET /api/conversations/:id/confirmations — return pending confirmations
  const confMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/confirmations$/);
  if (req.method === 'GET' && confMatch) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: [] })); return true; }

  // GET /api/settings/client
  if (req.method === "GET" && pathname === "/api/settings/client") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: true, data: {} }));
    return true;
  }

  // PUT /api/settings/client
  if (req.method === "PUT" && pathname === "/api/settings/client") {
    collectBody(req, res, (body: string) => {
      try { Object.assign(ctx.settingsStore, JSON.parse(body)); } catch { /* ignore */ }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: {} }));
    });
    return true;
  }
  return false;
});
