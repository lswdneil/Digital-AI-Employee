/**
 * RouteContext — captures all closure variables from startEmployee1Server
 * for use by extracted route modules.
 */
import type http from 'http';
import type { Employee1AgentService } from '../agent-service';
import type { UserStore } from '../auth/user-store';
import type { UserPublic } from '../auth/user.repository';
import type { Employee1ServerOptions, IProvider, IAssistant, ICustomAgent, IRemoteAgent, IMcpServer } from './types';

export interface RouteCtx {
  agentService: Employee1AgentService;
  userStore: UserStore;
  options?: Employee1ServerOptions;
  providers: Map<string, IProvider>;
  assistants: Map<string, IAssistant>;
  customAgents: Map<string, ICustomAgent>;
  remoteAgents: Map<string, IRemoteAgent>;
  mcpServers: Map<string, IMcpServer>;
  cronJobs: Map<string, Record<string, unknown>>;
  conversations: Map<string, ConversationStub>;
  latestConversationId: string | null;
  settingsStore: Record<string, unknown>;
  requireAuth: (r: http.IncomingMessage, s: http.ServerResponse) => UserPublic | null;
  getUserFromRequest: (r: http.IncomingMessage) => UserPublic | null;
  generateId: () => string;
  isPathSafe: (p: string) => boolean;
  getDataPath: () => string;
  officecliSkills: Map<string, { description: string; context: string }>;
  saveConversations: () => void;
  saveMcpServers: () => void;
  saveProviders: () => void;
  saveAssistants: () => void;
  saveCustomAgents: () => void;
  saveRemoteAgents: () => void;
  saveCronJobs: () => void;
  /** Optional per-run persistence callback for cron jobs (server-owned). */
  onCronRun?: (jobId: string, outcome: { ok: boolean; result?: string; error?: string }) => void;
  injectProviderEnv: (p: string, k: string, baseUrl?: string) => void;
  reloadProviderPool: () => Promise<void>;
}

export type RouteHandler = (
  ctx: RouteCtx,
  req: http.IncomingMessage, res: http.ServerResponse,
  pathname: string, url: string
) => boolean;

/** A single message inside a conversation. */
export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  created_at: number;
  /** Renderer dedupe key: user optimistic bubble / assistant stream share this. */
  msg_id?: string;
}

/** A persisted conversation stub. */
export interface ConversationStub {
  id: string;
  title?: string;
  name?: string;
  type?: string;
  model?: string;
  extra?: Record<string, unknown>;
  /** Authoritative processing state, maintained by the conversations route.
   * The renderer hydrates from it on conversation switch. */
  status?: 'idle' | 'running' | 'done' | 'error' | 'aborted';
  created_at: number;
  modified_at?: number;
  messages: ConversationMessage[];
}

// Registry of route handlers (populated at import time)
const _handlers: RouteHandler[] = [];

export function registerHandler(h: RouteHandler): void {
  _handlers.push(h);
}

/** Try all registered handlers. Returns true if one handled the request. */
export function dispatchHandlers(
  ctx: RouteCtx,
  req: http.IncomingMessage, res: http.ServerResponse,
  pathname: string, url: string
): boolean {
  for (const h of _handlers) {
    if (h(ctx, req, res, pathname, url)) return true;
  }
  return false;
}
