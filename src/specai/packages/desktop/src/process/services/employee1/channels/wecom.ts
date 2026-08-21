/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * WeCom (企业微信/WeChat Work) Bot channel plugin.
 *
 * Uses the standard WeCom Bot Webhook API to send messages and a local HTTP
 * server to receive @mentioned bot messages via callback.
 *
 * Sending:
 *   POST https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=KEY
 *   Body: { "msgtype": "markdown", "markdown": { "content": "..." } }
 *
 * Receiving:
 *   The plugin starts a local HTTP server on a configurable port. WeCom is
 *   configured in the admin console to push @mentioned messages to this URL.
 *   Supports both JSON and XML callback payloads.
 */

import * as http from 'http'
import * as https from 'https'
import * as crypto from 'crypto'
import * as querystring from 'querystring'
import type { ChannelPlugin, ChannelMessage, ChannelConfig } from './channel-plugin'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Base URL for the WeCom Bot Webhook send API. */
const WECOM_BOT_API = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key='

/** Pairing code expiry (5 minutes). */
const PAIRING_TTL_MS = 5 * 60 * 1000

/** Periodic cleanup interval for expired pairings (60 seconds). */
const CLEANUP_INTERVAL_MS = 60_000

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Parsed WeCom callback message (JSON format). */
interface WeComCallbackJson {
  WebhookKey?: string
  webhook_key?: string
  MsgType?: string
  msg_type?: string
  Text?: {
    Content?: string
    MentionedList?: string[]
  }
  text?: {
    content?: string
    mentioned_list?: string[]
  }
}

/** Parsed WeCom callback message (XML format). */
interface WeComCallbackXml {
  ToUserName: string
  FromUserName: string
  CreateTime: string
  MsgType: string
  Content: string
  MsgId: string
  AgentID?: string
}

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
 * Generate a short alphanumeric pairing code (6 chars, unambiguous chars).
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
 * Read the raw body from an HTTP request as a string.
 */
function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')))
  })
}

/**
 * Attempt to parse a string as XML and extract known fields.
 * Returns null if the string isn't valid XML or doesn't have WeCom fields.
 *
 * WeCom callback XML format:
 * <xml>
 *   <ToUserName><![CDATA[toUser]]></ToUserName>
 *   <FromUserName><![CDATA[fromUser]]></FromUserName>
 *   <CreateTime>12345678</CreateTime>
 *   <MsgType><![CDATA[text]]></MsgType>
 *   <Content><![CDATA[@bot hello]]></Content>
 *   <MsgId>1234567890123456</MsgId>
 *   <AgentID>1000004</AgentID>
 * </xml>
 */
function parseXmlCallback(xml: string): WeComCallbackXml | null {
  try {
    const extract = (tag: string): string => {
      // Match both CDATA and plain text: <tag>value</tag> or <tag><![CDATA[value]]></tag>
      const cdataMatch = xml.match(new RegExp(`<${tag}>\\s*<!\\[CDATA\\[(.*?)\\]\\]>\\s*<\\/${tag}>`))
      if (cdataMatch) return cdataMatch[1]
      const plainMatch = xml.match(new RegExp(`<${tag}>([^<]*)<\\/${tag}>`))
      return plainMatch ? plainMatch[1] : ''
    }

    const toUser = extract('ToUserName')
    const fromUser = extract('FromUserName')
    const createTime = extract('CreateTime')
    const msgType = extract('MsgType')
    const content = extract('Content')
    const msgId = extract('MsgId')

    // Must have at least the core fields to be a valid WeCom callback
    if (!fromUser || !msgId) return null

    return {
      ToUserName: toUser,
      FromUserName: fromUser,
      CreateTime: createTime,
      MsgType: msgType || 'text',
      Content: content,
      MsgId: msgId,
      AgentID: extract('AgentID'),
    }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// WeComChannel
// ---------------------------------------------------------------------------

export class WeComChannel implements ChannelPlugin {
  readonly id = 'wecom'
  readonly name = '企业微信/WeCom'
  readonly platform = 'wecom'

  // -----------------------------------------------------------------------
  // Configuration
  // -----------------------------------------------------------------------

  private webhookUrl = ''
  private webhookKey = ''
  private config: ChannelConfig = { enabled: false }
  private callbackPort = 0

  // -----------------------------------------------------------------------
  // State
  // -----------------------------------------------------------------------

  private running = false
  private server: http.Server | null = null

  /** Callback set by the consumer to process incoming messages. */
  private messageHandler: ((msg: ChannelMessage) => Promise<string>) | null = null

  /** In-memory stores for pairing flow. */
  private pendingPairings: Map<string, PendingPairing> = new Map()
  private authorizedUsers: Map<string, AuthorizedUser> = new Map()
  private cleanupTimer: ReturnType<typeof setInterval> | null = null

  // -----------------------------------------------------------------------
  // Frontend-facing callbacks
  // -----------------------------------------------------------------------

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

  // -----------------------------------------------------------------------
  // ChannelPlugin interface
  // -----------------------------------------------------------------------

  async initialize(config: ChannelConfig): Promise<void> {
    this.config = config

    this.webhookUrl = (config as any).webhook_url || ''
    this.webhookKey = (config as any).webhook_key || ''
    this.callbackPort = (config as any).callback_config?.port || 0

    // If a full webhook_url is given, parse out the key if we don't already have it
    if (!this.webhookKey && this.webhookUrl) {
      const parsed = new URL(this.webhookUrl)
      const key = parsed.searchParams.get('key')
      if (key) {
        this.webhookKey = key
      }
    }

    // Derive webhook URL from key if only the key is given
    if (!this.webhookUrl && this.webhookKey) {
      this.webhookUrl = WECOM_BOT_API + this.webhookKey
    }

    // Load persisted authorized users
    const existingUsers = (config as any).authorizedUsers
    if (Array.isArray(existingUsers)) {
      for (const u of existingUsers) {
        this.authorizedUsers.set(u.platformUserId, {
          id: u.id,
          platformUserId: u.platformUserId,
          platformType: 'wecom',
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

    if (!this.webhookKey && !this.webhookUrl) {
      console.warn('[WeComChannel] No webhook key/URL configured — send will fail')
    }

    this.running = true

    // Start local HTTP server to receive WeCom bot callbacks
    if (this.callbackPort) {
      await this.startCallbackServer()
    }

    // Start periodic cleanup of expired pairings
    this.cleanupTimer = setInterval(
      () => this.cleanupExpiredPairings(),
      CLEANUP_INTERVAL_MS,
    )

    console.log('[WeComChannel] Started')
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

    console.log('[WeComChannel] Stopped')
  }

  isRunning(): boolean {
    return this.running
  }

  /**
   * Send a message back to a WeCom group or user.
   *
   * chatId is ignored for WeCom bot webhooks since the bot sends to the
   * configured group (one webhook = one group). For direct replies, the
   * plugin sends a markdown message via the bot's webhook URL.
   *
   * If the plugin has a callback server configured and received a message
   * with a specific chat/group context, the reply goes to that webhook.
   * Otherwise, it uses the primary webhook URL.
   */
  async send(chatId: string, text: string): Promise<void> {
    const webhookUrl = chatId || this.webhookUrl
    if (!webhookUrl) {
      throw new Error('[WeComChannel] No webhook URL available to send message')
    }

    // Prefer markdown for richer formatting
    const body = JSON.stringify({
      msgtype: 'markdown',
      markdown: {
        content: text,
      },
    })

    await this.apiPost(webhookUrl, body)
  }

  /**
   * Send a plain text message (without markdown formatting).
   */
  async sendText(chatId: string, text: string, mentionedList?: string[]): Promise<void> {
    const webhookUrl = chatId || this.webhookUrl
    if (!webhookUrl) {
      throw new Error('[WeComChannel] No webhook URL available to send message')
    }

    const payload: Record<string, unknown> = {
      msgtype: 'text',
      text: {
        content: text,
      },
    }

    if (mentionedList && mentionedList.length > 0) {
      ;(payload.text as Record<string, unknown>).mentioned_list = mentionedList
    }

    const body = JSON.stringify(payload)
    await this.apiPost(webhookUrl, body)
  }

  /**
   * Send a markdown message via the WeCom bot webhook.
   * Same as send() but explicitly markdown.
   */
  async sendMarkdown(chatId: string, text: string): Promise<void> {
    const webhookUrl = chatId || this.webhookUrl
    if (!webhookUrl) {
      throw new Error('[WeComChannel] No webhook URL available to send message')
    }

    const body = JSON.stringify({
      msgtype: 'markdown',
      markdown: {
        content: text,
      },
    })

    await this.apiPost(webhookUrl, body)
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

  /** Approve a pairing code and create an authorized user. */
  approvePairing(code: string): AuthorizedUser | null {
    const pairing = this.pendingPairings.get(code)
    if (!pairing) return null

    // Check expiration
    if (Date.now() > pairing.expiresAt) {
      this.pendingPairings.delete(code)
      return null
    }

    const user: AuthorizedUser = {
      id: `wecom-${pairing.platformUserId}-${Date.now()}`,
      platformUserId: pairing.platformUserId,
      platformType: 'wecom',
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
  // Internal: Callback server
  // -----------------------------------------------------------------------

  /**
   * Start the local HTTP server that receives WeCom bot callbacks.
   * WeCom will POST @mentioned messages to:
   *   http://<your-public-domain>:<port>/webhook/wecom
   *
   * The server also serves:
   *   GET  /health              – health check
   *   GET  /webhook/wecom       – WeCom URL verification (echostr)
   *   POST /webhook/wecom       – incoming WeCom messages
   */
  private async startCallbackServer(): Promise<void> {
    const port = this.callbackPort

    return new Promise<void>((resolve, reject) => {
      this.server = http.createServer(async (req, res) => {
        try {
          await this.handleRequest(req, res)
        } catch (err: any) {
          console.error('[WeComChannel] Request handler error:', err.message)
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'Internal server error' }))
          }
        }
      })

      this.server.listen(port, () => {
        const addr = this.server!.address()
        const actualPort = typeof addr === 'object' && addr ? addr.port : port
        console.log(`[WeComChannel] Callback server listening on port ${actualPort}`)
        resolve()
      })

      this.server.on('error', (err) => {
        console.error('[WeComChannel] Server error:', err.message)
        reject(err)
      })
    })
  }

  /**
   * Handle an incoming HTTP request on the callback server.
   */
  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const url = req.url || '/'
    const method = req.method || 'GET'

    // Health check
    if (url === '/health' && method === 'GET') {
      this.jsonResponse(res, 200, { status: 'ok', plugin: 'wecom' })
      return
    }

    // WeCom callback endpoint
    if (url.startsWith('/webhook/wecom') || url.startsWith('/callback/wecom')) {
      if (method === 'GET') {
        // WeCom URL verification (echostr check)
        await this.handleVerification(req, res)
      } else if (method === 'POST') {
        await this.handleCallback(req, res)
      } else {
        this.jsonResponse(res, 405, { error: 'Method not allowed' })
      }
      return
    }

    // Fallback
    this.jsonResponse(res, 404, { error: 'Not found' })
  }

  /**
   * Handle WeCom URL verification (echostr).
   * WeCom sends a GET with query params to verify the callback URL.
   *
   * Params: msg_signature, timestamp, nonce, echostr
   * Response: echostr echoed back as plain text
   */
  private async handleVerification(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const params = new URL(req.url!, `http://${req.headers.host || 'localhost'}`).searchParams
    const echostr = params.get('echostr')

    if (echostr) {
      // WeCom URL verification: echo back the echostr
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      res.end(echostr)
    } else {
      // No echostr – just acknowledge
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ status: 'ok' }))
    }
  }

  /**
   * Handle an incoming WeCom bot callback POST.
   *
   * WeCom pushes @mentioned messages in two possible formats:
   *
   * JSON format:
   * {
   *   "webhook_key": "...",
   *   "msg_type": "text",
   *   "text": {
   *     "content": "@bot hello",
   *     "mentioned_list": ["@all"]
   *   }
   * }
   *
   * XML format (legacy enterprise callback):
   * <xml>
   *   <ToUserName><![CDATA[...]]></ToUserName>
   *   <FromUserName><![CDATA[wx_user_id]]></FromUserName>
   *   <CreateTime>12345678</CreateTime>
   *   <MsgType><![CDATA[text]]></MsgType>
   *   <Content><![CDATA[@bot hello]]></Content>
   *   <MsgId>1234567890</MsgId>
   * </xml>
   */
  private async handleCallback(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const rawBody = await readBody(req)

    if (!rawBody) {
      this.jsonResponse(res, 400, { error: 'Empty request body' })
      return
    }

    try {
      // Try JSON first (modern WeCom bot callback format)
      const jsonMsg = this.tryParseJson(rawBody)
      if (jsonMsg) {
        await this.processJsonCallback(jsonMsg, res)
        return
      }

      // Try XML next (legacy enterprise WeCom format)
      const xmlMsg = parseXmlCallback(rawBody)
      if (xmlMsg) {
        await this.processXmlCallback(xmlMsg, res)
        return
      }

      // Unknown format – acknowledge but log warning
      console.warn('[WeComChannel] Received unrecognized callback format:', rawBody.slice(0, 200))
      this.jsonResponse(res, 200, {})
    } catch (err: any) {
      console.error('[WeComChannel] Callback processing error:', err.message)
      // Always respond with 200 to prevent WeCom from retrying
      this.jsonResponse(res, 200, {})
    }
  }

  /**
   * Try to parse a string as JSON and extract WeCom bot fields.
   */
  private tryParseJson(raw: string): WeComCallbackJson | null {
    try {
      const data = JSON.parse(raw)

      // Check for WeCom bot callback fields
      const hasWebhookKey = !!(data.WebhookKey || data.webhook_key)
      const hasMsgType = !!(data.MsgType || data.msg_type)
      const hasContent = !!(
        (data.Text?.Content || data.text?.content)
      )

      if (hasWebhookKey || (hasMsgType && hasContent)) {
        return data as WeComCallbackJson
      }

      return null
    } catch {
      return null
    }
  }

  /**
   * Process a JSON-format WeCom callback message.
   */
  private async processJsonCallback(
    msg: WeComCallbackJson,
    res: http.ServerResponse,
  ): Promise<void> {
    const msgType = msg.MsgType || msg.msg_type || 'text'
    const content = msg.Text?.Content || msg.text?.content || ''
    const mentionedList = msg.Text?.MentionedList || msg.text?.mentioned_list || []
    const key = msg.WebhookKey || msg.webhook_key || this.webhookKey

    // We only handle text messages
    if (msgType !== 'text' || !content) {
      this.jsonResponse(res, 200, {})
      return
    }

    // Determine sender identifier
    // WeCom bot callbacks use a group-level user ID. We construct a unique
    // platform user ID from the webhook key + mentioned user info if available.
    const groupId = key || 'default'
    const userId = `${groupId}:mentioned`

    // Check if the bot is @mentioned or @all is used
    const isMentioned =
      mentionedList.includes('@all') ||
      mentionedList.some((m) => m.includes('@'))

    if (!isMentioned) {
      // Bot not mentioned — ignore silently
      this.jsonResponse(res, 200, {})
      return
    }

    // Process the message
    await this.routeIncomingMessage(userId, groupId, content, res)
  }

  /**
   * Process an XML-format WeCom enterprise callback message.
   */
  private async processXmlCallback(
    msg: WeComCallbackXml,
    res: http.ServerResponse,
  ): Promise<void> {
    const { FromUserName, Content, MsgType } = msg

    // Only handle text messages
    if (MsgType !== 'text' || !Content) {
      this.jsonResponse(res, 200, {})
      return
    }

    // Check if bot is @mentioned (content starts with @bot or similar)
    const isMentioned = /@/.test(Content)

    if (!isMentioned) {
      // Not mentioned – ignore
      this.jsonResponse(res, 200, {})
      return
    }

    // Strip the @mention prefix for clean processing
    const cleanContent = Content.replace(/@.*?\s+/, '').trim() || Content

    // Use FromUserName as the platform user ID
    await this.routeIncomingMessage(FromUserName, FromUserName, cleanContent, res)
  }

  /**
   * Route an incoming message through the pairing/authorization flow and
   * then to the message handler.
   */
  private async routeIncomingMessage(
    userId: string,
    chatId: string,
    text: string,
    res: http.ServerResponse,
  ): Promise<void> {
    // Always acknowledge the callback immediately
    this.jsonResponse(res, 200, {})

    // Check if user is authorized
    if (!this.isUserAuthorized(userId)) {
      // Unauthorized user – initiate pairing
      await this.initiatePairing(userId)
      return
    }

    // Update user activity
    const authorizedUser = this.authorizedUsers.get(userId)
    if (authorizedUser) {
      authorizedUser.lastActive = Date.now()
    }

    // Forward the message to the agent
    const channelMsg: ChannelMessage = {
      id: `wecom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      chatId, // chatId doubles as the webhook URL for replies
      userId,
      text,
      platform: 'wecom',
    }

    if (this.messageHandler) {
      try {
        const response = await this.messageHandler(channelMsg)
        await this.send(chatId, response)
      } catch (err: any) {
        console.error('[WeComChannel] Message handler error:', err.message)
        await this.send(chatId, `❌ Error: ${err.message}`)
      }
    }
  }

  // -----------------------------------------------------------------------
  // Internal: Pairing flow
  // -----------------------------------------------------------------------

  /**
   * Initiate pairing for an unauthorized user.
   * Sends a pairing code message to the group and registers the request.
   */
  private async initiatePairing(userId: string): Promise<void> {
    // Generate pairing code
    const code = generatePairingCode()
    const now = Date.now()

    const pending: PendingPairing = {
      code,
      platformUserId: userId,
      platformType: 'wecom',
      display_name: `WeCom User (${userId.slice(0, 12)})`,
      requestedAt: now,
      expiresAt: now + PAIRING_TTL_MS,
    }

    this.pendingPairings.set(code, pending)

    // Notify frontend
    if (this.onPairingRequested) {
      this.onPairingRequested(pending)
    }

    // Send pairing instructions to the group (reply to the @mentioned message)
    const pairingText =
      `🔐 **Pairing Request**\n\n` +
      `Your pairing code: \`${code}\`\n\n` +
      `Please open the Employee #1 desktop app and enter this code to link your WeCom account.`

    try {
      await this.send(this.webhookUrl, pairingText)
    } catch (err: any) {
      console.error('[WeComChannel] Failed to send pairing message:', err.message)
    }
  }

  // -----------------------------------------------------------------------
  // Internal: Helpers
  // -----------------------------------------------------------------------

  /**
   * Remove expired pairing requests from the in-memory store.
   */
  private cleanupExpiredPairings(): void {
    const now = Date.now()
    for (const [code, pairing] of this.pendingPairings) {
      if (now > pairing.expiresAt) {
        this.pendingPairings.delete(code)
      }
    }
  }

  /**
   * Write a JSON response to an HTTP response object.
   */
  private jsonResponse(res: http.ServerResponse, status: number, data: unknown): void {
    const body = JSON.stringify(data)
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
    })
    res.end(body)
  }

  /**
   * Perform an HTTPS POST request to the WeCom Bot API.
   */
  private apiPost(url: string, body: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const u = new URL(url)
      const req = https.request(
        {
          hostname: u.hostname,
          path: u.pathname + u.search,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
          },
        },
        (res) => {
          let data = ''
          res.on('data', (chunk: string) => (data += chunk))
          res.on('end', () => {
            if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
              resolve()
            } else {
              // WeCom returns JSON error even on 200: { errcode, errmsg }
              // Parse the response to check for API-level errors
              try {
                const parsed = JSON.parse(data)
                if (parsed.errcode && parsed.errcode !== 0) {
                  reject(
                    new Error(
                      `[WeComChannel] API error: ${parsed.errcode} - ${parsed.errmsg || 'unknown'}`,
                    ),
                  )
                } else {
                  resolve()
                }
              } catch {
                // Non-JSON response, check status code
                if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
                  resolve()
                } else {
                  reject(
                    new Error(`[WeComChannel] HTTP ${res.statusCode}: ${data}`),
                  )
                }
              }
            }
          })
        },
      )
      req.on('error', reject)
      req.write(body)
      req.end()

      // Timeout after 15 seconds
      req.setTimeout(15000, () => {
        req.destroy()
        reject(new Error('[WeComChannel] Request timeout'))
      })
    })
  }
}
