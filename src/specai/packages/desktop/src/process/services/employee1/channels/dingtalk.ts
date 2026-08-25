/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * DingTalk (钉钉) Bot channel plugin.
 *
 * Uses the official dingtalk-stream SDK (stream mode) — the enterprise
 * internal application model with Client ID (AppKey) + Client Secret.
 * The SDK maintains a long-lived WebSocket to DingTalk's gateway and pushes
 * robot messages to us; replies are sent back via the per-message
 * sessionWebhook URL (standard DingTalk robot reply flow).
 *
 * Reference implementation pattern: channels/wecom.ts (webhook send +
 * callback receive + pairing + authorized users). The DingTalk wire
 * protocol itself is NOT reimplemented here — dingtalk-stream v2 is the
 * official Node SDK already present in node_modules.
 */

import * as https from 'https'
import type { ChannelPlugin, ChannelMessage, ChannelConfig } from './channel-plugin'

// dingtalk-stream v2 is ESM ("type": "module"). The main bundle is built by
// electron-vite; we import the client class lazily so a missing/unbuildable
// dependency degrades to "not configured" instead of crashing startup.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DingTalkDWClient = any

/** Topic for robot messages (DingTalk Stream mode). */
const TOPIC_ROBOT = '/v1.0/im/bot/messages/get'

/** Pairing code expiry (5 minutes). */
const PAIRING_TTL_MS = 5 * 60 * 1000

/** Periodic cleanup interval for expired pairings (60 seconds). */
const CLEANUP_INTERVAL_MS = 60_000

interface PendingPairing {
  code: string
  platformUserId: string
  platformType: string
  display_name?: string
  requestedAt: number
  expiresAt: number
}

interface AuthorizedUser {
  id: string
  platformUserId: string
  platformType: string
  display_name?: string
  authorizedAt: number
  lastActive?: number
  session_id?: string
}

export class DingTalkChannel implements ChannelPlugin {
  readonly id = 'dingtalk'
  readonly name = 'DingTalk'
  readonly platform = 'dingtalk'

  private clientId = ''
  private clientSecret = ''
  private config: ChannelConfig = { enabled: false }
  private running = false
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private client: DingTalkDWClient | null = null
  private messageHandler: ((msg: ChannelMessage) => Promise<string>) | null = null
  private cleanupTimer: ReturnType<typeof setInterval> | null = null
  private pendingPairings = new Map<string, PendingPairing>()
  private authorizedUsers = new Map<string, AuthorizedUser>()

  // Webhook events forwarded to the frontend (pairing requested / user authorized)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private onPairingRequested: ((pairing: any) => void) | null = null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private onUserAuthorized: ((user: any) => void) | null = null

  async initialize(config: ChannelConfig): Promise<void> {
    this.config = config
    const creds = (config.credentials || {}) as Record<string, unknown>
    this.clientId = String(creds.client_id || creds.appKey || creds.clientId || '')
    this.clientSecret = String(creds.client_secret || creds.appSecret || creds.clientSecret || '')
  }

  async start(): Promise<void> {
    if (this.running) return
    if (!this.clientId || !this.clientSecret) {
      console.warn('[DingTalkChannel] No Client ID/Secret configured')
      return
    }
    this.running = true
    this.cleanupTimer = setInterval(() => this.cleanupExpiredPairings(), CLEANUP_INTERVAL_MS)
    await this.connectStream()
    console.log('[DingTalkChannel] Started')
  }

  async stop(): Promise<void> {
    this.running = false
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer)
      this.cleanupTimer = null
    }
    if (this.client) {
      try { this.client.disconnect?.() } catch { /* ignore */ }
      this.client = null
    }
    console.log('[DingTalkChannel] Stopped')
  }

  isRunning(): boolean {
    return this.running
  }

  setMessageHandler(handler: (msg: ChannelMessage) => Promise<string>): void {
    this.messageHandler = handler
  }

  /**
   * Send a text message back through the DingTalk session webhook (per-message
   * reply channel provided by Stream mode). chatId here is the sessionWebhook.
   */
  async send(chatId: string, text: string): Promise<void> {
    if (!chatId) throw new Error('[DingTalkChannel] No session webhook to reply')
    await this.postWebhook(chatId, text)
  }

  // -----------------------------------------------------------------------
  // Pairing / authorized users (shared flow with Telegram/Lark/WeCom)
  // -----------------------------------------------------------------------

  getPendingPairings(): PendingPairing[] {
    this.cleanupExpiredPairings()
    return Array.from(this.pendingPairings.values())
  }

  getAuthorizedUsers(): AuthorizedUser[] {
    return Array.from(this.authorizedUsers.values())
  }

  approvePairing(code: string): AuthorizedUser | null {
    const pairing = this.pendingPairings.get(code)
    if (!pairing) return null
    if (Date.now() > pairing.expiresAt) {
      this.pendingPairings.delete(code)
      return null
    }
    const user: AuthorizedUser = {
      id: `dingtalk-${pairing.platformUserId}-${Date.now()}`,
      platformUserId: pairing.platformUserId,
      platformType: 'dingtalk',
      display_name: pairing.display_name,
      authorizedAt: Date.now(),
    }
    this.authorizedUsers.set(pairing.platformUserId, user)
    this.pendingPairings.delete(code)
    if (this.onUserAuthorized) this.onUserAuthorized(user)
    return user
  }

  rejectPairing(code: string): boolean {
    return this.pendingPairings.delete(code)
  }

  revokeUser(userId: string): boolean {
    return this.authorizedUsers.delete(userId)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  setPairingListeners(listeners: { onPairingRequested?: (p: any) => void; onUserAuthorized?: (u: any) => void }): void {
    this.onPairingRequested = listeners.onPairingRequested ?? null
    this.onUserAuthorized = listeners.onUserAuthorized ?? null
  }

  // -----------------------------------------------------------------------
  // Internal — DingTalk Stream connection + message handling
  // -----------------------------------------------------------------------

  private async connectStream(): Promise<void> {
    try {
      // Lazy-load the official SDK so startup never hard-fails on it.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = await import('dingtalk-stream')
      const DWClient = mod.DWClient
      if (typeof DWClient !== 'function') throw new Error('dingtalk-stream DWClient unavailable')

      this.client = new DWClient({
        clientId: this.clientId,
        clientSecret: this.clientSecret,
        keepAlive: true,
        subscriptions: [{ type: 'EVENT', topic: TOPIC_ROBOT }],
      } as ConstructorParameters<typeof DWClient>[0])

      this.client.on('message', (msg: { headers?: { topic?: string }; data?: string }) => {
        void this.handleDownstream(msg).catch((err: Error) => {
          console.error('[DingTalkChannel] handleDownstream error:', err.message)
        })
      })
      this.client.on('error', (err: Error) => {
        console.error('[DingTalkChannel] Stream error:', err.message)
      })

      this.client.connect?.()
    } catch (err) {
      console.error('[DingTalkChannel] Stream connect failed:', err)
      this.running = false
    }
  }

  private async handleDownstream(msg: { headers?: { topic?: string }; data?: string }): Promise<void> {
    if (!msg?.data) return
    let payload: {
      conversationId?: string
      senderNick?: string
      senderId?: string
      senderStaffId?: string
      msgtype?: string
      text?: { content?: string }
      sessionWebhook?: string
      isInAtList?: boolean
      chatbotUserId?: string
    }
    try {
      payload = JSON.parse(msg.data)
    } catch {
      return
    }
    if (payload.msgtype !== 'text' || !payload.text?.content) return

    const channelMsg: ChannelMessage = {
      id: `${payload.conversationId}-${Date.now()}`,
      chatId: payload.sessionWebhook || '',
      userId: payload.senderStaffId || payload.senderId || '',
      text: payload.text.content,
      platform: 'dingtalk',
    }

    // Track the user as a pending pairing the first time we see them.
    const uid = channelMsg.userId || payload.senderNick || 'unknown'
    if (!this.authorizedUsers.has(uid)) {
      const code = this.generatePairingCode()
      const pairing: PendingPairing = {
        code,
        platformUserId: uid,
        platformType: 'dingtalk',
        display_name: payload.senderNick,
        requestedAt: Date.now(),
        expiresAt: Date.now() + PAIRING_TTL_MS,
      }
      this.pendingPairings.set(code, pairing)
      if (this.onPairingRequested) this.onPairingRequested(pairing)
    }

    // Route to the agent and reply via the session webhook.
    if (this.messageHandler && channelMsg.chatId) {
      try {
        const reply = await this.messageHandler(channelMsg)
        await this.send(channelMsg.chatId, reply)
      } catch (err) {
        await this.send(channelMsg.chatId, `Error: ${(err as Error).message}`)
      }
    }
  }

  private generatePairingCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    let code = ''
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)]
    return code
  }

  private cleanupExpiredPairings(): void {
    const now = Date.now()
    for (const [code, p] of this.pendingPairings) {
      if (now > p.expiresAt) this.pendingPairings.delete(code)
    }
  }

  private postWebhook(url: string, text: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let u: URL
      try {
        u = new URL(url)
      } catch {
        reject(new Error('[DingTalkChannel] Invalid session webhook'))
        return
      }
      const body = JSON.stringify({
        msgtype: 'text',
        text: { content: text },
        msgId: String(Date.now()),
      })
      const req = https.request(
        {
          hostname: u.hostname,
          path: u.pathname + u.search,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        },
        (res) => {
          let data = ''
          res.on('data', (c) => (data += c))
          res.on('end', () => {
            if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
              resolve()
            } else {
              reject(new Error(`DingTalk reply failed: ${res.statusCode} ${data}`))
            }
          })
        },
      )
      req.on('error', reject)
      req.write(body)
      req.end()
      req.setTimeout(15000, () => { req.destroy(); reject(new Error('Request timeout')) })
    })
  }
}
