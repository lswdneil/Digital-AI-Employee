## Fix 6 bugs across Employee #1 (P0 + P1 priorities)

Fix the following confirmed bugs in order. Each fix must preserve existing behavior where possible.

### BUG-01: Two independent AgentService instances (P0)

**Files:** `employee1Bridge.ts`, `index.ts`

**employee1Bridge.ts:** Add a public getter for the singleton AgentService:

After line `const agentService = new Employee1AgentService();`, add:
```typescript
export function getAgentService(): Employee1AgentService {
  return agentService;
}
```

**index.ts:** When aioncore fails and Employee #1 server must start, use the existing singleton instead of creating a second instance.

LOCATION: Around lines 575-585 in index.ts. Currently reads:
```typescript
const e1AgentService = new Employee1AgentService();
await e1AgentService.initialize({});
const server = await startEmployee1Server(e1AgentService);
```

Change to use the imported singleton:
```typescript
const { getAgentService } = await import('./process/bridge/employee1Bridge');
const e1AgentService = getAgentService();
if (!e1AgentService.getState) {
  // Not initialized yet in edge cases — must call initialize
}
// Already initialized by initEmployee1Bridge(), but ensure server has reference
const server = await startEmployee1Server(e1AgentService);
```

### BUG-02: `server.ts` uses `as any` to access non-existent `subscribe()` (P0)

**File:** `server.ts` line ~191

Currently:
```typescript
const eventCleanup = (agentService as any).subscribe?.((event: AgentSessionEvent) => {
```

`Employee1AgentService` has NO public `subscribe()` method. The event subscription is private (`setupEventForwarding()`).

**Fix in agent-service.ts:** Add a public `subscribe()` method:
```typescript
/** Subscribe to agent session events. Returns cleanup function. */
subscribe(listener: (event: AgentSessionEvent) => void): () => void {
  if (!this.session) {
    // Store listener to connect when session is created
    console.warn('[Employee1AgentService] subscribe called before session is ready');
    return () => {};
  }
  return this.session.subscribe(listener);
}
```

Add this method after the `executeTeamTask` method, before the `getSessionDir` private method.

**Fix in server.ts line ~191:** Remove the `as any` cast:
```typescript
const eventCleanup = agentService.subscribe?.((event: AgentSessionEvent) => {
```

### BUG-03: `loadSession()` does not restore messages (P0)

**File:** `agent-service.ts`

Currently `loadSession()` reads the saved JSON file (including messages) but only uses `data.model` to set up a Pi model, then discards the messages entirely.

**Fix:** After creating the new AgentSession, replay the saved messages as context:

LOCATION: In `loadSession()`, after `this.setupEventForwarding();`, add:
```typescript
// Replay saved messages as context (user messages only, not assistant responses)
// to restore conversation history
if (data.messages && Array.isArray(data.messages)) {
  try {
    // Build a context string from the saved messages for the new session
    const contextLines: string[] = [];
    for (const msg of data.messages) {
      if (msg.role === 'user' || msg.role === 'assistant') {
        contextLines.push(`[${msg.role.toUpperCase()}]\n${msg.content}`);
      }
    }
    if (contextLines.length > 0) {
      const contextStr = contextLines.join('\n\n---\n\n');
      // Send as a context/system message for the new session
      // This gives the model awareness of past conversation
      await this.session.prompt(
        `[SYSTEM: Session restored from ${data.name}]\n\nThe following conversation history is provided for context:\n\n${contextStr}\n\n---\n\nPlease acknowledge the restored context briefly.`
      );
    }
  } catch (err) {
    console.warn('[Employee1AgentService] Failed to restore session messages:', err);
  }
}
```

### BUG-04: `safeGetModel` duplicated in two files (P1)

**Files:** `agent-service.ts` and `provider-pool.ts`

Both files define identical `safeGetModel()` functions with the same dangerous `as unknown as` cast.

**Fix:** Remove the duplicate from `agent-service.ts`. It already imports from `provider-pool.ts` via dynamic import anyway. Replace the local definition with a reference.

In `agent-service.ts`, REMOVE this (around lines 49-55):
```typescript
/** Runtime-safe wrapper around getModel for dynamic provider/model lookups. */
function safeGetModel(provider: string, modelId: string): ReturnType<typeof getModel> | undefined {
  try {
    const fn = getModel as unknown as (provider: string, modelId: string) => ReturnType<typeof getModel>;
    return fn(provider, modelId);
  } catch {
    return undefined;
  }
}
```

Add import at top of agent-service.ts (after existing provider-pool import):
```typescript
import { safeGetModel } from './provider-pool';
```

**Fix in provider-pool.ts:** Export the function. Change:
```typescript
function safeGetModel(provider: string, modelId: string): Model<any> | null {
```
to:
```typescript
export function safeGetModel(provider: string, modelId: string): Model<any> | null {
```

**Note:** In agent-service.ts the return type is `ReturnType<typeof getModel> | undefined` while provider-pool.ts uses `Model<any> | null`. After import, agent-service.ts will use the provider-pool version (null vs undefined). This is fine since it's checked with `??` fallbacks.

### BUG-09: `createdAt` overwritten each save (P2)

**File:** `agent-service.ts` in `saveSession()` method

Currently:
```typescript
const sessionData = {
  ...
  createdAt: new Date().toISOString(),   // BUG: always resets
  updatedAt: new Date().toISOString(),
  ...
};
```

**Fix:** Read the existing file's `createdAt` if it exists, otherwise use current time:

Add after the `const dir = this.getSessionDir();` line:
```typescript
// Preserve original createdAt if file already exists
let existingCreatedAt: string | undefined;
const existingPath = path.join(dir, `${this.session.sessionId}.json`);
try {
  const existingContent = await fs.readFile(existingPath, 'utf-8');
  const existing = JSON.parse(existingContent);
  existingCreatedAt = existing.createdAt;
} catch {
  // File doesn't exist yet — first save
}
```

Then change the sessionData creation:
```typescript
const sessionData = {
  id: this.session.sessionId,
  name: this.session.sessionName ?? 'Untitled Session',
  model: { ... },
  createdAt: existingCreatedAt ?? new Date().toISOString(),  // Preserve original
  updatedAt: new Date().toISOString(),
  messages: ...
};
```

### BUG-10: `savedSessionsCount` never assigned (P2)

**File:** `agent-service.ts` in `getState()` method

Both the early-return and normal paths set `savedSessionsCount: undefined`.

**Fix:** In the normal return path, count saved files. In the early-return, just leave as undefined (no session = no count to show).

For the normal return path (inside `getState()` where `this.session` is truthy):
```typescript
// Count saved session files
let count: number | undefined;
try {
  const { readdirSync, existsSync } = require('fs');
  const dir = this.getSessionDir();
  if (existsSync(dir)) {
    count = readdirSync(dir).filter((f: string) => f.endsWith('.json')).length;
  }
} catch { /* non-critical */ }
```

Then add to the returned object:
```typescript
savedSessionsCount: count,
```

### Files to modify:
1. `packages/desktop/src/process/services/employee1/agent-service.ts`
2. `packages/desktop/src/process/services/employee1/provider-pool.ts`
3. `packages/desktop/src/process/services/employee1/server.ts`
4. `packages/desktop/src/process/bridge/employee1Bridge.ts`
5. `packages/desktop/src/index.ts`
6. `packages/desktop/src/process/bridge/index.ts`

### Verification
```
cd src/specai/../..
cd src/specai && bunx tsc --noEmit
```
Must pass with zero errors.
