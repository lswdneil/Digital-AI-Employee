/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Feishu / Lark channel plugin.
 *
 * Connection model (aligned with DeepSeek-GUI's feishu-transport-adapter):
 * uses @larksuiteoapi/node-sdk `createLarkChannel` with the **WebSocket
 * long-connection transport** (`transport: 'websocket'`) — the official
 * pattern that needs NO public callback URL (the SDK maintains the
 * connection and Feishu pushes events over it). The previous webhook-based
 * implementation (local HTTP server + EventDispatcher) was unusable: Feishu
 * requires a publicly reachable HTTPS callback URL, which a desktop app
 * cannot provide.
 *
 * - policy.dmMode = 'pair': unauthorized users trigger the pairing flow
 *   (code -> frontend approve), matching the existing Employee #1 UX.
 * - Group chats are supported: requireMention ensures the bot only replies
 *   when @mentioned (or @all with respondToMentionAll).
 * - Replies reference the original message (replyTo) so group context stays
 *   coherent.
 * - Bot self-messages are filtered to avoid self-reply loops.
 */

import { randomUUID, randomInt } from 'node:crypto'
import type { ChannelPlugin, ChannelMessage, ChannelConfig } from './channel-plugin'
import { appendChannelMessage, persistChannelPluginConfig } from '../routes/channels'

// ---------------------------------------------------------------------------
// Lark SDK – createLarkChannel (WebSocket long-connection transport)
// ---------------------------------------------------------------------------
import { createLarkChannel, Domain, LoggerLevel, type LarkChannel as LarkSdkChannel, type NormalizedMessage } from '@larksuiteoapi/node-sdk'


/** Extract a safe error message from an unknown catch value. */
function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Pending pairing request stored in memory. */
interface PendingPairing {
  code: string
  platformUserId: string
  platformType: string
  display_name?: string
  requestedAt: number
  expiresAt: number
}

/** Authorized user stored in memory. */
interface AuthorizedUser {
  id: string
  platformUserId: string
  platformType: string
  display_name?: string
  authorizedAt: number
  lastActive?: number
  session_id?: string
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Generate a cryptographically-secure 6-char pairing code (not Math.random —
 * the code grants agent workspace access, so it must not be predictable).
 */
function generatePairingCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const codeArr: string[] = []
  for (let i = 0; i < 6; i++) {
    codeArr.push(chars.charAt(randomInt(0, chars.length)))
  }
  return codeArr.join('')
}

// ---------------------------------------------------------------------------
// LarkChannel
// ---------------------------------------------------------------------------

export class LarkChannel implements ChannelPlugin {
  readonly id = 'lark'
  readonly name = '飞书/Lark'
  readonly platform = 'lark'

  // Config
  private appId = ''
  private appSecret = ''
  private domain: 'feishu' | 'lark' = 'feishu'
  private config: ChannelConfig = { enabled: false }

  // State
  private running = false
  private bridge: LarkSdkChannel | null = null
  private unsubscribeMessage: (() => void) | null = null
  private unsubscribeError: (() => void) | null = null
  private unsubscribeReject: (() => void) | null = null
  private unsubscribeReconnecting: (() => void) | null = null
  private unsubscribeReconnected: (() => void) | null = null
  /** In-flight start() promise (dedupes concurrent starts). */
  private startPromise: Promise<void> | null = null
  /** Incremented by stop() to invalidate an in-flight connect (stale-gen guard). */
  private generation = 0
  /** For frontend diagnostics: connected / reconnecting / stopped. */
  private connectionState: 'connected' | 'reconnecting' | 'stopped' = 'stopped'

  /** Callback set by the consumer (agent-service) to process incoming messages. */
  private messageHandler: ((msg: ChannelMessage) => Promise<string>) | null = null

  /** Callbacks for frontend communication (pairing requests, user authorization). */
  public onPairingRequested: ((req: {
    code: string
    platformUserId: string
    platformType: string
    display_name?: string
    requestedAt: number
    expiresAt: number
  }) => void) | null = null

  public onUserAuthorized: ((user: {
    id: string
    platformUserId: string
    platformType: string
    display_name?: string
    authorizedAt: number
  }) => void) | null = null

  // In-memory stores
  private pendingPairings: Map<string, PendingPairing> = new Map()
  private authorizedUsers: Map<string, AuthorizedUser> = new Map()

  /** Last pairing-request time per open_id — rate-limits pairing spam. */
  private lastPairingRequestAt: Map<string, number> = new Map()
  /** Min interval between pairing requests from the same user (5 min). */
  private readonly PAIRING_RATE_LIMIT_MS = 5 * 60 * 1000

  /** Pairing expiration in ms (5 minutes). */
  private readonly PAIRING_TTL_MS = 5 * 60 * 1000

  /** Periodic cleanup interval handle. */
  private cleanupTimer: ReturnType<typeof setInterval> | null = null

  // -----------------------------------------------------------------------
  // ChannelPlugin interface
  // -----------------------------------------------------------------------

  async initialize(config: ChannelConfig): Promise<void> {
    this.config = config

    const creds = (config.credentials || {}) as Record<string, unknown>
    this.appId = String(creds.app_id || '')
    this.appSecret = String(creds.app_secret || '')
    this.domain = String(creds.domain || 'feishu').toLowerCase() === 'lark' ? 'lark' : 'feishu'

    // Load persisted authorized users if provided (top-level OR nested under
    // extra — older configs stored them under extra.authorizedUsers).
    const rawUsers = (config.authorizedUsers as unknown) ??
      ((config.extra as Record<string, unknown> | undefined)?.authorizedUsers as unknown)
    const existingUsers = Array.isArray(rawUsers) ? rawUsers as AuthorizedUser[] : []
    if (Array.isArray(existingUsers)) {
      for (const u of existingUsers) {
        this.authorizedUsers.set(u.platformUserId, {
          id: u.id,
          platformUserId: u.platformUserId,
          platformType: 'lark',
          display_name: u.display_name,
          authorizedAt: u.authorizedAt,
          lastActive: u.lastActive,
          session_id: u.session_id,
        })
      }
    }

    return Promise.resolve()
  }

  async start(): Promise<void> {
    // Guard against concurrent starts creating two WebSocket connections
    // (each would process every message twice). Generation counter lets a
    // stop() invalidate an in-flight connect so the stale connection is
    // discarded the moment it finishes.
    if (this.startPromise) return this.startPromise
    if (!this.appId || !this.appSecret) {
      console.warn('[LarkChannel] No Lark credentials configured (missing appId/appSecret)')
      return
    }

    const generation = ++this.generation
    this.startPromise = (async () => {
      // Build the official WebSocket long-connection channel (same pattern as
      // DeepSeek-GUI's feishu-transport-adapter). dmMode 'pair' keeps the
      // existing pairing UX; requireMention makes the bot respond to group
      // mentions (and @all) without spamming the group.
      const bridge = createLarkChannel({
        appId: this.appId,
        appSecret: this.appSecret,
        domain: this.domain === 'lark' ? Domain.Lark : Domain.Feishu,
        transport: 'websocket',
        source: 'specai-employee1',
        loggerLevel: LoggerLevel.warn,
        policy: {
          dmMode: 'pair',
          requireMention: true,
          respondToMentionAll: true,
        },
      })

      const unsubMessage = bridge.on('message', (message) => {
        // A stale connection (from a stop() that happened mid-connect) must
        // not process or reply to anything.
        if (generation !== this.generation) return
        void this.handleInboundMessage(message)
      })
      const unsubError = bridge.on('error', (error) => {
        console.error('[LarkChannel] bridge error:', error?.message ?? String(error), 'code:', (error as { code?: string })?.code)
      })
      const unsubReject = bridge.on('reject', (evt) => {
        console.warn('[LarkChannel] message rejected by policy:', evt.reason, 'from', evt.senderId)
      })
      // Surface reconnection lifecycle so a permanently dead channel is not
      // reported as "connected" forever (DeepSeek-GUI registers all of these).
      const unsubReconnecting = bridge.on('reconnecting', () => {
        console.warn('[LarkChannel] reconnecting...')
        this.connectionState = 'reconnecting'
      })
      const unsubReconnected = bridge.on('reconnected', () => {
        console.log('[LarkChannel] reconnected')
        this.connectionState = 'connected'
      })

      try {
        await bridge.connect()
      } catch (err) {
        console.error('[LarkChannel] connect failed:', errMsg(err))
        unsubMessage()
        unsubError()
        unsubReject()
        unsubReconnecting()
        unsubReconnected()
        // A stop() raced this connect — keep this.startPromise cleared but do
        // not mark running.
        return
      }
      // A stop() happened while we were connecting — tear the new bridge down.
      if (generation !== this.generation) {
        await bridge.disconnect().catch(() => undefined)
        unsubMessage()
        unsubError()
        unsubReject()
        unsubReconnecting()
        unsubReconnected()
        return
      }

      this.bridge = bridge
      this.unsubscribeMessage = unsubMessage
      this.unsubscribeError = unsubError
      this.unsubscribeReject = unsubReject
      this.unsubscribeReconnecting = unsubReconnecting
      this.unsubscribeReconnected = unsubReconnected
      this.running = true
      this.connectionState = 'connected'

      // Start periodic cleanup of expired pairings
      this.cleanupTimer = setInterval(() => this.cleanupExpiredPairings(), 60_000)

      console.log('[LarkChannel] Started (WebSocket long-connection)')
    })().finally(() => {
      this.startPromise = null
    })

    return this.startPromise
  }

  async stop(): Promise<void> {
    // Invalidate any in-flight start so its connection is discarded on
    // completion instead of being kept (prevents zombie connections).
    this.generation++
    this.running = false
    this.connectionState = 'stopped'

    // Stop cleanup timer
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer)
      this.cleanupTimer = null
    }

    // Disconnect the long-connection bridge
    if (this.bridge) {
      try {
        await this.bridge.disconnect()
      } catch (err) {
        console.warn('[LarkChannel] disconnect error:', errMsg(err))
      }
      this.bridge = null
    }
    this.unsubscribeMessage?.()
    this.unsubscribeMessage = null
    this.unsubscribeError?.()
    this.unsubscribeError = null
    this.unsubscribeReject?.()
    this.unsubscribeReject = null
    this.unsubscribeReconnecting?.()
    this.unsubscribeReconnecting = null
    this.unsubscribeReconnected?.()
    this.unsubscribeReconnected = null

    console.log('[LarkChannel] Stopped')
  }

  isRunning(): boolean {
    return this.running
  }

  /** Connection lifecycle state for diagnostics (connected / reconnecting / stopped). */
  getConnectionState(): 'connected' | 'reconnecting' | 'stopped' {
    return this.connectionState
  }

  /**
   * Credential signature used by applyConfig to detect runtime credential
   * changes (app_id/app_secret/domain) so the channel can be rebuilt instead
   * of silently keeping the old connection (DeepSeek-GUI channelKeys).
   */
  getCredentialKey(): string {
    return `${this.appId}|${this.appSecret}|${this.domain}`
  }

  /**
   * Send a text message back to a Lark user/chat.
   * chatId is the Lark chat_id (or open_id for p2p).
   * When `replyTo` is provided the message references the original message;
   * `replyInThread` keeps the reply inside the original thread (group chats).
   * If a replyTo send fails (e.g. the target message was deleted), retries once
   * as a plain message so the user still gets feedback (DeepSeek-GUI pattern).
   */
  async send(chatId: string, text: string, replyTo?: string, replyInThread?: boolean): Promise<void> {
    const bridge = this.bridge
    if (!bridge) throw new Error('[LarkChannel] Bridge not connected')

    const opts = replyTo ? { replyTo, replyInThread: replyInThread ?? false } : {}
    try {
      await bridge.send(chatId, { markdown: text }, opts)
    } catch (err: unknown) {
      // Reply-target failure — degrade to a plain message instead of losing
      // the reply entirely (double-failure with the same dead replyTo).
      if (replyTo) {
        try {
          await bridge.send(chatId, { markdown: text }, {})
          return
        } catch (fallbackErr: unknown) {
          console.error('[LarkChannel] send fallback failed:', errMsg(fallbackErr))
        }
      }
      console.error('[LarkChannel] sendMessage failed:', errMsg(err), 'code:', (err as { code?: string })?.code)
      throw err
    }
  }

  /**
   * Reply to a specific message (thread reply).
   */
  async reply(chatId: string, text: string, messageId?: string): Promise<void> {
    if (messageId) {
      await this.send(chatId, text, messageId, true)
    } else {
      await this.send(chatId, text)
    }
  }

  /**
   * Send an interactive message card.
   */
  async sendCard(chatId: string, cardJson: Record<string, unknown>): Promise<void> {
    const bridge = this.bridge
    if (!bridge) throw new Error('[LarkChannel] Bridge not connected')

    try {
      await bridge.send(chatId, { card: cardJson })
    } catch (err: unknown) {
      console.error('[LarkChannel] sendCard failed:', errMsg(err))
      throw err
    }
  }

  // -----------------------------------------------------------------------
  // Message handler setter
  // -----------------------------------------------------------------------

  setMessageHandler(handler: (msg: ChannelMessage) => Promise<string>): void {
    this.messageHandler = handler
  }

  // -----------------------------------------------------------------------
  // Pairing API (called from the bridge / frontend)
  // -----------------------------------------------------------------------

  /** Get list of pending pairings. */
  getPendingPairings(): PendingPairing[] {
    this.cleanupExpiredPairings()
    return Array.from(this.pendingPairings.values())
  }

  /** Get list of authorized users. */
  getAuthorizedUsers(): AuthorizedUser[] {
    return Array.from(this.authorizedUsers.values())
  }

  /** Approve a pairing code. */
  approvePairing(code: string): AuthorizedUser | null {
    const pairing = this.pendingPairings.get(code)
    if (!pairing) return null

    // Check expiration
    if (Date.now() > pairing.expiresAt) {
      this.pendingPairings.delete(code)
      return null
    }

    const user: AuthorizedUser = {
      id: `lark-${pairing.platformUserId}-${Date.now()}`,
      platformUserId: pairing.platformUserId,
      platformType: 'lark',
      display_name: pairing.display_name,
      authorizedAt: Date.now(),
    }

    this.authorizedUsers.set(pairing.platformUserId, user)
    this.pendingPairings.delete(code)

    // Notify frontend
    if (this.onUserAuthorized) {
      this.onUserAuthorized(user)
    }

    return user
  }

  /** Reject a pairing code. */
  rejectPairing(code: string): boolean {
    return this.pendingPairings.delete(code)
  }

  /** Revoke a previously authorized user. */
  revokeUser(userId: string): boolean {
    for (const [platformUserId, user] of this.authorizedUsers) {
      if (user.id === userId) {
        this.authorizedUsers.delete(platformUserId)
        return true
      }
    }
    return false
  }

  /** Check if a platform user is authorized. */
  isUserAuthorized(platformUserId: string): boolean {
    return this.authorizedUsers.has(platformUserId)
  }

  /**
   * Approve a pending pairing by code, binding the user who typed it back.
   * Only approves when the code exists AND belongs to this sender (a code
   * generated for another openId is rejected — prevents code theft).
   * Returns true when the user became authorized.
   */
  private tryApproveByCode(code: string, openId: string): boolean {
    const pairing = this.pendingPairings.get(code)
    if (!pairing) return false
    if (pairing.platformUserId !== openId) return false
    if (Date.now() > pairing.expiresAt) {
      this.pendingPairings.delete(code)
      return false
    }
    const user: AuthorizedUser = {
      id: `lark-${pairing.platformUserId}-${Date.now()}`,
      platformUserId: pairing.platformUserId,
      platformType: 'lark',
      display_name: pairing.display_name,
      authorizedAt: Date.now(),
    }
    this.authorizedUsers.set(pairing.platformUserId, user)
    this.pendingPairings.delete(code)
    // Persist so the authorization survives an app restart (mirrors the
    // settings-page approve endpoint).
    persistChannelPluginConfig('lark', { authorizedUsers: this.getAuthorizedUsers() })
    if (this.onUserAuthorized) {
      this.onUserAuthorized(user)
    }
    return true
  }

  // -----------------------------------------------------------------------
  // Internal: inbound message handling (NormalizedMessage from the SDK)
  // -----------------------------------------------------------------------

  /**
   * Handle an SDK NormalizedMessage (WebSocket transport). Mirrors the
   * routing in DeepSeek-GUI's feishu-inbound-coordinator:
   * - skip bot self-messages
   * - for group chats, skip unless the bot was mentioned (policy already
   *   enforces this, but guard again)
   * - unauthorized user -> pairing flow
   * - authorized -> forward to the agent handler and send the reply back
   */
  private async handleInboundMessage(message: NormalizedMessage): Promise<void> {
    try {
      // Filter the bot's own messages (self-reply loop guard).
      const botOpenId = this.bridge?.botIdentity?.openId
      if (botOpenId && message.senderId === botOpenId) return

      const openId = message.senderId
      const messageId = message.messageId
      const chatType = message.chatType === 'group' ? 'group' as const : 'p2p' as const
      const chatId = message.chatId
      const mentionedBot = message.mentionedBot
      const mentionAll = message.mentionAll

      // Group chat: only respond when the bot was mentioned.
      if (chatType === 'group' && !mentionedBot && !mentionAll) return

      let text = message.content?.trim() || ''
      // In group chats the normalized content often includes the mention
      // token ("@机器人 ...") — strip the leading mention for the agent.
      if (chatType === 'group') {
        const firstMention = message.mentions?.find((m) => m.isBot)
        if (firstMention) {
          const key = firstMention.key
          if (key && text.startsWith(key)) text = text.slice(key.length).trim()
        }
      }
      // Non-text message (image/file/voice): the SDK normalizes content to ''
      // but keeps resources. Acknowledge instead of silently dropping so the
      // user knows the bot saw it (DeepSeek-GUI replies "Only text supported").
      if (!openId) return
      if (!text) {
        if (this.isUserAuthorized(openId)) {
          const tip = '暂时只支持文字消息哦，请用文字描述你的需求。'
          await this.send(chatId, tip, messageId, Boolean(message.threadId))
        }
        return
      }

      // Persist the inbound message so the desktop channel UI can display it
      // (mirrors weixin-bridge appendChannelMessage behavior).
      appendChannelMessage('lark', {
        id: messageId,
        role: 'user', content: text, timestamp: message.createTime || Date.now(), platform: 'lark',
      })

      // Fetch user display name if we haven't yet
      const displayName = message.senderName || this.authorizedUsers.get(openId)?.display_name

      // Check if user is authorized
      if (!this.isUserAuthorized(openId)) {
        // If the user replies with a pairing code, approve it directly —
        // typing the code back is the intuitive pairing gesture (the desktop
        // settings page Approve button is the other path).
        const codeMatch = /^[A-Z0-9]{6}$/.exec(text)
        const approved = codeMatch ? this.tryApproveByCode(codeMatch[0], openId) : false
        if (approved) {
          const ok = '✅ 配对成功，现在可以开始对话了！'
          await this.send(chatId, ok, messageId)
          appendChannelMessage('lark', {
            id: randomUUID().slice(0, 8),
            role: 'assistant', content: ok, timestamp: Date.now(), platform: 'lark',
          })
          return
        }
        await this.initiatePairing(openId, messageId, displayName)
        return
      }

      // Update user activity
      const authorizedUser = this.authorizedUsers.get(openId)
      if (authorizedUser) {
        authorizedUser.lastActive = Date.now()
      }

      // Forward the message to the agent (reply references the original).
      const channelMsg: ChannelMessage = {
        id: messageId,
        chatId, // chat_id for group, open_id for p2p
        userId: openId,
        text,
        platform: 'lark',
        senderName: displayName,
        chatType,
        mentionedBot,
        mentionAll,
        replyToMessageId: messageId,
        threadId: message.threadId,
        botOpenId: botOpenId || undefined,
      }

      if (this.messageHandler) {
        try {
          const t0 = Date.now()
          console.log('[LarkChannel] forwarding to agent:', text.slice(0, 40))
          const response = await this.messageHandler(channelMsg)
          console.log(`[LarkChannel] agent reply (${Date.now() - t0}ms):`, response ? response.slice(0, 40) : '(empty)')
          if (response) {
            await this.send(chatId, response, messageId, Boolean(message.threadId))
            appendChannelMessage('lark', {
              id: randomUUID().slice(0, 8),
              role: 'assistant', content: response, timestamp: Date.now(), platform: 'lark',
            })
          }
        } catch (err: unknown) {
          // Never leak internal error details (model names, paths, tokens) to
          // an external user — log the detail, send a safe generic message.
          console.error('[LarkChannel] Message handler error:', errMsg(err))
          const safeMsg = '处理出错，请稍后重试。'
          try {
            await this.send(chatId, `❌ ${safeMsg}`)
            appendChannelMessage('lark', {
              id: randomUUID().slice(0, 8),
              role: 'assistant', content: `❌ ${safeMsg}`, timestamp: Date.now(), platform: 'lark',
            })
          } catch { /* ignore secondary send failures */ }
        }
      } else {
        console.warn('[LarkChannel] no messageHandler set — inbound dropped:', text.slice(0, 40))
      }
    } catch (err: unknown) {
      console.error('[LarkChannel] handleInboundMessage error:', errMsg(err))
    }
  }

  /**
   * Initiate pairing for an unauthorized user.
   * Sends a pairing code message to the user and registers the request.
   */
  private async initiatePairing(
    openId: string,
    messageId: string,
    displayName?: string,
  ): Promise<void> {
    // Reuse an unexpired pending code for this user instead of minting a new
    // one every message (which silently invalidated the code the user already
    // saw and broke the reply-with-code flow).
    const existing = [...this.pendingPairings.values()].find(
      (p) => p.platformUserId === openId && Date.now() < p.expiresAt
    )
    const code = existing?.code ?? generatePairingCode()
    const now = Date.now()

    // Rate-limit pairing prompts per user (spam vector: any @bot in a public
    // group triggers a pairing DM — cap it so a stranger can't flood).
    const lastSent = this.lastPairingRequestAt.get(openId) ?? 0
    if (!existing && now - lastSent < this.PAIRING_RATE_LIMIT_MS) {
      console.warn(`[LarkChannel] pairing rate-limited for ${openId.slice(0, 12)}...`)
      return
    }
    this.lastPairingRequestAt.set(openId, now)

    if (!existing) {
      const pending: PendingPairing = {
        code,
        platformUserId: openId,
        platformType: 'lark',
        display_name: displayName || `Lark User (${openId.slice(0, 8)}...)`,
        requestedAt: now,
        expiresAt: now + this.PAIRING_TTL_MS,
      }
      this.pendingPairings.set(code, pending)

      // Notify frontend
      if (this.onPairingRequested) {
        this.onPairingRequested(pending)
      }
    }

    // Send pairing instructions to the user
    const pairingText =
      `🔐 *Pairing Request*\n\n` +
      `Your pairing code: \`${code}\`\n\n` +
      `Please open the desktop app and enter this code to link your Lark account.`

    try {
      await this.send(openId, pairingText, messageId)
    } catch {
      // Fallback to send if reply fails
      await this.send(openId, pairingText)
    }
    appendChannelMessage('lark', {
      id: randomUUID().slice(0, 8),
      role: 'assistant', content: pairingText, timestamp: Date.now(), platform: 'lark',
    })
  }

  /**
   * Remove expired pairing requests.
   */
  private cleanupExpiredPairings(): void {
    const now = Date.now()
    for (const [code, pairing] of this.pendingPairings) {
      if (now > pairing.expiresAt) {
        this.pendingPairings.delete(code)
      }
    }
  }
}
