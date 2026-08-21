/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

import * as https from 'https'
import type { ChannelPlugin, ChannelMessage, ChannelConfig } from './channel-plugin'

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
  private pollBackoffMs = 2000
  private readonly MAX_POLL_BACKOFF_MS = 60000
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
      .catch((err: Error) => {
        console.warn('[TelegramChannel] Poll error:', err.message)
        // Exponential backoff on failure
        this.pollBackoffMs = Math.min(this.pollBackoffMs * 2, this.MAX_POLL_BACKOFF_MS)
      })
      .finally(() => {
        if (this.running) {
          this.pollTimer = setTimeout(() => this.startPolling(), this.pollBackoffMs)
        }
      })
  }

  private async pollUpdates(): Promise<void> {
    if (!this.token) return

    const url = `${TG_API}${this.token}/getUpdates?timeout=10&offset=${this.lastUpdateId + 1}`
    const data = await this.apiGet(url)
    if (!data?.ok) return

        // Reset backoff on successful poll
    this.pollBackoffMs = 2000

    const updates = (data.result || []) as TgUpdate[]

    // First pass: compute max update_id BEFORE processing anything
    let maxUpdateId = this.lastUpdateId
    for (const update of updates) {
      if (update.update_id > maxUpdateId) {
        maxUpdateId = update.update_id
      }
    }

    // Second pass: process each message (may throw, but lastUpdateId is safe)
    for (const update of updates) {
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

    // Only advance lastUpdateId after ALL messages processed successfully
    this.lastUpdateId = maxUpdateId
  }

  private apiGet(url: string): Promise<TgResponse> {
    return new Promise((resolve, reject) => {
      const req = https.get(url, (res) => {
        let data = ''
        res.on('data', (chunk) => (data += chunk))
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(data))
            } catch {
              reject(new Error('Invalid JSON response'))
            }
          } else {
            reject(new Error(`Telegram API error: ${res.statusCode} ${data}`))
          }
        })
      })
      req.on('error', reject)
      req.setTimeout(15000, () => { req.destroy(); reject(new Error('Request timeout')); })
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
          res.on('end', () => {
            if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
              resolve()
            } else {
              reject(new Error(`Telegram API error: ${res.statusCode} ${data}`))
            }
          })
        }
      )
      req.on('error', reject)
      req.write(body)
      req.end()
      req.setTimeout(15000, () => { req.destroy(); reject(new Error('Request timeout')); })
    })
  }
}
