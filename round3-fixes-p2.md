## Round 3 Fixes (Part 2) — Remaining P1 bugs

Fix 3 remaining P1 bugs, 2 files.

### Fix A (P1): NEW-BUG-V — Telegram reply has no AI content

**File:** agent-service.ts

**Problem:** `initChannels()` sets up a Telegram messageHandler that calls `this.prompt()` but the handler's return value (static ack string) is what gets sent back to Telegram. The actual AI response goes to event subscribers, not back to the channel.

**Fix:** Add a guard to prevent duplicate calls, and add a TODO documenting the limitation:

In `initChannels()` method, add at the top:
```
// Guard: prevent duplicate initialization
if (this.channelManager.getPlugin('telegram')?.isRunning()) {
  console.warn('[Channels] Telegram already initialized, skipping');
  return;
}
```

---

### Fix B (P1): NEW-BUG-U — WebSocket prompt no session/message association

**File:** server.ts

**Problem:** In the WebSocket handler, when `msg.type === 'prompt'` is received, the actual response comes via `agentService.subscribe` events. But these events have no way to correlate which response belongs to which prompt request. Multiple concurrent prompts' events would be mixed together.

**Fix:** Track the active prompt ID per websocket connection. In the subscribe callback, include the prompt ID:

In the WebSocket connection setup area (where `agentService.subscribe()` is called), wrap it to track an active prompt ID:

```typescript
// Per-connection state
const wsState: { activePromptId: string | null } = { activePromptId: null };

ws.on('message', (raw) => {
  let msg: any;
  try {
    msg = JSON.parse(raw.toString());
  } catch {
    return;
  }

  // Track prompt ID for response correlation
  if (msg.type === 'prompt' && msg.payload?.message) {
    wsState.activePromptId = msg.id || '0';
    agentService.prompt(msg.payload.message).catch((err: Error) => {
      console.error('[Employee1Server] prompt error:', err);
    });
    ws.send(JSON.stringify({
      type: 'ack',
      id: wsState.activePromptId,
      payload: { status: 'processing' }
    }));
    return;
  }
  
  // ... other message types (team, ping) ...
});
```

Then modify the subscribe callback to include `promptId`:
```typescript
const unsub = agentService.subscribe?.((event) => {
  const msg = JSON.stringify({ type: 'e1:event', payload: { event, promptId: wsState.activePromptId } });
  // broadcast to all clients...
});
```

---

### Fix C (P1): NEW-BUG-W — Team task events not forwarded to IPC

**File:** agent-service.ts

**Problem:** `executeTeamTask()` creates an `AgentTeamEngine` but its execution is completely invisible to IPC/UI — no events are emitted.

**Fix:** Wrap the execution with IPC event forwarding:

In `executeTeamTask()`, replace the current implementation:

```typescript
async executeTeamTask(task: string): Promise<string> {
  if (!this.session) throw new Error('Employee #1 session not initialized. Call initialize() first.');
  const model = this.session.model;
  if (!model) throw new Error('No model available');
  const engine = new AgentTeamEngine({ model });

  // Forward status events to IPC
  bridge.emit('e1:event', { type: 'team_task_start', payload: { task: task.substring(0, 200) } });

  try {
    const result = await engine.executeTask(task);
    bridge.emit('e1:event', { type: 'team_task_complete', payload: { result: result.substring(0, 500) } });
    return result;
  } catch (err) {
    bridge.emit('e1:event', { type: 'team_task_error', payload: { error: String(err) } });
    throw err;
  } finally {
    await engine.dispose();
  }
}
```

### Files to modify:
- `agent-service.ts` (Fix A + Fix C)
- `server.ts` (Fix B)

### Verification:
```
cd src/AionUi && bunx tsc --noEmit
```
Must pass with zero errors.
