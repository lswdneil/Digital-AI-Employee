## Iteration 3: Employee #1 Server — Custom Agent CRUD Routes

Modify: `packages/desktop/src/process/services/employee1/server.ts`

Add 7 new API routes and enhance 1 existing route. Follow the exact same patterns from Iterations 1 and 2 (in-memory Map + JSON persistence + `{ success, data }` wrapping).

### Data Types

```typescript
interface ICustomAgent {
  id: string;
  name: string;
  command: string;
  icon?: string;
  args?: string[];
  env?: Array<{ name: string; value: string; description?: string }>;
  advanced?: {
    yolo_id?: string;
    native_skills_dirs?: string[];
    behavior_policy?: { supports_side_question?: boolean };
    description?: string;
  };
  enabled: boolean;
  available: boolean;
  agent_type: string;    // 'acp'
  agent_source: string;  // 'custom'
  backend: string;
  team_capable?: boolean;
  created_at?: string;
  updated_at?: string;
}
```

### Routes to Add

#### 1. POST /api/agents/custom/try-connect — Test Connection
- Route: `POST /api/agents/custom/try-connect`
- Takes body: `{ command: string; acp_args?: string[]; env?: Record<string, string> }`
- Since Employee #1 is in-process, we can't actually spawn a test agent process
- Return a stub response: `{ success: true, data: { step: 'success' } }`

#### 2. POST /api/agents/custom — Create Custom Agent
- Route: `POST /api/agents/custom`
- Takes body with `name`, `command`, optional `icon`, `args`, `env`, `advanced`
- Set defaults: `enabled: true`, `available: false` (not tested), `agent_type: 'acp'`, `agent_source: 'custom'`, `backend: ''`
- Auto-generate id
- Store in Map and persist
- Return `{ success: true, data: <agent> }`

#### 3. PUT /api/agents/custom/:id — Update Custom Agent
- Route: `PUT /api/agents/custom/:id`
- Deep-merge partial update, update `updated_at`
- 404 if not found
- Persist
- Return updated agent

#### 4. DELETE /api/agents/custom/:id — Delete Custom Agent
- Route: `DELETE /api/agents/custom/:id`
- Remove from Map + persist
- 404 if not found
- Return `{ success: true, data: { deleted: true } }`

#### 5. POST /api/agents/refresh — Refresh Custom Agents
- Route: `POST /api/agents/refresh`
- Re-scan available custom agents. For now, just returns success.
- Return `{ success: true, data: null }`

#### 6. PATCH /api/agents/:id/enabled — Set Agent Enabled
- Route: `PATCH /api/agents/:id/enabled`
- Takes body: `{ enabled: boolean }`
- 404 if not found
- Update only `enabled` field
- Persist
- Return updated agent

#### 7. POST /api/agents/health-check — Health Check
- Route: `POST /api/agents/health-check`
- Takes body: `{ backend: string }`
- Return `{ success: true, data: { available: true, latency: 0 } }`

#### 8. ENHANCE: GET /api/agents — Include custom agents
The existing route returns a hardcoded list with just Employee #1. Append custom agents from the Map to the response.

### Persistence
Use `employee1-custom-agents.json` file. Add:
- `const CUSTOM_AGENTS_FILE = 'employee1-custom-agents.json'`
- `const customAgents = new Map<string, ICustomAgent>()`
- `saveCustomAgents()` and `loadCustomAgents()` helpers
- Call `loadCustomAgents()` at startup

### Verification
```
bunx tsc --noEmit
```
Must pass with zero new errors (pre-existing renderer errors are acceptable).

### Files to modify
1. MODIFY `packages/desktop/src/process/services/employee1/server.ts`
