## Round 2 Code Review Fixes

Fix P0 and P1 bugs from the round 2 code review.

### Fix 1: NEW-BUG-A (P0) — MessageBus race condition

**File:** `packages/desktop/src/process/services/employee1/orchestration/message-bus.ts`

**Problem:** `read()` reads the entire JSONL file then deletes it. In ParallelStrategy, 2+ sub-agents writing to the same orchestrator inbox → `collectResult(A)` reads+deletes the file, taking all messages. `collectResult(B)` finds an empty/missing file and gets nothing.

**Fix:** Change from shared JSONL file to per-message files. Each message gets its own `.json` file with a unique UUID filename. `read()` reads all `.json` files in the inbox dir, deletes them, returns messages.

```typescript
import { randomUUID } from 'crypto';

export class MessageBus {
  // ... (existing constructor, ensureDir, inboxPath)

  async send(message: Message): Promise<void> {
    // Write to a unique file per message instead of appending to one JSONL
    const fileName = `${randomUUID()}.json`
    const filePath = path.join(this.inboxPath(message.to), fileName)
    await fs.promises.writeFile(filePath, JSON.stringify(message), 'utf-8')
  }

  async read(name: string): Promise<Message[]> {
    const dir = this.inboxPath(name)
    try {
      await fs.promises.access(dir)
    } catch {
      return []
    }
    const files = await fs.promises.readdir(dir)
    const messages: Message[] = []
    for (const file of files) {
      if (!file.endsWith('.json')) continue
      try {
        const content = await fs.promises.readFile(path.join(dir, file), 'utf-8')
        messages.push(JSON.parse(content))
        await fs.promises.unlink(path.join(dir, file))
      } catch {
        // File may be concurrently written/deleted; skip
      }
    }
    return messages
  }
}
```

Remove unused imports: `fs/promises` is already imported; remove the `import * as fs from 'fs'` if it's there (replace with `import * as fs from 'fs/promises'`).

### Fix 2: NEW-BUG-C (P1) — collectResult double definition

**File:** `packages/desktop/src/process/services/employee1/orchestration/team-strategy.ts`

**Problem:** `collectResult()` is defined twice: once as a private method of `SequentialStrategy` and once as a module-level function. Both are identical.

**Fix:** Remove the private method from `SequentialStrategy`. Make `SequentialStrategy` use the module-level `collectResult` function instead.

```typescript
// In SequentialStrategy, change from:
this.collectResult(bus, agent.name)
// to:
collectResult(bus, agent.name)

// Remove the private collectResult method from SequentialStrategy class
```

### Fix 3: NEW-BUG-D (P1) — ReviewStrategy fragile keyword matching

**File:** `packages/desktop/src/process/services/employee1/orchestration/team-strategy.ts`

**Problem:** `reviewSummary.startsWith('PASSED')` is case-sensitive and doesn't handle model output variations.

**Fix:** Use a case-insensitive regex that handles common variations:

```typescript
// Replace:
if (reviewSummary.startsWith('PASSED')) {
// With:
if (/^pass(ed|es)?[:：\s]/i.test(reviewSummary.trim()) || /^✅|^通过$/i.test(reviewSummary.trim())) {
```

### Fix 4: NEW-BUG-H (P1) — getState() sync I/O

**File:** `packages/desktop/src/process/services/employee1/agent-service.ts`

**Problem:** `getState()` uses synchronous `require('fs')` + `readdirSync` which blocks the event loop.

**Fix:** Cache `savedSessionsCount` and update it on save/delete instead of recalculating on every `getState()` call.

Add field:
```typescript
private _savedSessionsCount: number = 0
```

In `initialize()` (after loading sessions dir):
```typescript
// Cache session count
try {
  const { readdirSync } = require('fs');
  const sesDir = this.getSessionDir();
  if (fs.existsSync(sesDir)) {
    this._savedSessionsCount = readdirSync(sesDir).filter((f: string) => f.endsWith('.json')).length;
  }
} catch { /* ignore */ }
```

In `saveSession()` (after successful save):
```typescript
this._savedSessionsCount++
```

In `deleteSession()`:
```typescript
this._savedSessionsCount = Math.max(0, this._savedSessionsCount - 1)
```

In `getState()`:
```typescript
// Replace the try-catch with synchronous I/O:
savedSessionsCount: this._savedSessionsCount,
currentModelName: /* ... */
```

### Fix 5: BUG-06 (P1) — bridge/index.ts missing initEmployee1Bridge

**File:** `packages/desktop/src/process/bridge/index.ts`

**Problem:** `initAllBridges()` doesn't call `initEmployee1Bridge()`.

**Fix:** Add the import and call:

```typescript
// Add import (adjust path as needed):
import { initEmployee1Bridge } from './employee1Bridge'

// In initAllBridges(), add:
initEmployee1Bridge()
```

### Fix 6: NEW-BUG-E (P2) — Better error message

**File:** `packages/desktop/src/process/services/employee1/agent-service.ts`

**Problem:** `executeTeamTask()` throws 'No model available' when session is not initialized — confusing.

**Fix:** Improve error message:

```typescript
// Replace:
if (!model) throw new Error('No model available');
// With:
if (!this.session) throw new Error('Employee #1 session not initialized. Call initialize() first.');
if (!model) throw new Error('No model available');
```

### Files to modify:
1. `orchestration/message-bus.ts` (Fix 1)
2. `orchestration/team-strategy.ts` (Fix 2 + Fix 3)
3. `agent-service.ts` (Fix 4 + Fix 6)
4. `bridge/index.ts` (Fix 5)

### Verification
```
cd src/specai && bunx tsc --noEmit
```
Must pass with zero errors.
