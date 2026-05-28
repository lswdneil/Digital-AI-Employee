## Round 3 Code Review Fixes (P0 + P1)

Fix 7 bugs from the third code review report.

### Fix 1 (P0): NEW-BUG-S — saveSession() count increment logic

**File:** `packages/desktop/src/process/services/employee1/agent-service.ts`

**Problem:** `saveSession()` increments `_savedSessionsCount` on EVERY save, even when overwriting an existing session file. This causes the count to drift upward.

**Fix:** Check if the file already exists before incrementing:

In `saveSession()`, find the line:
```typescript
this._savedSessionsCount++;
```
Replace it with a check for whether this is a new file:
```typescript
// Only increment count if this is a new session file
const isNewFile = !existsSync(existingPath);
// ... write file logic ...
if (isNewFile) {
  this._savedSessionsCount++;
}
```
NOTE: The `existsSync` check must happen BEFORE the file write.

---

### Fix 2 (P1): NEW-BUG-L — addTask() handler check

**File:** `packages/desktop/src/process/services/employee1/channels/cron-scheduler.ts`

**Problem:** `addTask()` starts the timer even if `this.handler` is null, creating a wasteful no-op interval.

**Fix:** In `addTask()`, change:
```typescript
if (task.enabled) {
  this.startTimer(task);
}
```
To:
```typescript
if (task.enabled && this.handler) {
  this.startTimer(task);
}
```

Also in `startAll()`:
```typescript
if (task.enabled) {
  this.startTimer(task);
}
```
To:
```typescript
if (task.enabled && this.handler) {
  this.startTimer(task);
}
```

---

### Fix 3 (P1): NEW-BUG-N — Telegram long poll timeout

**File:** `packages/desktop/src/process/services/employee1/channels/telegram.ts`

**Problem:** `apiGet()` has no timeout — if the Telegram API server doesn't close the connection, the Promise hangs forever and polling stops.

**Fix:** Add a timeout to `apiGet()`:
```typescript
private apiGet(url: string): Promise<TgResponse> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error('Invalid JSON response')); }
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
  });
}
```

Similarly add timeout to `apiPost()`:
```typescript
req.setTimeout(15000, () => {
  req.destroy();
  reject(new Error('Request timeout'));
});
```

---

### Fix 4 (P1): NEW-BUG-O — send() check HTTP status code

**File:** `packages/desktop/src/process/services/employee1/channels/telegram.ts`

**Problem:** `apiPost()` resolves regardless of HTTP status code. Failed sends are silent.

**Fix:** In both `apiGet()` and `apiPost()`, check `res.statusCode`:
```typescript
res.on('end', () => {
  if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
    try { resolve(JSON.parse(data)); }
    catch { reject(new Error('Invalid JSON response')); }
  } else {
    reject(new Error(`Telegram API error: ${res.statusCode} ${data}`));
  }
});
```

---

### Fix 5 (P1): NEW-BUG-U — WebSocket prompt no session association

**File:** `packages/desktop/src/process/services/employee1/server.ts`

**Problem:** WebSocket `prompt` messages get a single `ack` but the response events via `subscribe` have no message ID, so multiple concurrent prompts' events are indistinguishable.

**Fix:** Change the WebSocket handler to include the message ID in events forwarded via WebSocket. In the `subscribe` callback, track the active prompt ID and include it in broadcast messages:

In the WebSocket subscription setup:
```typescript
// Track active prompt ID per WebSocket connection
let activePromptId: string | null = null;

// Update the WebSocket prompt handler
if (msg.type === 'prompt' && msg.payload?.message) {
  const promptId = msg.id || '0';
  activePromptId = promptId;
  agentService.prompt(msg.payload.message).catch((err: Error) => {
    console.error('[WS] prompt error:', err);
  });
  ws.send(JSON.stringify({
    type: 'ack',
    id: promptId,
    payload: { status: 'processing' }
  }));
  return;
}
```

Then in the subscription callback (where events are forwarded to WebSocket), include the prompt ID:
```typescript
// In the subscribe callback:
const eventPayload = { type: 'e1:event', id: eventId, payload: { event: event } };
if (activePromptId) {
  (eventPayload as any).promptId = activePromptId;
}
wss.clients.forEach((client) => {
  if (client.readyState === WebSocket.OPEN) {
    client.send(JSON.stringify(eventPayload));
  }
});
```

---

### Fix 6 (P1): NEW-BUG-W — Team task events not forwarded to IPC

**File:** `packages/desktop/src/process/services/employee1/agent-service.ts`

**Problem:** `executeTeamTask()` creates `AgentTeamEngine` which creates `SubAgentSession` for sub-agents, but sub-agent events (turn_start, tool_execution, message_update) are never forwarded to `bridge.emit('e1:event', ...)`.

**Fix:** Modify `executeTeamTask()` to wrap the execution with event forwarding:

```typescript
async executeTeamTask(task: string): Promise<string> {
  if (!this.session) throw new Error('Employee #1 session not initialized. Call initialize() first.');
  const model = this.session.model;
  if (!model) throw new Error('No model available');
  const engine = new AgentTeamEngine({ model });
  
  // Forward team execution status to IPC
  bridge.emit('e1:event', {
    type: 'team_task_start',
    task: task.substring(0, 200),
    timestamp: Date.now(),
  });
  
  try {
    const result = await engine.executeTask(task);
    bridge.emit('e1:event', {
      type: 'team_task_complete',
      result: result.substring(0, 500),
      timestamp: Date.now(),
    });
    return result;
  } catch (err) {
    bridge.emit('e1:event', {
      type: 'team_task_error',
      error: String(err),
      timestamp: Date.now(),
    });
    throw err;
  } finally {
    await engine.dispose();
  }
}
```

---

### Fix 7 (P1): NEW-BUG-V — initChannels() Telegram reply has no AI content

**File:** `packages/desktop/src/process/services/employee1/agent-service.ts`

**Problem:** `initChannels()` sets up a Telegram handler that calls `this.prompt()` but the Telegram user only receives a static "Received your message" ack, not the AI response.

**Fix:** This is a design limitation (the channel `messageHandler` returns a string which is sent back). For now, improve the message handler to at least log the AI response attempt. The `agentService.subscribe` event system already captures responses, but doesn't route them to the channel.

Since the full channel response routing is a complex feature requiring event → channel mapping, add a `TODO` comment and improve the current handler:

```typescript
if (config?.telegramBotToken) {
  const { TelegramChannel } = await import('./channels/telegram');
  const telegram = new TelegramChannel();
  await telegram.initialize({ enabled: true, botToken: config.telegramBotToken } as any);
  telegram.setMessageHandler(async (msg) => {
    // Trigger prompt asynchronously — response goes to subscriber, not channel
    this.prompt(msg.text).catch((err: Error) => {
      console.error('[Channels] Prompt error:', err);
    });
    // Return the ack
    return `Received your message! AI response will arrive via subscriber events.`;
  });
  this.channelManager.register(telegram);
}
```

Also add `initChannels()` guard:
```typescript
async initChannels(config?: { telegramBotToken?: string }): Promise<void> {
  // Guard: prevent duplicate initialization
  if (this.channelManager.getPlugin('telegram')?.isRunning()) {
    console.warn('[Channels] Telegram already initialized, skipping');
    return;
  }
  // ... rest of the method
}
```

Note: the `getPlugin` method needs to be added to `ChannelManager`:
```typescript
getPlugin(id: string): ChannelPlugin | undefined {
  return this.plugins.get(id);
}
```

### Files to modify:
1. `agent-service.ts` (Fix 1, Fix 6, Fix 7)
2. `channels/cron-scheduler.ts` (Fix 2)
3. `channels/telegram.ts` (Fix 3, Fix 4)
4. `server.ts` (Fix 5)
5. `channels/channel-plugin.ts` (Fix 7 — add getPlugin method)

### Verification
```
cd src/AionUi && bunx tsc --noEmit
```
Must pass with zero errors.
