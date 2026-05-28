## Phase 1: Multi-LLM Provider Pool + Session Persistence for Employee #1

Implement two core features in the Employee #1 service. All paths relative to project root: C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi

### Coding Rules (from CLAUDE.md)
1. Think before coding - state assumptions, surface tradeoffs
2. Simplicity first - minimum code, nothing speculative
3. Surgical changes - touch only what's asked, match existing style
4. Goal-driven - define success criteria, verify with tsc --noEmit
5. No 'any' types, Strict TypeScript

### Task A: Multi-LLM Provider Pool (provider-pool.ts)

CREATE: packages/desktop/src/process/services/employee1/provider-pool.ts

This manages multiple LLM providers so Employee #1 isn't locked to a single model.

**How providers are currently stored:**
- The app stores provider configs via `configService` (or `ProcessConfig` from `@process/utils/initStorage`)
- The format uses `IProvider` type with fields like `type`, `name`, `apiKey`, `baseUrl`, `models`
- Pi SDK's `getModel(providerId, modelId)` creates a Model reference
- See `configService.get('providers')` or `ProcessConfig.get('providers')` for how they're stored

**What to build:**
```typescript
export interface ProviderPoolOptions {
  /** Default model to use when no preference is set */
  defaultModel?: string;
  /** Default provider ID */
  defaultProvider?: string;
  /** Whether to auto-detect available providers */
  autoDetect?: boolean;
}

export interface ProviderInfo {
  id: string;
  name: string;
  type: string; // 'openai' | 'anthropic' | 'deepseek' | etc.
  models: ModelInfo[];
  isAvailable: boolean;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
}

export class ProviderPool {
  constructor(options?: ProviderPoolOptions);
  
  /** Initialize: load providers from storage, auto-detect available ones */
  async initialize(): Promise<void>;
  
  /** Get all available providers */
  getProviders(): ProviderInfo[];
  
  /** Get a specific model by provider and model ID */
  getModel(providerId: string, modelId: string): Model<any> | null;
  
  /** Get the current/selected model */
  getCurrentModel(): Model<any> | undefined;
  
  /** Switch to a different model */
  async setModel(providerId: string, modelId: string): Promise<void>;
  
  /** Load providers from ProcessConfig or configService */
  private loadFromStorage(): Promise<void>;
  
  /** Pi SDK Model instance currently in use */
  currentModel?: Model<any>;
}
```

Key implementation details:
- The Pi SDK imports from `@earendil-works/pi-ai`:
  ```typescript
  import { getModel, type Model } from '@earendil-works/pi-ai';
  ```
- `getModel(providerId, modelId)` returns a `Model<any>` instance
- Read provider configs from the storage system. Use dynamic import for ProcessConfig:
  ```typescript
  const { ProcessConfig } = await import('../utils/initStorage');
  const providers = await ProcessConfig.get('providers');
  ```
- Provider configs have this shape:
  ```typescript
  interface IProvider {
    type: string;      // 'openai' | 'anthropic' | 'deepseek' | 'gemini' | etc.
    name: string;      // user-facing name
    apiKey?: string;
    baseUrl?: string;
    models: Array<{ id: string; name: string }>;
    enabled?: boolean;
  }
  ```
- Pi SDK maps provider types to model IDs. Common mappings:
  - 'openai' -> 'gpt-4o', 'gpt-4o-mini', etc.
  - 'anthropic' -> 'claude-sonnet-4-20250514', 'claude-3-5-sonnet-latest', etc.
  - 'deepseek' -> 'deepseek-chat', 'deepseek-reasoner', etc.
  - 'gemini' -> 'gemini-2.0-flash', etc.
- If ProcessConfig doesn't work due to module resolution, load providers from a JSON file at `userData/providers.json`.

### Task B: Session Persistence (extend agent-service.ts)

MODIFY: packages/desktop/src/process/services/employee1/agent-service.ts

Add session save/restore functionality to Employee1AgentService.

**What to add to the class:**

1. Add methods for session persistence:
```typescript
export class Employee1AgentService {
  private sessionDir: string; // directory for session files
  
  /** Save current session to disk */
  async saveSession(): Promise<void>;
  
  /** Load a session from disk by ID */
  async loadSession(sessionId: string): Promise<boolean>;
  
  /** List all saved sessions */
  listSessions(): Promise<Array<{ id: string; name: string; model: string; createdAt: string; messageCount: number }>>;
  
  /** Delete a saved session */
  async deleteSession(sessionId: string): Promise<void>;
  
  /** Get session data directory path */
  private getSessionDir(): string;
}
```

2. Save format (JSON files in `{userData}/employee1-sessions/{sessionId}.json`):
```json
{
  "id": "session-uuid",
  "name": "My Session",
  "model": { "provider": "deepseek", "modelId": "deepseek-chat" },
  "createdAt": "2026-05-28T10:00:00.000Z",
  "updatedAt": "2026-05-28T10:30:00.000Z",
  "messages": [
    { "role": "user", "content": "Hello", "timestamp": "2026-05-28T10:00:00.000Z" },
    { "role": "assistant", "content": "Hi! How can I help?", "timestamp": "2026-05-28T10:00:05.000Z" }
  ]
}
```

3. Auto-save: After each prompt completes, automatically save the session.
   - Modify the `prompt()` method to save after completion
   - The Pi SDK's AgentSession has a `messages` getter that returns all messages

4. On initialize: Optionally load the last active session.
   - Add `restoreLastSession?: boolean` to `Employee1InitializeOptions`
   - Default: false (start fresh)

### Task C: Integration

MODIFY: packages/desktop/src/process/services/employee1/agent-service.ts

Update the `initialize()` method to accept and use provider pool options:

```typescript
export interface Employee1InitializeOptions {
  /** LLM model to use */
  model?: CreateAgentSessionOptions['model'];
  /** Provider pool config - auto-detect available providers */
  providerPool?: ProviderPoolOptions;
  /** Working directory for the agent session */
  cwd?: string;
  /** Tools allowlist */
  tools?: string[];
  /** Custom tool definitions */
  customTools?: CreateAgentSessionOptions['customTools'];
  /** Session directory for persistence */
  sessionDir?: string;
  /** Restore last session on startup */
  restoreLastSession?: boolean;
}
```

Also update the `Employee1SessionState` return type to include persistence info:
- `savedSessionsCount?: number`
- `currentModelName?: string`

And update `getState()` to reflect current provider/model state.

### Verification
After ALL changes, run from project root:
```
.\node_modules\.bin\tsc --noEmit
```
Fix any TypeScript errors. Ensure zero errors.

### Files to touch:
1. CREATE packages/desktop/src/process/services/employee1/provider-pool.ts
2. MODIFY packages/desktop/src/process/services/employee1/agent-service.ts
