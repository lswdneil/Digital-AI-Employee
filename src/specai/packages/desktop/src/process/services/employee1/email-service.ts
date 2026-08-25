/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Email assistant service (main process) — thin MCP *client* over the
 * open-source `@fuyouai/email-mcp` server (IMAP read / SMTP send). The heavy
 * mail logic lives in the external npx package; this service only wires
 * credentials from secure storage into the stdio env and exposes a small
 * typed API for the agent tools / cron / notifications.
 *
 * Not bundled into the installer — the MCP server is pulled on demand via
 * `npx -y @fuyouai/email-mcp` (Node >= 18), so the package stays small.
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { getSecureValue } from '../secureStorageService';
import type { EmailCredentials } from '../../../common/specai/emailCredentials';

export const EMAIL_CREDENTIALS_KEY = 'specai_email_credentials';

export interface EmailMessageSummary {
  uid: number | string;
  subject: string;
  from: string;
  to?: string;
  date?: string;
  seen?: boolean;
}

export interface EmailMessageDetail extends EmailMessageSummary {
  text: string;
  html?: string;
  attachments?: Array<{ filename?: string; size?: number }>;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  cc?: string;
  bcc?: string;
}

const extractText = (content: unknown): string => {
  if (content && typeof content === 'object') {
    const c = content as { content?: Array<{ type?: string; text?: string }> };
    if (Array.isArray(c.content)) {
      return c.content
        .filter((b) => b?.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text as string)
        .join('\n');
    }
    return JSON.stringify(content);
  }
  return String(content ?? '');
};

/** Load email credentials from the main-process secure store. */
export function loadEmailCredentials(): EmailCredentials | null {
  const raw = getSecureValue(EMAIL_CREDENTIALS_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<EmailCredentials>;
    if (typeof parsed.email !== 'string' || !parsed.email) return null;
    return {
      email: parsed.email,
      password: parsed.password ?? '',
      imapHost: parsed.imapHost ?? '',
      smtpHost: parsed.smtpHost ?? '',
      fullName: parsed.fullName,
      imapPort: parsed.imapPort,
      smtpPort: parsed.smtpPort,
    };
  } catch {
    return null;
  }
}

const MCP_EMAIL_PACKAGE = '@fuyouai/email-mcp';

export class EmailService {
  private client: Client | null = null;
  private transport: StdioClientTransport | null = null;
  private connecting: Promise<Client> | null = null;

  /** Connect (lazily, once). Re-connects if the previous connection died. */
  private async ensureClient(): Promise<Client> {
    if (this.client) return this.client;
    if (this.connecting) return this.connecting;

    this.connecting = (async () => {
      const creds = loadEmailCredentials();
      if (!creds || !creds.email || !creds.password || !creds.imapHost || !creds.smtpHost) {
        throw new Error('邮件助理未配置：请在 设置 → MCP 配置 → 邮件助理 中填写邮箱与授权码。');
      }
      const transport = new StdioClientTransport({
        command: 'npx',
        args: ['-y', MCP_EMAIL_PACKAGE],
        env: {
          IMAP: `${creds.imapHost}:${creds.imapPort ?? 993}`,
          MAIL_USER: creds.email,
          MAIL_PASSWORD: creds.password,
          IMAP_SECURE: 'true',
          SMTP: `${creds.smtpHost}:${creds.smtpPort ?? 465}`,
          SMTP_SECURE: 'true',
          SMTP_ENABLED: 'true',
        },
      });
      const client = new Client({ name: 'specai-email', version: '1.0.0' });
      await client.connect(transport);
      this.client = client;
      this.transport = transport;
      return client;
    })();

    try {
      return await this.connecting;
    } catch (err) {
      this.connecting = null;
      throw err;
    }
  }

  /** Close the underlying MCP connection. */
  async close(): Promise<void> {
    if (this.client) {
      try { await this.client.close(); } catch { /* ignore */ }
      this.client = null;
      this.transport = null;
      this.connecting = null;
    }
  }

  private async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    const client = await this.ensureClient();
    try {
      // npx cold-start (package download) + IMAP fetch can take well over the
      // SDK's 60s default — a generous cap avoids spurious watcher failures.
      const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 120_000 });
      const content = result.content as Array<{ type?: string; text?: string }> | undefined;
      const text = content?.[0]?.text;
      if (typeof text === 'string') {
        // The email-mcp server returns a JSON string payload — parse it so
        // callers can read structured fields (.messages / .total / …).
        try {
          return JSON.parse(text);
        } catch {
          return text;
        }
      }
      return result;
    } catch (err) {
      // Self-heal: drop the dead connection so the next call reconnects
      // (stdio process may have exited, or the request timed out).
      await this.close().catch(() => {});
      throw err;
    }
  }

  /** Extract the `.messages` array from a list/search tool payload. */
  private asMessages(content: unknown): Array<Record<string, unknown>> {
    if (content && typeof content === 'object') {
      const c = content as { messages?: unknown };
      if (Array.isArray(c.messages)) return c.messages as Array<Record<string, unknown>>;
      if (Array.isArray(content)) return content as Array<Record<string, unknown>>;
    }
    return [];
  }

  /** Recent messages in a folder (default INBOX). */
  async listMessages(folder = 'INBOX', limit = 20): Promise<EmailMessageSummary[]> {
    const res = await this.callTool('list_messages', { folder, limit });
    return this.asMessages(res).map((m) => ({
      uid: (m.uid as number | string) ?? '',
      subject: String(m.subject ?? ''),
      from: Array.isArray(m.from) ? (m.from as string[]).join(', ') : String(m.from ?? ''),
      to: Array.isArray(m.to) ? (m.to as string[]).join(', ') : undefined,
      date: m.date as string | undefined,
      seen: m.seen as boolean | undefined,
    }));
  }

  /** Search messages by keyword (subject/from/body). */
  async searchMessages(query: string, limit = 20): Promise<EmailMessageSummary[]> {
    const res = await this.callTool('search_messages', { query, limit });
    return this.asMessages(res).map((m) => ({
      uid: (m.uid as number | string) ?? '',
      subject: String(m.subject ?? ''),
      from: Array.isArray(m.from) ? (m.from as string[]).join(', ') : String(m.from ?? ''),
      date: m.date as string | undefined,
      seen: m.seen as boolean | undefined,
    }));
  }

  /** Full message body for a uid. */
  async getMessage(uid: number | string): Promise<EmailMessageDetail | null> {
    const res = await this.callTool('get_message', { uid });
    const r = (res as Record<string, unknown>) ?? {};
    return {
      uid,
      subject: String(r.subject ?? ''),
      from: Array.isArray(r.from) ? (r.from as string[]).join(', ') : String(r.from ?? ''),
      date: r.date as string | undefined,
      seen: r.seen as boolean | undefined,
      text: typeof r.text === 'string' ? r.text : extractText(r.body ?? r),
      html: typeof r.html === 'string' ? r.html : undefined,
    };
  }

  /** Send an email (must be pre-authorized by the user). */
  async sendMessage(input: SendEmailInput): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await this.callTool('send_message', {
        to: input.to,
        subject: input.subject,
        text: input.text,
        ...(input.cc ? { cc: input.cc } : {}),
        ...(input.bcc ? { bcc: input.bcc } : {}),
      });
      return { ok: true, ...(typeof res === 'object' ? (res as object) : {}) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
