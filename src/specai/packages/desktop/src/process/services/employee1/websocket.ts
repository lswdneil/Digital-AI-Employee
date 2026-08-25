/**
 * WebSocket server for Employee1.
 *
 * Extracted from server.ts. Handles JWT authentication (waived in Electron
 * desktop mode), bridges Pi SDK events to subscribed clients as
 * `message.stream`, and processes `prompt` / `team` / `subscribe` messages.
 */
import { WebSocketServer, WebSocket } from 'ws';
import type http from 'http';
import { Employee1AgentService } from './agent-service';
import type { UserStore } from './auth';
import { WS_CLOSE_AUTH_FAILED, e1Global, errMsg } from './server-utils';

/** Per-connection state for prompt response correlation. */
export interface WsClientState {
  activePromptIds: string[];
  subscribedConversations: Set<string>;
}

export interface WsServerDeps {
  server: http.Server;
  agentService: Employee1AgentService;
  userStore: UserStore;
  wssClients: Set<WebSocket>;
  wsStates: Map<WebSocket, WsClientState>;
}

/** Create and wire the WebSocket server. Returns the server for cleanup. */
export function setupWebSocketServer(deps: WsServerDeps): WebSocketServer {
  const { server, agentService, userStore, wssClients, wsStates } = deps;

  // WebSocket server -- validates JWT token from query param or auth message
  const wss = new WebSocketServer({ server, path: '/ws' });

  // Bridge Pi SDK events to WebSocket clients as message.stream
  // so the frontend conversation page can receive LLM responses.
  // Routes by conversation_id: only clients subscribed to that conversation
  // receive the event. If no conversation_id is set, broadcasts to all.
  // List-change notifications (conversation.listChanged / team.list-changed)
  // are deliberately NOT routed — every client's history list must stay in
  // sync (e.g. a conversation deleted from another window/endpoint), so they
  // go to all connected clients.
  Employee1AgentService.wsBroadcast = (type: string, payload: unknown) => {
    const msg = JSON.stringify({ name: type, data: payload });
    const convId = (payload as Record<string, unknown>)?.conversation_id as string | undefined;
    const isListEvent = type === 'conversation.listChanged' || type === 'team.list-changed';
    for (const client of wssClients) {
      if (client.readyState === WebSocket.OPEN) {
        if (convId && !isListEvent) {
          const state = wsStates.get(client);
          if (state && state.subscribedConversations.size > 0 && !state.subscribedConversations.has(convId)) continue;
        }
        try { client.send(msg); } catch { /* ignore */ }
      }
    }
  };
  // Authentication is mandatory in ALL modes (desktop + WebUI): the desktop
  // renderer logs in via JWT and attaches the token as a query parameter,
  // matching the WebUI flow. Unauthenticated connections are closed outright.

  wss.on('connection', (ws, req) => {
    // Extract JWT token from URL query parameter (sent by browser.ts)
    const parsedUrl = req.url ? new URL(req.url, 'http://localhost') : null;
    const queryToken = parsedUrl?.searchParams.get('token') || '';
    let wsAuthenticated = false;

    if (queryToken) {
      wsAuthenticated = userStore.authenticateAccessToken(queryToken) !== null;
    }

    // Attach auth info to the WebSocket instance
    const wsExt = ws as WebSocket & { authenticated?: boolean; authChecked?: boolean };
    (wsExt).authenticated = wsAuthenticated;
    (wsExt).authChecked = !!queryToken;

    // Security: reject connections without a valid JWT in every runtime.
    // Previously an empty token was accepted and the prompt handler never
    // checked authentication, letting any local page drive the agent.
    if (!wsAuthenticated) {
      console.log('[Employee1Server] WebSocket rejected: missing or invalid token');
      try {
        ws.send(JSON.stringify({ name: 'auth-expired', data: { reason: queryToken ? 'Invalid or expired token' : 'Missing token' } }));
      } catch { /* WS closed — ignore send failure */ }
      ws.close(WS_CLOSE_AUTH_FAILED, queryToken ? 'Invalid token' : 'Missing token');
      return;
    }

    console.log('[Employee1Server] WebSocket client connected' + (wsAuthenticated ? ' (authenticated)' : ' (unauthenticated)'));
    wssClients.add(ws);
    // Per-connection state for prompt response correlation
    wsStates.set(ws, { activePromptIds: [], subscribedConversations: new Set() });
    ws.on('close', () => {
      wssClients.delete(ws);
      wsStates.delete(ws);
      console.log('[Employee1Server] WebSocket client disconnected');
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        // Handle auth message -- client sends JWT after connecting
        if (msg.type === 'auth' && msg.token) {
          const user = userStore.authenticateAccessToken(msg.token);
          (wsExt).authenticated = user !== null;
          (wsExt).authChecked = true;
          if (user) {
            ws.send(JSON.stringify({ type: 'auth_ok', payload: { user: { id: user.id, username: user.username } } }));
          } else {
            ws.send(JSON.stringify({ name: 'auth-expired', data: { reason: 'Invalid token' } }));
            ws.close(WS_CLOSE_AUTH_FAILED, 'Invalid token');
          }
          return;
        }

        // Security: enforce authentication at message level too. A connection
        // that was valid at open time may have its token revoked mid-session,
        // and a client may skip the open-time handshake entirely.
        const wsAuthorized = (wsExt).authenticated === true;
        if (msg.type === 'prompt' || msg.type === 'team' || msg.type === 'steer') {
          if (!wsAuthorized) {
            console.warn('[Employee1Server] WebSocket rejected unauthenticated message type:', msg.type);
            ws.send(JSON.stringify({ type: 'error', id: msg.id || '0', payload: { error: 'Unauthorized' } }));
            return;
          }
        }

        // Steer: inject a message into the current running turn at the next
        // step boundary (no abort). Idle agents fall back to a normal prompt.
        if (msg.type === 'steer' && msg.payload?.message) {
          const promptId = msg.id || '0';
          (async () => {
            try {
              await agentService.steerMessage(String(msg.payload.message));
              ws.send(JSON.stringify({ type: 'ack', id: promptId, payload: { status: 'steering' } }));
            } catch (err) {
              console.error('[Employee1Server] Steer failed:', err);
              try { ws.send(JSON.stringify({ type: 'error', id: promptId, payload: { error: (err as Error).message || 'Unknown error' } })); } catch { /* WS closed */ }
            }
          })()
          return;
        }

        if (msg.type === 'prompt' && msg.payload?.message) {
          // Track prompt ID for response correlation
          const promptId = msg.id || '0';
          const conversationId = msg.payload.conversation_id || msg.payload.conversationId || promptId;
          if (wsStates.has(ws)) {
            const state = wsStates.get(ws)!;
            state.subscribedConversations.add(conversationId);
          }
          // Auto-init session if needed, then process prompt
          (async () => {
            try {
              const state = agentService.getState();
              if (!state.model) {
                // Guard: prevent concurrent initialization
                if (e1Global().__e1Initializing) {
                  // Wait for the ongoing initialization to complete
                  // Wrap in try-catch to handle rejection (don't hang forever)
                  try { await e1Global().__e1InitPromise; }
                  catch { /* Previous init failed — fall through to retry */ }
                }
                // Re-check: if not initialized yet (or previous init failed),
                // start a new initialization
                const stateAfterWait = agentService.getState();
                if (!stateAfterWait.model) {
                  e1Global().__e1Initializing = true;
                  try {
                    const initPromise = (async () => {
                      const { ProviderPool } = await import('./provider-pool');
                      const pool = await ProviderPool.getInstance();
                      const model = pool.getCurrentModel();
                      await agentService.initialize({ model });
                    })();
                    e1Global().__e1InitPromise = initPromise;
                    await initPromise;
                  } finally {
                    e1Global().__e1Initializing = false;
                    e1Global().__e1InitPromise = undefined;
                  }
                }
              }
              // Send ack BEFORE processing
              try { ws.send(JSON.stringify({ type: 'ack', id: promptId, payload: { status: 'processing' } })); } catch { /* WS closed */ }
              // Process prompt
              await agentService.prompt(msg.payload.message);
            } catch (err) {
              console.error('[Employee1Server] Prompt failed:', err);
              try { ws.send(JSON.stringify({ type: 'error', id: promptId, payload: { error: (err as Error).message || 'Unknown error' } })); } catch { /* WS closed */ }
            }
          })()
        } else if (msg.type === 'team' && msg.payload?.task) {
          // Team task via WS
          (async () => {
            try {
              const result = await agentService.executeTeamTask(msg.payload.task);
              try { ws.send(JSON.stringify({ type: 'team_result', id: msg.id || '0', payload: { result } })); } catch { /* WS closed */ }
            } catch (err: unknown) {
              try { ws.send(JSON.stringify({ type: 'error', id: msg.id || '0', payload: { error: errMsg(err) } })); } catch { /* WS closed */ }
            }
          })()
        } else if (msg.type === 'subscribe' && msg.payload?.conversation_id) {
          if (wsStates.has(ws)) {
            wsStates.get(ws)!.subscribedConversations.add(msg.payload.conversation_id);
          }
        } else if (msg.type === 'unsubscribe' && msg.payload?.conversation_id) {
          if (wsStates.has(ws)) {
            wsStates.get(ws)!.subscribedConversations.delete(msg.payload.conversation_id);
          }
        } else if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', id: msg.id || '0', payload: {} }))
        }
      } catch (err) {
        console.warn('[Employee1Server] WS message parse error:', err instanceof SyntaxError ? 'Invalid JSON' : err);
      }
    })
  });

  return wss;
}
