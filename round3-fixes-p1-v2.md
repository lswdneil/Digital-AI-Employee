## Round 3 Fixes (Part 1) — P0 + simple P1

Exact file paths. DO NOT use glob — use read + edit directly.

### Fix 1 (P0): NEW-BUG-S — saveSession() count increment logic

**File:** `C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi\packages\desktop\src\process\services\employee1\agent-service.ts`

In `saveSession()` method (around line 264), find:
```
this._savedSessionsCount++;
```
Replace with a block that checks if file is new:
```
const isNewSessFile = !existsSync(existingPath);
```
Put this BEFORE the `await fs.writeFile(filePath, ...)` line. Then replace the `this._savedSessionsCount++;` with:
```
if (isNewSessFile) {
  this._savedSessionsCount++;
}
```

### Fix 2 (P1): NEW-BUG-L — addTask() handler check

**File:** `C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi\packages\desktop\src\process\services\employee1\channels\cron-scheduler.ts`

In `addTask()` method, change `if (task.enabled) { this.startTimer(task); }` to `if (task.enabled && this.handler) { this.startTimer(task); }`

In `startAll()` method, same change.

### Fix 3 (P1): NEW-BUG-N — Telegram long poll timeout

**File:** `C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi\packages\desktop\src\process\services\employee1\channels\telegram.ts`

In `apiGet()`, add after `.on('error', reject)`:
```
req.setTimeout(15000, () => { req.destroy(); reject(new Error('Request timeout')); });
```

In `apiPost()`, same addition after `.on('error', reject)`.

### Fix 4 (P1): NEW-BUG-O — send() check HTTP status code

**File:** Same telegram.ts

In both `apiGet()` and `apiPost()` `res.on('end')` handler, add status check BEFORE JSON parse:
```
if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
  try { resolve(JSON.parse(data)); }
  catch { reject(new Error('Invalid JSON response')); }
} else {
  reject(new Error(`Telegram API error: ${res.statusCode} ${data}`));
}
```

### Fix 5 (P1): getPlugin() method

**File:** `C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi\packages\desktop\src\process\services\employee1\channels\channel-plugin.ts`

In `ChannelManager` class, add after `register()` method:
```
getPlugin(id: string): ChannelPlugin | undefined {
  return this.plugins.get(id);
}
```

### Verify:
```
cd C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi && bunx tsc --noEmit
```
Must pass with zero errors.
