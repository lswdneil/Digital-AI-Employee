## Phase 2 Iteration 6: E2E — AgentTeamEngine 集成到 Employee #1

Wire multi-agent team orchestration into Employee #1's service layer so it can be called via IPC and HTTP.

### 1. `packages/desktop/src/process/services/employee1/agent-service.ts`

MODIFY. Add team execution methods to `Employee1AgentService`.

**New imports** (add at top, after existing imports):
```typescript
import { AgentTeamEngine } from './orchestration/agent-team-engine'
```

**New method** (add after `deleteSession()` method, before closing brace):
```typescript
  // Execute a multi-agent team task
  async executeTeamTask(task: string): Promise<string> {
    const model = this.session?.getModel()
    if (!model) throw new Error('No model available')
    const engine = new AgentTeamEngine({ model })
    const result = await engine.executeTask(task)
    await engine.dispose()
    return result
  }
```

### 2. `packages/desktop/src/process/bridge/employee1Bridge.ts`

MODIFY. Add 2 IPC handlers in `registerEmployee1Handlers()`.

Add after the existing conversation/assistant handlers, before any closing code:

```typescript
  // Team execution
  ipcMain.handle('employee1:executeTeamTask', async (_event, task: string) => {
    return await service.executeTeamTask(task)
  })
```

(No stop handler needed since executeTeamTask is synchronous from caller perspective.)

### 3. `packages/desktop/src/process/services/employee1/server.ts`

MODIFY. Add HTTP routes for team execution.

Add after existing routes, before the server startup code:

```typescript
  // Team execution
  router.post('/api/employee1/team/execute', async (req, res) => {
    try {
      const body = await readBody(req)
      const parsed = JSON.parse(body)
      if (!parsed.task || typeof parsed.task !== 'string') {
        res.statusCode = 400
        res.end(JSON.stringify({ error: 'Missing required field: task' }))
        return
      }
      const result = await employee1Service.executeTeamTask(parsed.task)
      res.end(JSON.stringify({ success: true, result }))
    } catch (err: any) {
      res.statusCode = 500
      res.end(JSON.stringify({ error: err.message }))
    }
  })
```

### Files to modify (max 3 files):
1. `packages/desktop/src/process/services/employee1/agent-service.ts`
2. `packages/desktop/src/process/bridge/employee1Bridge.ts`
3. `packages/desktop/src/process/services/employee1/server.ts`

### Verification
```
cd src/AionUi && bunx tsc --noEmit
```
Must pass with zero errors.
