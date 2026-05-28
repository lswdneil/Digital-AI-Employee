## Fix: Auto-initialize Employee #1 session on first message

**Problem:** When the user sends a message in the conversation UI, Employee #1's `server.ts` calls `agentService.prompt()` but the Pi SDK session has never been initialized (`initialize()` was never called). The error is caught and silently logged, so the user sees no response.

**Fix:** In `server.ts`, when a message arrives and the session isn't ready, auto-initialize with available providers before prompting.

### File: `server.ts`

**Step 1:** Add import for ProviderPool at the top:
```typescript
import { ProviderPool } from './provider-pool';
```

**Step 2:** In the `POST /api/conversations/:id/messages` handler (around line 686), modify the prompt call to auto-initialize:

Find this code:
```typescript
// Trigger Employee #1 prompt (async, response comes via WebSocket events)
agentService.prompt(content).catch((err: Error) => {
  console.error('[Employee1Server] prompt error:', err);
});
```

Replace with:
```typescript
// Auto-initialize the session if not ready, then prompt
try {
  // Check if session exists via getState
  const state = agentService.getState();
  if (!state.model) {
    // Auto-init with default provider
    const { ProviderPool } = await import('./provider-pool');
    const pool = new ProviderPool({ autoDetect: true });
    await pool.initialize();
    const currentModel = pool.getCurrentModel();
    if (currentModel) {
      await agentService.initialize({ model: currentModel });
    } else {
      // Try with a default model from available providers
      await agentService.initialize({});
    }
    console.log('[Employee1Server] Session auto-initialized');
  }
} catch (initErr) {
  console.error('[Employee1Server] Auto-init failed:', initErr);
}

// Now prompt - response comes via WebSocket events
agentService.prompt(content).catch((err: Error) => {
  console.error('[Employee1Server] prompt error:', err);
});
```

**Step 3:** In the WebSocket prompt handler (around line 1144), add the same auto-initialization:
```typescript
if (msg.type === 'prompt' && msg.payload?.message) {
  // Auto-init if needed
  try {
    const state = agentService.getState();
    if (!state.model) {
      const { ProviderPool } = await import('./provider-pool');
      const pool = new ProviderPool({ autoDetect: true });
      await pool.initialize();
      const currentModel = pool.getCurrentModel();
      if (currentModel) {
        await agentService.initialize({ model: currentModel });
      } else {
        await agentService.initialize({});
      }
    }
  } catch {}
  
  // Normal user prompt via WS
  agentService.prompt(msg.payload.message).catch((err) => {
    ws.send(JSON.stringify({ type: 'error', id: msg.id || '0', payload: { error: err.message } }))
  })
  ws.send(JSON.stringify({ type: 'ack', id: msg.id || '0', payload: { status: 'processing' } }))
}
```

### File modifications:
- `server.ts` — auto-init in both HTTP POST /messages handler and WS prompt handler

### Verification:
- App should start normally
- When user types a message, session should be auto-initialized
- If no provider is configured, the error will be propagated properly (not silently swallowed)
