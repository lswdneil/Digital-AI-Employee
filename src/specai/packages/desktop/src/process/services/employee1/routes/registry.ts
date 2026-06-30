/**
 * RouteContext — captures all closure variables from startEmployee1Server
 * for use by extracted route modules.
 */
import type http from 'http';
import type { Employee1AgentService } from '../agent-service';
import type { UserStore } from '../auth/user-store';
import type { IProvider, IAssistant, ICustomAgent, IRemoteAgent, IMcpServer } from './types';

export interface RouteCtx {
  agentService: Employee1AgentService;
  userStore: UserStore;
  options?: Record<string, unknown>;
  providers: Map<string, IProvider>;
  assistants: Map<string, IAssistant>;
  customAgents: Map<string, ICustomAgent>;
  remoteAgents: Map<string, IRemoteAgent>;
  mcpServers: Map<string, IMcpServer>;
  cronJobs: Map<string, Record<string, unknown>>;
  conversations: Map<string, unknown>;
  latestConversationId: string | null;
  settingsStore: Record<string, unknown>;
  requireAuth: (r: http.IncomingMessage, s: http.ServerResponse) => { id: string; username: string } | null;
  getUserFromRequest: (r: http.IncomingMessage) => { id: string; username: string } | null;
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
  injectProviderEnv: (p: string, k: string) => void;
  reloadProviderPool: () => Promise<void>;
}

export type RouteHandler = (
  ctx: RouteCtx,
  req: http.IncomingMessage, res: http.ServerResponse,
  pathname: string, url: string
) => boolean;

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
