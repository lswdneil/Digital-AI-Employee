## Phase 2 Iteration 1: MessageBus — JSONL 文件收件箱

CREATE: `packages/desktop/src/process/services/employee1/orchestration/message-bus.ts`

实现文件收件箱（JSONL）和协议层。这是整个 Agent Team Engine 的通信基础。

### Data Types

```typescript
interface Message {
  id: string
  from: string
  to: string
  type: 'message' | 'result' | 'shutdown_request' | 'shutdown_response' 
        | 'approval_request' | 'approval_response' | 'info_request'
  content: string
  metadata?: Record<string, unknown>
  ts: number
}

interface ProtocolState {
  requestId: string
  type: string
  sender: string
  target: string
  status: 'pending' | 'approved' | 'rejected' | 'completed'
  payload?: string
  createdAt: number
}
```

### MessageBus Class

```typescript
import * as path from 'path'
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'fs'
import { generateId } from '../server' // reuse the uuid function

// OR define a local one to avoid cross-module dependency
function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
```

**Methods:**

1. `constructor(teamDir: string)` — stores `this.mailDir = path.join(teamDir, 'mailboxes')`

2. `ensureDir()` — creates mailboxes directory with recursive: true

3. `async send(msg: Omit<Message, 'id' | 'ts'>): Promise<void>` — generates id, timestamps, appends JSON line to `{mailDir}/{to}.jsonl`

4. `async read(name: string): Promise<Message[]>` — reads all lines from `{mailDir}/{name}.jsonl`, parses JSON, deletes the file (consumptive read), returns messages array. Returns empty array if file doesn't exist.

5. `private inboxPath(name: string): string` — returns `path.join(this.mailDir, `${name}.jsonl`)`

### Protocol Class (same file)

Methods:

1. `requestShutdown(agentName: string): ProtocolState` — creates pending shutdown request state

2. `resolveShutdown(requestId: string, approved: boolean): void` — updates state to approved/rejected

3. `requestApproval(agentName: string, action: string): ProtocolState` — creates pending approval request state

4. `resolveApproval(requestId: string, approved: boolean): void` — updates state

5. `getState(requestId: string): ProtocolState | undefined` — returns current state

### Exports

```typescript
export { MessageBus, Protocol }
export type { Message, ProtocolState }
```

### File Location

```
packages/desktop/src/process/services/employee1/orchestration/
  └── message-bus.ts    ← CREATE
```

### Code Style

- Use `import * as path from 'path'` and `import * as fs from 'fs'` (not `fs/promises` — use sync operations for simplicity)
- The `send()` method should append with `writeFileSync` with `{ flag: 'a' }` (append mode)
- All public methods should have try/catch with console.error logging

### Verification

```
cd src/AionUi && bunx tsc --noEmit
```

Must pass with zero errors.

### Files to create
1. CREATE `packages/desktop/src/process/services/employee1/orchestration/message-bus.ts`
