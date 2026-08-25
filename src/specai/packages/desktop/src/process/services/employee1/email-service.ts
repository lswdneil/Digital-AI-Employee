/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Email assistant service (main process) — thin MCP *client* over the
 * open-source `@fuyouai/email-mcp` server (IMAP read / SMTP send). The heavy
 * mail logic lives in the external npx package; this service only wires
 * credentials from secure storage into the stdio env and exposes a small
 * typed API for the agent tools / cron / notifications / email page.
 *
 * Multi-account: one MCP stdio subprocess per account, keyed by account id.
 * Not bundled into the installer — the MCP server is pulled on demand via
 * `npx -y @fuyouai/email-mcp` (Node >= 18), so the package stays small.
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { getSecureValue } from '../secureStorageService';
import type { EmailCredentials } from '../../../common/specai/emailCredentials';

export const EMAIL_ACCOUNTS_KEY = 'specai_email_accounts';
export const LEGACY_EMAIL_CREDENTIALS_KEY = 'specai_email_credentials';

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

/** Load all email accounts from the main-process secure store. */
export function loadEmailAccounts(): EmailCredentials[] {
  const raw = getSecureValue(EMAIL_ACCOUNTS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .map((a) => sanitizeAccount(a as Partial<EmailCredentials>))
          .filter((a): a is EmailCredentials => a !== null);
      }
    } catch {
      /* fall through to legacy */
    }
  }
  // Legacy single-account fallback
  const legacy = getSecureValue(LEGACY_EMAIL_CREDENTIALS_KEY);
  if (legacy) {
    try {
      const parsed = JSON.parse(legacy) as Partial<EmailCredentials>;
      const acct = sanitizeAccount(parsed);
      if (acct) return [acct];
    } catch {
      /* ignore */
    }
  }
  return [];
}

/** Load one account by id or email, or the first account when absent. */
export function loadEmailCredentials(accountIdOrEmail?: string): EmailCredentials | null {
  const accounts = loadEmailAccounts();
  if (accounts.length === 0) return null;
  if (accountIdOrEmail) {
    const want = accountIdOrEmail.toLowerCase();
    const found = accounts.find(
      (a) => a.id.toLowerCase() === want || a.email.toLowerCase() === want
    );
    if (found) return found;
  }
  return accounts[0] ?? null;
}

function sanitizeAccount(raw: Partial<EmailCredentials>): EmailCredentials | null {
  if (typeof raw.email !== 'string' || typeof raw.password !== 'string' || !raw.email.trim()) {
    return null;
  }
  const id = typeof raw.id === 'string' && raw.id ? raw.id : raw.email.trim().toLowerCase();
  return {
    id,
    email: raw.email.trim(),
    password: raw.password,
    imapHost: typeof raw.imapHost === 'string' ? raw.imapHost : '',
    smtpHost: typeof raw.smtpHost === 'string' ? raw.smtpHost : '',
    fullName: typeof raw.fullName === 'string' ? raw.fullName : undefined,
    imapPort: typeof raw.imapPort === 'number' ? raw.imapPort : undefined,
    smtpPort: typeof raw.smtpPort === 'number' ? raw.smtpPort : undefined,
  };
}

const MCP_EMAIL_PACKAGE = '@fuyouai/email-mcp';

/** Per-account MCP connection state. */
interface AccountConnection {
  client: Client;
  transport: StdioClientTransport;
}

export class EmailService {
  private connections = new Map<string, AccountConnection>();
  private connecting = new Map<string, Promise<AccountConnection>>();

  /** Connect (lazily, once per account). Re-connects if a connection died. */
  private async ensureClient(accountId?: string): Promise<AccountConnection> {
    const creds = loadEmailCredentials(accountId);
    if (!creds || !creds.email || !creds.password || !creds.imapHost || !creds.smtpHost) {
      throw new Error('邮件助理未配置：请在 设置 → MCP 配置 → 邮件助理 中填写邮箱与授权码。');
    }
    const key = creds.id;
    const existing = this.connections.get(key);
    if (existing) return existing;
    if (this.connecting.has(key)) return this.connecting.get(key)!;

    const connecting = (async (): Promise<AccountConnection> => {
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
      const conn: AccountConnection = { client, transport };
      this.connections.set(key, conn);
      return conn;
    })();
    this.connecting.set(key, connecting);
    try {
      return await connecting;
    } catch (err) {
      this.connecting.delete(key);
      throw err;
    } finally {
      this.connecting.delete(key);
    }
  }

  /** Close all MCP connections (all accounts). */
  async close(accountId?: string): Promise<void> {
    const keys = accountId ? [accountId] : Array.from(this.connections.keys());
    for (const key of keys) {
      const conn = this.connections.get(key);
      if (conn) {
        try { await conn.client.close(); } catch { /* ignore */ }
        this.connections.delete(key);
      }
    }
  }

  private async callTool(accountId: string | undefined, name: string, args: Record<string, unknown>): Promise<unknown> {
    const { client } = await this.ensureClient(accountId);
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
      await this.close(accountId).catch(() => {});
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
  async listMessages(accountId: string | undefined, folder = 'INBOX', limit = 20): Promise<EmailMessageSummary[]> {
    const res = await this.callTool(accountId, 'list_messages', { folder, limit });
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
  async searchMessages(accountId: string | undefined, query: string, limit = 20): Promise<EmailMessageSummary[]> {
    const res = await this.callTool(accountId, 'search_messages', { query, limit });
    return this.asMessages(res).map((m) => ({
      uid: (m.uid as number | string) ?? '',
      subject: String(m.subject ?? ''),
      from: Array.isArray(m.from) ? (m.from as string[]).join(', ') : String(m.from ?? ''),
      date: m.date as string | undefined,
      seen: m.seen as boolean | undefined,
    }));
  }

  /** Full message body for a uid. */
  async getMessage(accountId: string | undefined, uid: number | string): Promise<EmailMessageDetail | null> {
    const res = await this.callTool(accountId, 'get_message', { uid });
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
  async sendMessage(accountId: string | undefined, input: SendEmailInput): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await this.callTool(accountId, 'send_message', {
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
