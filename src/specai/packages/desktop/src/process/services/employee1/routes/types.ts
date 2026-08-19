/**
 * Route handler context — shared state across all route modules.
 */
import type { WebSocket } from 'ws';
import type { Employee1AgentService } from '../agent-service';
import type { UserStore } from '../auth/user-store';

export interface IProvider {
  id: string; platform?: string; type?: string; name?: string;
  base_url?: string; api_key?: string; models?: Array<{ id: string; provider?: string }>;
  [key: string]: unknown;
}

/** Options for starting the Employee #1 backend server. */
export interface Employee1ServerOptions {
  /** Directory to serve as static web UI (index.html fallback). */
  staticDir?: string;
}

export interface IAssistant {
  id: string; source: string; name: string;
  name_i18n?: Record<string, string>;
  avatar?: string; enabled?: boolean; sort_order?: number;
  preset_agent_type?: string;
  enabled_skills?: string[];
  custom_skill_names?: string[]; disabled_builtin_skills?: string[];
  context?: string; context_i18n?: Record<string, string>;
  description?: string; description_i18n?: Record<string, string>;
  created_at: string; updated_at: string;
  [key: string]: unknown;
}

export interface ICustomAgent {
  id: string; name?: string; command?: string; args?: string[];
  agent_type?: string; agent_source?: string;
  [key: string]: unknown;
}

export interface IRemoteAgent {
  id: string; name: string; url?: string; token?: string;
  enabled?: boolean; agent_type?: string; agent_source?: string;
  [key: string]: unknown;
}

export interface IMcpServer {
  id: string; name: string; description?: string; enabled?: boolean;
  transport: { type: string; [key: string]: unknown };
  original_json?: string; created_at?: number; updated_at?: number;
  [key: string]: unknown;
}

export interface IMcpServerTransport {
  type: string; [key: string]: unknown;
}

export interface RouteContext {
  agentService: Employee1AgentService;
  userStore: UserStore;
  providers: Map<string, IProvider>;
  assistants: Map<string, IAssistant>;
  customAgents: Map<string, ICustomAgent>;
  remoteAgents: Map<string, IRemoteAgent>;
  mcpServers: Map<string, IMcpServer>;
  cronJobs: Map<string, Record<string, unknown>>;
  conversations: Map<string, unknown>;
  settingsStore: Record<string, unknown>;
  wssClients: Set<WebSocket>;
  wsStates: Map<WebSocket, { activePromptIds: string[] }>;
  getDataPath: () => string;
  saveProviders: () => void;
  saveAssistants: () => void;
  saveCustomAgents: () => void;
  saveRemoteAgents: () => void;
  saveCronJobs: () => void;
  requireAuth: (req: import('http').IncomingMessage, res: import('http').ServerResponse) => { id: string; username: string } | null;
  generateId: () => string;
  injectProviderEnv: (platform: string, apiKey: string, baseUrl?: string) => void;
  reloadProviderPool: () => Promise<void>;
}
