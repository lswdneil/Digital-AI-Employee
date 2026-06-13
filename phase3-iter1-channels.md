## Phase 3 Iteration 1: Channel Plugin 架构 + Telegram 通道

CREATE `packages/desktop/src/process/services/employee1/channels/channel-plugin.ts` — 通道插件接口 + ChannelManager
CREATE `packages/desktop/src/process/services/employee1/channels/telegram.ts` — Telegram 通道插件
MODIFY `packages/desktop/src/process/services/employee1/server.ts` — 添加 WS 消息协议路由
MODIFY `packages/desktop/src/process/bridge/employee1Bridge.ts` — 添加 channel IPC handlers
MODIFY `packages/desktop/src/index.ts` — 启动时初始化 Employee #1 channels

---

### 1. `channels/channel-plugin.ts` — 接口 + 管理器

```typescript
/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Channel plugin interface for Employee #1.
 * Allows adding external communication channels (Telegram, Lark, etc.)
 * that route messages to the agent core and deliver responses back.
 */

export interface ChannelMessage {
  id: string
  chatId: string
  userId: string
  text: string
  images?: string[]  // base64 or URLs
  files?: Array<{ name: string; data: string }>  // base64 encoded
  platform: string
}

export interface ChannelConfig {
  enabled: boolean
  [key: string]: unknown
}

export interface ChannelPlugin {
  readonly id: string
  readonly name: string
  readonly platform: string

  initialize(config: ChannelConfig): Promise<void>
  start(): Promise<void>
  stop(): Promise<void>
  send(chatId: string, text: string): Promise<void>
  isRunning(): boolean
}

export type MessageHandler = (msg: ChannelMessage) => Promise<string>

export class ChannelManager {
  private plugins: Map<string, ChannelPlugin> = new Map()
  private _onMessage: MessageHandler | null = null

  register(plugin: ChannelPlugin): void {
    this.plugins.set(plugin.id, plugin)
  }

  unregister(id: string): void {
    const plugin = this.plugins.get(id)
    if (plugin) {
      plugin.stop().catch(() => {})
      this.plugins.delete(id)
    }
  }

  /** Set the handler that processes incoming messages. */
  onMessage(handler: MessageHandler): void {
    this._onMessage = handler
  }

  /** Route an incoming message to the agent handler. */
  async routeMessage(msg: ChannelMessage): Promise<string> {
    if (!this._onMessage) return '(no handler registered)'
    return this._onMessage(msg)
  }

  /** Start all registered plugins. */
  async startAll(): Promise<void> {
    for (const [, plugin] of this.plugins) {
      await plugin.start()
    }
  }

  /** Stop all registered plugins. */
  async stopAll(): Promise<void> {
    for (const [, plugin] of this.plugins) {
      await plugin.stop()
    }
  }

  /** Get list of all registered plugin statuses. */
  getStatuses(): Array<{ id: string; name: string; platform: string; running: boolean }> {
    return Array.from(this.plugins.values()).map((p) => ({
      id: p.id,
      name: p.name,
      platform: p.platform,
      running: p.isRunning(),
    }))
  }

  getPlugin(id: string): ChannelPlugin | undefined {
    return this.plugins.get(id)
  }
}
```

### 2. `channels/telegram.ts` — Telegram 通道

Simple polling-based Telegram bot using a lightweight HTTP polling approach (no external npm dep needed — use the built-in `http`/`https` module).

```typescript
/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

import * as https from 'https'
import { ChannelPlugin, ChannelMessage, ChannelConfig } from './channel-plugin'

const TG_API = 'https://api.telegram.org/bot'

interface TgUpdate {
  update_id: number
  message?: {
    message_id: number
    chat: { id: number; type: string }
    from?: { id: number; first_name?: string }
    text?: string
    photo?: Array<{ file_id: string }>
    document?: { file_id: string; file_name?: string }
  }
}

interface TgResponse {
  ok: boolean
  result?: TgUpdate[]
}

export class TelegramChannel implements ChannelPlugin {
  readonly id = 'telegram'
  readonly name = 'Telegram'
  readonly platform = 'telegram'

  private token = ''
  private config: ChannelConfig = { enabled: false }
  private running = false
  private pollTimer: ReturnType<typeof setTimeout> | null = null
  private lastUpdateId = 0
  private messageHandler: ((msg: ChannelMessage) => Promise<string>) | null = null

  initialize(config: ChannelConfig): Promise<void> {
    this.config = config
    this.token = (config as any).botToken || ''
    if (this.token) {
      this.lastUpdateId = 0
    }
    return Promise.resolve()
  }

  async start(): Promise<void> {
    if (this.running) return
    if (!this.token) {
      console.warn('[TelegramChannel] No bot token configured')
      return
    }
    this.running = true
    this.startPolling()
    console.log('[TelegramChannel] Started')
  }

  stop(): Promise<void> {
    this.running = false
    if (this.pollTimer) {
      clearTimeout(this.pollTimer)
      this.pollTimer = null
    }
    console.log('[TelegramChannel] Stopped')
    return Promise.resolve()
  }

  isRunning(): boolean {
    return this.running
  }

  setMessageHandler(handler: (msg: ChannelMessage) => Promise<string>): void {
    this.messageHandler = handler
  }

  async send(chatId: string, text: string): Promise<void> {
    const url = `${TG_API}${this.token}/sendMessage`
    const body = JSON.stringify({ chat_id: chatId, text, parse_mode: 'Markdown' })
    await this.apiPost(url, body)
  }

  // ---------------------------------------------------------------------------
  // Internal
  // ---------------------------------------------------------------------------

  private startPolling(): void {
    if (!this.running) return

    this.pollUpdates()
      .catch((err) => console.warn('[TelegramChannel] Poll error:', err.message))
      .finally(() => {
        if (this.running) {
          this.pollTimer = setTimeout(() => this.startPolling(), 2000)
        }
      })
  }

  private async pollUpdates(): Promise<void> {
    if (!this.token) return

    const url = `${TG_API}${this.token}/getUpdates?timeout=10&offset=${this.lastUpdateId + 1}`
    const data = await this.apiGet(url)
    if (!data?.ok) return

    for (const update of (data.result || []) as TgUpdate[]) {
      if (update.update_id >= this.lastUpdateId) {
        this.lastUpdateId = update.update_id
      }
      const msg = update.message
      if (!msg || !msg.text) continue

      // Skip group chats unless explicitly allowed
      if (msg.chat.type !== 'private') continue

      const channelMsg: ChannelMessage = {
        id: String(msg.message_id),
        chatId: String(msg.chat.id),
        userId: String(msg.from?.id ?? ''),
        text: msg.text,
        platform: 'telegram',
      }

      // Process via message handler
      if (this.messageHandler) {
        try {
          const response = await this.messageHandler(channelMsg)
          await this.send(channelMsg.chatId, response)
        } catch (err: any) {
          await this.send(channelMsg.chatId, `Error: ${err.message}`)
        }
      }
    }
  }

  private apiGet(url: string): Promise<TgResponse> {
    return new Promise((resolve, reject) => {
      https.get(url, (res) => {
        let data = ''
        res.on('data', (chunk) => (data += chunk))
        res.on('end', () => {
          try {
            resolve(JSON.parse(data))
          } catch {
            resolve({ ok: false })
          }
        })
      }).on('error', reject)
    })
  }

  private apiPost(url: string, body: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const u = new URL(url)
      const req = https.request(
        { hostname: u.hostname, path: u.pathname + u.search, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
        (res) => {
          let data = ''
          res.on('data', (chunk) => (data += chunk))
          res.on('end', () => resolve())
        }
      )
      req.on('error', reject)
      req.write(body)
      req.end()
    })
  }
}
```

### 3. `server.ts` — 添加 WS 消息协议路由

In `startEmployee1Server()`, modify the WebSocket message handler. After receiving a connection, handle structured messages:

Add this handler INSIDE the existing WebSocket `connection` event:

```typescript
ws.on('message', (raw) => {
  try {
    const msg = JSON.parse(raw.toString())
    if (msg.type === 'prompt' && msg.payload?.message) {
      // Normal user prompt via WS
      agentService.prompt(msg.payload.message).catch((err) => {
        ws.send(JSON.stringify({ type: 'error', id: msg.id || '0', payload: { error: err.message } }))
      })
      ws.send(JSON.stringify({ type: 'ack', id: msg.id || '0', payload: { status: 'processing' } }))
    } else if (msg.type === 'team' && msg.payload?.task) {
      // Team task via WS
      agentService.executeTeamTask(msg.payload.task).then((result) => {
        ws.send(JSON.stringify({ type: 'team_result', id: msg.id || '0', payload: { result } }))
      }).catch((err) => {
        ws.send(JSON.stringify({ type: 'error', id: msg.id || '0', payload: { error: err.message } }))
      })
    } else if (msg.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', id: msg.id || '0', payload: {} }))
    }
  } catch {
    // Not JSON — ignore
  }
})
```

### 4. `agent-service.ts` — 添加 channel manager

Add import and field to `Employee1AgentService`:
```typescript
import { ChannelManager } from './channels/channel-plugin'
import { TelegramChannel } from './channels/telegram'
```

Add field:
```typescript
channelManager: ChannelManager = new ChannelManager()
```

Add method after `dispose()`:
```typescript
  /** Initialize channel plugins. Called after session is ready. */
  async initChannels(config?: { telegramBotToken?: string }): Promise<void> {
    if (config?.telegramBotToken) {
      const tg = new TelegramChannel()
      tg.setMessageHandler(async (msg) => {
        // Route to self — send a prompt and return the response
        try {
          let response = ''
          this.session?.subscribe((evt) => {
            // Collect events; use last text event as response
          })
          await this.prompt(msg.text)
          // Wait briefly for response
          await new Promise((r) => setTimeout(r, 2000))
          return 'Processing your request... Check the desktop app for full response.'
        } catch (err: any) {
          return `Error: ${err.message}`
        }
      })
      await tg.initialize({ enabled: true, botToken: config.telegramBotToken })
      this.channelManager.register(tg)
      await this.channelManager.startAll()
    }
  }
```

Actually, the Telegram channel handler is complex because we need to collect the streaming response. Let me simplify — the onMessage handler will be set externally by the service layer, and Telegram just bridges.

Let me simplify the `agent-service.ts` changes:

```typescript
// Add inside Employee1AgentService class
channelManager: ChannelManager = new ChannelManager()

async initChannels(config?: { telegramBotToken?: string }): Promise<void> {
  if (config?.telegramBotToken) {
    const { TelegramChannel } = await import('./channels/telegram')
    const tg = new TelegramChannel()
    tg.setMessageHandler(async (msg) => {
      // Route Telegram messages to agent prompt
      // For simplicity, acknowledge receipt — full response is in desktop app
      await this.prompt(msg.text)
      return `✅ Received your message. Full response is available in the desktop app.`
    })
    await tg.initialize({ enabled: true, botToken: config.telegramBotToken })
    this.channelManager.register(tg)
    await this.channelManager.startAll()
  }
}
```

### 5. `employee1Bridge.ts` — 添加 channel IPC handlers

Add to the `e1` export object:
```typescript
getChannels: bridge.buildProvider<Array<{ id: string; name: string; platform: string; running: boolean }>, void>('e1:getChannels'),
```

Add to `initEmployee1Bridge()`:
```typescript
e1.getChannels.provider(async () => {
  return agentService.channelManager.getStatuses()
})
```

### 6. Files to create/modify:
CREATE: `packages/desktop/src/process/services/employee1/channels/channel-plugin.ts`
CREATE: `packages/desktop/src/process/services/employee1/channels/telegram.ts`  
MODIFY: `packages/desktop/src/process/services/employee1/agent-service.ts`
MODIFY: `packages/desktop/src/process/services/employee1/server.ts`
MODIFY: `packages/desktop/src/process/bridge/employee1Bridge.ts`

### Verification
```
cd src/specai && bunx tsc --noEmit
```
Must pass with zero errors.
