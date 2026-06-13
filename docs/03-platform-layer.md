# 03 — Platform Layer Design (specai Integration)

**Version**: 0.1.0  
**Preceding**: Agent Core → Orchestration  
**Reference Project**: `refer/specai/` (iOfficeAI/specai)

---

## 1. Design Principle

> specai is the body, senses, and social interface for Employee #1.
> We keep specai's proven architecture (Electron, IPC bridge, WebUI, channels)
> but **replace its `aionrs` agent with the Pi SDK** as the native agent core.

## 2. What We Keep vs. Replace

| Component | Action | Rationale |
|-----------|--------|-----------|
| Electron shell | ✅ Keep | Cross-platform, proven |
| React + UnoCSS renderer | ✅ Keep | Mature UI, i18n, themes |
| IPC bridge (adapter/registry) | ✅ Keep | Bidirectional comms, broadcast |
| WebSocket broadcast | ✅ Keep | Remote sync |
| WebUI (web-host) | ✅ Keep | Browser access |
| Channel plugins (Telegram/Lark) | ✅ Keep | Social interface |
| SQLite database service | ✅ Keep | Persistence |
| Cron scheduler | ✅ Keep | Automation |
| Config service (i18n/configKeys) | ✅ Keep | Settings management |
| **`aionrs` agent kind** | **❌ Disable** | Replaced by Pi SDK |
| **`aioncore` binary** | **❌ Remove** | Not needed |
| **DetectedAgentKind = 'aionrs'** | **➡ Rename to 'employee1'** | New agent type |
| **ACP agent detection** | ✅ Keep | External agents as sub-agents |
| **External agent kinds** | ✅ Keep | Claude Code, Codex, Qwen, etc. |

## 3. Architecture Modifications

### 3.1 Agent Detection: New Kind

```typescript
// packages/desktop/src/common/types/agent/detectedAgent.ts
export type DetectedAgentKind = 
  | 'acp'                  // Claude Code, Codex, Qwen Code, etc.
  | 'remote'               // Remote agents (WebSocket)
  | 'openclaw-gateway'     // OpenClaw Gateway
  | 'nanobot'              // Nanobot (optional)
  | 'employee1'            // ← NEW: Employee #1 (Pi SDK embedded)
```

Kind fields for Employee #1:

```typescript
type KindFields = {
  employee1: {
    // No binary path needed — runs in-process
    version?: string        // Pi SDK version
    model?: string          // Currently active model
    status: 'ready' | 'busy' | 'error'
  }
}
```

### 3.2 Agent Setup Card Modification

The `AgentSetupCard.tsx` currently auto-detects available agents. Employee #1
always appears as "available" since it runs in-process:

```typescript
// In the available agents list, Employee #1 is always present:
const defaultAgents = [
  {
    id: 'employee1',
    name: 'Employee #1',
    backend: 'employee1',
    agent_type: 'employee1',
    available: true,  // Always available
    logo: 'brand/employee1.svg',
  },
  // ... detected external agents
]
```

### 3.3 Fallback Chain Update

In `useGuidAgentSelection.ts`:

```typescript
// Before:
const saved = configService.get('guid.lastSelectedAgent') || 'aionrs'
const fallbackKey = firstCliAgent ? getAgentKey(firstCliAgent) : 'aionrs'

// After:
const saved = configService.get('guid.lastSelectedAgent') || 'employee1'
const fallbackKey = firstCliAgent ? getAgentKey(firstCliAgent) : 'employee1'
```

## 4. IPC Bridge Extension

### 4.1 New Bridge Channels

```typescript
// packages/desktop/src/process/bridge/employee1Bridge.ts
import { ipcBridge } from '@/common/adapter/ipcBridge'

// Employee #1 specific IPC channels
export const employee1Bridge = {
  // Core agent operations
  prompt: ipcMain.handle('e1:prompt', async (_, { message, images }) => {
    await agentService.prompt(message, images)
  }),

  abort: ipcMain.handle('e1:abort', async () => {
    await agentService.abort()
  }),

  getState: ipcMain.handle('e1:getState', async () => {
    return agentService.getState()
  }),

  // Events stream from agent to renderer
  // (handled via adapter bridge, not request/response)
}
```

### 4.2 Event Forwarding via Adapter

Agent events are forwarded through the existing adapter bridge:

```typescript
// In Employee1AgentService.setupEventForwarding()
this.session!.subscribe((event) => {
  // Use existing specai adapter broadcast
  bridge.emit('e1:event', event)
})
```

The renderer listens:

```typescript
// In renderer API layer
ipcBridge.on('e1:event', (event: AgentEvent) => {
  // Route to conversation store
  conversationStore.dispatch(event)
})
```

## 5. WebUI Integration

The existing specai web-host (`packages/web-host/src/index.ts`) provides:

- Static file serving (UI assets)
- WebSocket server (real-time updates)
- Reverse proxy to backend API

Employee #1 adds an agent API endpoint:

```typescript
// web-host handles API routes:
server.get('/api/e1/health', (req, res) => {
  res.json({ status: agentService.getState() })
})

server.post('/api/e1/prompt', async (req, res) => {
  const events: AgentEvent[] = []
  await agentService.prompt(req.body.message)
  res.json({ events })
})
```

## 6. Channel Integration

specai's channel plugins work by connecting through the backend API.
Employee #1 exposes agent capabilities directly to the channel manager:

```typescript
// Existing channel flow:
// Incoming message → Channel Plugin → Backend API → Agent → Response → Backend → Channel Plugin

// Employee #1 simplifies:
// Incoming message → Channel Plugin → Employee1AgentService.prompt() → Response → Channel Plugin
```

No backend API layer needed — channels call the agent service directly in-process.

## 7. Modified Source Files Summary

| File in specai | Modification |
|----------------|-------------|
| `src/common/types/agent/detectedAgent.ts` | Add `'employee1'` to kind union |
| `src/common/types/agent/agentModes.ts` | Add `employee1` mode config |
| `src/common/adapter/ipcBridge.ts` | Add `e1:*` IPC channel handlers |
| `src/common/adapter/main.ts` | Forward agent events via adapter |
| `src/process/bridge/employee1Bridge.ts` | **New file** — Employee #1 bridge |
| `src/process/services/employee1/` | **New directory** — Agent service |
| `src/renderer/utils/model/agentLogo.ts` | Add `employee1` logo mapping |
| `src/renderer/utils/model/agentTypes.ts` | Add `'employee1'` to AgentType |
| `src/renderer/pages/guid/hooks/agentSelectionUtils.ts` | Add employee1 config handling |
| `src/renderer/pages/guid/hooks/useGuidAgentSelection.ts` | Change fallback from 'aionrs' to 'employee1' |
| `src/renderer/components/agent/AgentSetupCard.tsx` | Ensure employee1 is always listed |
| `packages/web-host/src/index.ts` | Add Employee #1 API endpoints |
