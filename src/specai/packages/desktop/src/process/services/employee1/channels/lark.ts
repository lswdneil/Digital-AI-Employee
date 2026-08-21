/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Feishu / Lark channel plugin.
 *
 * Uses @larksuiteoapi/node-sdk to:
 *   - Initialize a Client with appId + appSecret
 *   - Start a local HTTP server to receive Lark event callbacks (webhook mode)
 *   - Verify events (URL verification, encrypt_key decryption, verification_token)
 *   - Receive im.message.receive_v1 events and route them to the agent
 *   - Reply to messages via the Tenant API (client.im.message.create)
 *   - Support pairing flow (unauthorized user → pairing code → frontend approve)
 */

import * as http from 'http'
import * as crypto from 'crypto'
import type { ChannelPlugin, ChannelMessage, ChannelConfig } from './channel-plugin'

// ---------------------------------------------------------------------------
// Lark SDK – the SDK ships as CJS but type defs support named imports
// ---------------------------------------------------------------------------
import { Client, EventDispatcher, AESCipher } from '@larksuiteoapi/node-sdk'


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

/** Lark event types we care about. */
const EVENT_IM_MESSAGE_RECEIVE = 'im.message.receive_v1'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Generate a short alphanumeric pairing code.
 */
function generatePairingCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return code
}

/**
 * Parse the raw HTTP request body as JSON.
 */
function parseBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    let chunks = ''
    req.on('data', (chunk: Buffer) => {
      chunks += chunk.toString()
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(chunks))
      } catch {
        resolve(null)
      }
    })
  })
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
  private encryptKey = ''
  private verificationToken = ''
  private config: ChannelConfig = { enabled: false }
  private webhookPort = 0

  // State
  private running = false
  private server: http.Server | null = null
  private client: InstanceType<typeof Client> | null = null
  private dispatcher: InstanceType<typeof EventDispatcher> | null = null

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

  /** User display names fetched from Lark API, cached by open_id. */
  private userDisplayNames: Map<string, string> = new Map()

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
    this.encryptKey = String(creds.encrypt_key || '')
    this.verificationToken = String(creds.verification_token || '')
    this.webhookPort = Number(config.webhookPort || 0)

    // Initialize Lark client
    if (this.appId && this.appSecret) {
      this.client = new Client({
        appId: this.appId,
        appSecret: this.appSecret,
      })

      // Set up event dispatcher
      this.dispatcher = new EventDispatcher({
        encryptKey: this.encryptKey || undefined,
        verificationToken: this.verificationToken || undefined,
      })

      // Register message receive handler
      this.dispatcher.register({
        [EVENT_IM_MESSAGE_RECEIVE]: async (data: any) => {
          await this.handleMessageReceive(data)
          return undefined
        },
      })
    }

    // Load persisted authorized users if provided
    const existingUsers = config.authorizedUsers as unknown as AuthorizedUser[] | undefined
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
    if (this.running) return
    if (!this.client) {
      console.warn('[LarkChannel] No Lark client configured (missing appId/appSecret)')
      return
    }

    this.running = true

    // Start the local HTTP server for webhook callbacks
    await this.startWebhookServer()

    // Start periodic cleanup of expired pairings
    this.cleanupTimer = setInterval(() => this.cleanupExpiredPairings(), 60_000)

    console.log('[LarkChannel] Started')
  }

  async stop(): Promise<void> {
    this.running = false

    // Stop cleanup timer
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer)
      this.cleanupTimer = null
    }

    // Stop HTTP server
    if (this.server) {
      await new Promise<void>((resolve) => {
        this.server!.close(() => resolve())
        // Force close after 5s
        setTimeout(() => resolve(), 5000)
      })
      this.server = null
    }

    console.log('[LarkChannel] Stopped')
  }

  isRunning(): boolean {
    return this.running
  }

  /**
   * Send a text message back to a Lark user.
   * chatId is the Lark open_id of the recipient.
   */
  async send(chatId: string, text: string): Promise<void> {
    if (!this.client) throw new Error('[LarkChannel] Client not initialized')

    try {
      await this.client.im.message.create({
        params: {
          receive_id_type: 'open_id',
        },
        data: {
          receive_id: chatId,
          msg_type: 'text',
          content: JSON.stringify({ text }),
        },
      })
    } catch (err: unknown) {
      console.error('[LarkChannel] sendMessage failed:', errMsg(err))
      throw err
    }
  }

  /**
   * Reply to a specific message (thread reply).
   */
  async reply(chatId: string, messageId: string, text: string): Promise<void> {
    if (!this.client) throw new Error('[LarkChannel] Client not initialized')

    try {
      await this.client.im.message.reply({
        path: {
          message_id: messageId,
        },
        data: {
          content: JSON.stringify({ text }),
          msg_type: 'text',
        },
      })
    } catch (err: unknown) {
      console.error('[LarkChannel] replyMessage failed:', errMsg(err))
      // Fallback to send (create new message instead of replying)
      await this.send(chatId, text)
    }
  }

  /**
   * Send an interactive message card.
   */
  async sendCard(chatId: string, cardJson: Record<string, unknown>): Promise<void> {
    if (!this.client) throw new Error('[LarkChannel] Client not initialized')

    try {
      await this.client.im.message.create({
        params: {
          receive_id_type: 'open_id',
        },
        data: {
          receive_id: chatId,
          msg_type: 'interactive',
          content: JSON.stringify(cardJson),
        },
      })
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

  // -----------------------------------------------------------------------
  // Internal: Webhook server
  // -----------------------------------------------------------------------

  private async startWebhookServer(): Promise<void> {
    const port = this.webhookPort || 0 // 0 = OS-assigned

    return new Promise<void>((resolve, reject) => {
      this.server = http.createServer(async (req, res) => {
        // Health check endpoint
        if (req.url === '/health' && req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ status: 'ok', plugin: 'lark' }))
          return
        }

        // Lark webhook endpoint
        if (req.url === '/webhook/lark' && req.method === 'POST') {
          await this.handleWebhook(req, res)
          return
        }

        // Fallback
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'Not found' }))
      })

      this.server.listen(port, () => {
        const addr = this.server!.address()
        const actualPort = typeof addr === 'object' && addr ? addr.port : port
        console.log(`[LarkChannel] Webhook server listening on port ${actualPort}`)
        resolve()
      })

      this.server.on('error', (err) => {
        console.error('[LarkChannel] Server error:', errMsg(err))
        reject(err)
      })
    })
  }

  /**
   * Handle an incoming webhook request from Lark.
   *
   * Lark sends two types of payloads:
   *   1. URL verification challenge (type: 'url_verification')
   *   2. Event notifications (schema: '2.0', header.event_type, event)
   *
   * If encryptKey is set, the payload body contains { encrypt: '...' }.
   */
  private async handleWebhook(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    // Read raw body
    const body = await parseBody(req)
    if (!body || typeof body !== 'object') {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Invalid request body' }))
      return
    }

    const data = body as Record<string, unknown>

    try {
      // --- Step 1: Decrypt if encrypted ---
      let plainData: Record<string, unknown>
      if (this.encryptKey && data.encrypt) {
        const cipher = new AESCipher(this.encryptKey)
        const decrypted = cipher.decrypt(data.encrypt as string)
        plainData = JSON.parse(decrypted)
      } else {
        plainData = data
      }

      // --- Step 2: URL verification challenge ---
      if (plainData.type === 'url_verification') {
        const challenge = plainData.challenge as string
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ challenge }))
        return
      }

      // --- Step 3: Verify event signature ---
      if (this.verificationToken) {
        const token = this.verificationToken
        const ts = (req.headers['x-lark-request-timestamp'] as string) || ''
        const nonce = (req.headers['x-lark-request-nonce'] as string) || ''
        const sig = (req.headers['x-lark-signature'] as string) || ''
        const rawBodyStr = JSON.stringify(data)

        if (ts && nonce && sig) {
          const computed = crypto
            .createHash('sha256')
            .update(ts + nonce + token + rawBodyStr)
            .digest('hex')

          if (computed !== sig) {
            console.warn('[LarkChannel] Event signature verification failed')
            res.writeHead(403, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'Signature verification failed' }))
            return
          }
        }
      }

      // --- Step 4: Extract event info (v2.0 schema) ---
      const eventType: string | undefined =
        (plainData.header as Record<string, unknown> | undefined)?.event_type as string

      if (!eventType) {
        // Unknown event format, acknowledge
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({}))
        return
      }

      // --- Step 5: Dispatch to handler ---
      // Build the structure the EventDispatcher expects
      const dispatchData = {
        ...plainData,
        headers: {
          'x-lark-request-timestamp': req.headers['x-lark-request-timestamp'],
          'x-lark-request-nonce': req.headers['x-lark-request-nonce'],
          'x-lark-signature': req.headers['x-lark-signature'],
        },
      }

      if (this.dispatcher) {
        await this.dispatcher.invoke(dispatchData, { needCheck: false })
      }

      // Always acknowledge the event so Lark doesn't retry
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({}))
    } catch (err: unknown) {
      console.error('[LarkChannel] Webhook handler error:', errMsg(err))
      // Always respond with 200 to prevent Lark from retrying endlessly
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({}))
    }
  }

  // -----------------------------------------------------------------------
  // Internal: Message handling
  // -----------------------------------------------------------------------

  /**
   * Handle an im.message.receive_v1 event.
   *
   * The event payload structure (v2.0):
   * {
   *   schema: '2.0',
   *   header: { event_id, event_type: 'im.message.receive_v1', ... },
   *   event: {
   *     sender: { sender_id: { union_id, user_id, open_id }, sender_type },
   *     message: {
   *       message_id, root_id, parent_id,
   *       chat_type, chat_id,
   *       msg_type, content,
   *       ...
   *     }
   *   }
   * }
   */
  private async handleMessageReceive(data: any): Promise<void> {
    try {
      // Extract event payload
      const event = data.event || data
      const sender = event.sender || {}
      const message = event.message || {}

      const openId: string =
        sender.sender_id?.open_id ||
        sender.sender_id?.user_id ||
        ''

      const messageId: string = message.message_id || ''
      const chatType: string = message.chat_type || ''
      const msgType: string = message.msg_type || 'text'
      const rawContent: string = message.content || '{}'

      // Extract text content
      let text = ''
      if (msgType === 'text') {
        try {
          const parsed = JSON.parse(rawContent)
          text = parsed.text || ''
        } catch {
          text = rawContent
        }
      } else if (msgType === 'post') {
        // Rich text post - extract plain text approximation
        try {
          const parsed = JSON.parse(rawContent)
          text = this.extractPostText(parsed)
        } catch {
          text = `[${msgType} message]`
        }
      } else {
        text = `[${msgType} message]`
      }

      if (!openId || !text) {
        return
      }

      // Skip group/chat messages unless it's a mention to the bot
      // For now, only handle p2p (personal) chat messages
      if (chatType !== 'p2p') {
        return
      }

      // Fetch user display name if we haven't yet
      if (!this.userDisplayNames.has(openId)) {
        this.fetchUserDisplayName(openId).catch(() => {})
      }

      const displayName = this.userDisplayNames.get(openId)

      // Check if user is authorized
      if (!this.isUserAuthorized(openId)) {
        // Unauthorized user – initiate pairing
        await this.initiatePairing(openId, messageId, displayName)
        return
      }

      // Update user activity
      const authorizedUser = this.authorizedUsers.get(openId)
      if (authorizedUser) {
        authorizedUser.lastActive = Date.now()
      }

      // Forward the message to the agent
      const channelMsg: ChannelMessage = {
        id: messageId,
        chatId: openId, // Use open_id as chatId for sending replies
        userId: openId,
        text,
        platform: 'lark',
      }

      if (this.messageHandler) {
        try {
          const response = await this.messageHandler(channelMsg)

          // Send the response back to the user
          await this.send(openId, response)
        } catch (err: unknown) {
          console.error('[LarkChannel] Message handler error:', errMsg(err))
          await this.send(openId, `❌ Error: ${errMsg(err)}`)
        }
      }
    } catch (err: unknown) {
      console.error('[LarkChannel] handleMessageReceive error:', errMsg(err))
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
    // Generate pairing code
    const code = generatePairingCode()
    const now = Date.now()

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

    // Send pairing instructions to the user
    const pairingText =
      `🔐 *Pairing Request*\n\n` +
      `Your pairing code: \`${code}\`\n\n` +
      `Please open the desktop app and enter this code to link your Lark account.`

    try {
      await this.reply(openId, messageId, pairingText)
    } catch {
      // Fallback to send if reply fails
      await this.send(openId, pairingText)
    }
  }

  /**
   * Extract plain text from a Lark post (rich text) message.
   */
  private extractPostText(post: any): string {
    try {
      const content = post?.content || post
      const paragraphs: string[] = []

      if (Array.isArray(content)) {
        for (const paragraph of content) {
          if (Array.isArray(paragraph)) {
            for (const element of paragraph) {
              if (element?.tag === 'text' && element.text) {
                paragraphs.push(element.text)
              } else if (element?.tag === 'a' && element.text) {
                paragraphs.push(element.text)
              } else if (element?.tag === 'at' && element.text) {
                paragraphs.push(`@${element.text}`)
              }
            }
          }
        }
      }

      return paragraphs.join(' ').trim()
    } catch {
      return '[rich text]'
    }
  }

  /**
   * Fetch a user's display name from the Lark API using batch query.
   */
  private async fetchUserDisplayName(openId: string): Promise<string | undefined> {
    if (!this.client) return undefined

    try {
      const resp = await this.client.contact.user.batch({
        params: {
          user_ids: [openId],
          user_id_type: 'open_id',
          department_id_type: 'open_department_id',
        },
      })

      const items = (resp?.data?.items as unknown as Array<{ name?: string }> | undefined)
      if (Array.isArray(items) && items.length > 0 && items[0].name) {
        const name = items[0].name
        this.userDisplayNames.set(openId, name)
        return name
      }
    } catch (err: unknown) {
      // Silently fail – display name is a nice-to-have
      console.debug('[LarkChannel] Failed to fetch user display name:', errMsg(err))
    }

    return undefined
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
