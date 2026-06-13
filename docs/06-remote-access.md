# 06 — Remote Access & Channels

**Version**: 0.1.0  
**Preceding**: Self-Evolution → Integration Plan  
**Reference Project**: `refer/specai/packages/web-host/`, `refer/nanobot/nanobot/channels/`

---

## 1. Architecture

```
┌───────────────────────────────────────────────────────┐
│               Employee #1 (Desktop)                    │
│                                                        │
│  ┌─────────────────────────────────────────────────┐  │
│  │ Channel Manager (nanobot channels adapted)      │  │
│  │  ┌────────┐ ┌────────┐ ┌────────┐ ┌──────────┐  │  │
│  │  │Telegram│ │  Lark  │ │DingTalk│ │WebSocket │  │  │
│  │  └───┬────┘ └───┬────┘ └───┬────┘ └────┬─────┘  │  │
│  └──────┼──────────┼──────────┼───────────┼─────────┘  │
│         │          │          │           │              │
│  ┌──────▼──────────▼──────────▼───────────▼─────────┐  │
│  │ WebHost (HTTP/WS server, port 8900+)             │  │
│  │  ├─ Static file server (React UI)                │  │
│  │  ├─ WebSocket broadcast                          │  │
│  │  └─ REST API proxy → Agent Core                  │  │
│  └──────────────────────────────────────────────────┘  │
│         │                                               │
│         ▼                                               │
│  ┌─────────────────────────────────────────────────┐  │
│  │ Agent Core (Pi SDK)                             │  │
│  └─────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────┘
```

## 2. WebUI (Browser Remote)

WebUI is the primary remote access method, provided by specai's `web-host` package.

```typescript
// packages/web-host/src/index.ts
import { startWebHost } from '@aionui/web-host'

const handle = await startWebHost({
  app: { version: VERSION, isPackaged, resourcesPath, userDataPath },
  staticDir: path.join(__dirname, '../renderer/dist'),
  port: 8900,
  allowRemote: true,  // LAN + remote access
  backend: {
    kind: 'useExistingBackend',
    port: backendPort,
  },
})
```

### Features:
- Full conversation UI identical to desktop
- Real-time streaming via WebSocket
- File upload/download
- Settings management
- Multi-session support

## 3. Telegram Channel

### Incoming Message Flow:
```
Telegram message → Webhook/HTTP Poll → Channel Plugin
  → deserialize (text, photo, document)
  → route to Agent Core
  → Agent processes (may use tools, take time)
  → Response streamed back
  → Channel Plugin formats (Markdown → Telegram entities)
  → Send reply
```

### Key Operations:
- `/start` → welcome message
- Text chat → normal conversation
- Image messages → vision analysis
- File documents → file processing
- Commands → `/forget`, `/settings`

## 4. WebSocket Channel (Custom Integration)

```typescript
// WebSocket message protocol (JSON)
interface WsMessage {
  type: 'prompt' | 'steer' | 'abort' | 'get_state'
  id: string         // Correlation ID
  payload: {
    message?: string
    images?: string[]  // base64 encoded
    conversation_id?: string
  }
}

interface WsResponse {
  type: 'response' | 'event' | 'error'
  id: string
  payload: {
    content?: string
    event?: AgentEvent
    error?: string
  }
}
```

## 5. Channel Plugin Architecture

Adapted from Nanobot's channel system (`nanobot/nanobot/channels/`):

```typescript
// Base channel interface
interface ChannelPlugin {
  id: string
  name: string
  platform: 'telegram' | 'lark' | 'dingtalk' | 'websocket'

  // Lifecycle
  initialize(config: ChannelConfig): Promise<void>
  start(): Promise<void>
  stop(): Promise<void>

  // Message handling
  onMessage(handler: (msg: ChannelMessage) => Promise<ChannelResponse>): void

  // Send
  send(chatId: string, text: string, options?: SendOptions): Promise<void>
}

interface ChannelMessage {
  id: string
  chatId: string
  userId: string
  text: string
  images?: Buffer[]
  files?: { name: string; data: Buffer }[]
  platform: string
}
```
