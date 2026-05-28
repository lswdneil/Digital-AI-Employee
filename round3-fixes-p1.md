## Round 3 Fixes (Part 1) — P0 + simple P1

Fix P0 and the simplest P1 bugs.

### Fix 1 (P0): NEW-BUG-S — saveSession() count increment logic

**File:** `agent-service.ts`

Find `saveSession()` method (~line 250-270). Change from:
```
this._savedSessionsCount++;
```
To check if file exists first:
```
// Only increment count if this is a new session file
const existingPath = path.join(dir, `${this.session.sessionId}.json`);
const isNewFile = !existsSync(existingPath);

// ... (existing write logic)

if (isNewFile) {
  this._savedSessionsCount++;
}
```

### Fix 2 (P1): NEW-BUG-L — addTask() handler check

**File:** `channels/cron-scheduler.ts`

In `addTask()` method, change:
```
if (task.enabled) {
  this.startTimer(task);
}
```
To:
```
if (task.enabled && this.handler) {
  this.startTimer(task);
}
```

In `startAll()` method, same change.

### Fix 3 (P1): NEW-BUG-N — Telegram long poll timeout

**File:** `channels/telegram.ts`

In `apiGet()`, add after `.on('error', reject)`:
```
req.setTimeout(15000, () => {
  req.destroy();
  reject(new Error('Request timeout'));
});
```

Same for `apiPost()`.

### Fix 4 (P1): NEW-BUG-O — send() check HTTP status code

**File:** `channels/telegram.ts`

In both `apiGet()` and `apiPost()`, in the `res.on('end')` callback, before parsing:
```
if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
  try { resolve(JSON.parse(data)); }
  catch { reject(new Error('Invalid JSON response')); }
} else {
  reject(new Error(\`Telegram API error: \${res.statusCode} \${data}\`));
}
```

### Fix 5 (P1): getPlugin() method

**File:** `channels/channel-plugin.ts`

Add after `register()` method:
```
getPlugin(id: string): ChannelPlugin | undefined {
  return this.plugins.get(id);
}
```

### Files:
MODIFY: `agent-service.ts`
MODIFY: `channels/cron-scheduler.ts`
MODIFY: `channels/telegram.ts`
MODIFY: `channels/channel-plugin.ts`

Verify: `cd src/AionUi && bunx tsc --noEmit` — must pass zero errors.
