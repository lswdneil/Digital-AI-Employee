## Iteration 6: Employee #1 Server — MCP + Remote Agents Routes

Modify: `packages/desktop/src/process/services/employee1/server.ts`

Add 4 routes. Follow established patterns.

### Routes

**MCP (2 routes):**

**1. POST /api/mcp/sync-to-agents — Sync MCP to Agents**
- Route: `POST /api/mcp/sync-to-agents`
- Takes body with MCP server configuration
- Stub: just return success
- Return `{ success: true, data: null }`

**2. POST /api/mcp/remove-from-agents — Remove MCP from Agents**
- Route: `POST /api/mcp/remove-from-agents`
- Takes body with MCP server id
- Stub: just return success
- Return `{ success: true, data: null }`

**Remote Agents (2 routes):**

Add a new in-memory Map and JSON persistence for remote agents (similar pattern to providers/assistants):

```typescript
interface IRemoteAgent {
  id: string;
  name: string;
  url: string;
  token?: string;
  enabled: boolean;
  agent_type: string;    // 'remote'
  agent_source: string;  // 'custom'  
  description?: string;
  created_at?: string;
  updated_at?: string;
}
```

**3. GET /api/remote-agents — List Remote Agents**
- Return `{ success: true, data: Array.from(remoteAgents.values()) }`

**4. POST /api/remote-agents — Create Remote Agent**
- Takes body with name, url, token, description
- Auto-generate id
- Defaults: `enabled: true`, `agent_type: 'remote'`, `agent_source: 'custom'`
- Store in Map and persist
- Return `{ success: true, data: <agent> }`

Don't add PUT/DELETE for remote agents — the ipcBridge only uses GET and POST (list + create).

### Persistence
- Add `const REMOTE_AGENTS_FILE = 'employee1-remote-agents.json'`
- Add `const remoteAgents = new Map<string, IRemoteAgent>()`
- Add `saveRemoteAgents()` and `loadRemoteAgents()` helpers
- Call `loadRemoteAgents()` at startup alongside other load* calls

### Verification
```
bunx tsc --noEmit
```
Must pass with zero new errors.

### Files to modify
1. MODIFY `packages/desktop/src/process/services/employee1/server.ts`
