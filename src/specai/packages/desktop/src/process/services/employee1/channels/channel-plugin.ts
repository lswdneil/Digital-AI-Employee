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
  /** Sender display name when the platform provides one (Lark/Telegram). */
  senderName?: string
  /** p2p | group — lets the handler decide group-chat policy. */
  chatType?: 'p2p' | 'group'
  /** True when the bot was explicitly @mentioned (group chats). */
  mentionedBot?: boolean
  /** True when the message mentions @all. */
  mentionAll?: boolean
  /** Original message id to reply to (thread/reply semantics). */
  replyToMessageId?: string
  /** Thread id when the platform surfaces one (Lark threads). */
  threadId?: string
  /** Sender open id of the bot itself (self-message filter). */
  botOpenId?: string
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
