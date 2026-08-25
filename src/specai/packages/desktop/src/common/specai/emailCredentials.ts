/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Email assistant credentials — persisted through the same secure bridge as
 * the online tokens (Electron safeStorage on desktop, localStorage fallback
 * in WebUI). Never written into MCP server configs or logs in plaintext.
 *
 * Multi-account: the store holds an array of accounts under
 * `specai_email_accounts`. The legacy single-account key
 * `specai_email_credentials` is still read as a fallback so existing
 * installations migrate transparently (the first read folds it into the list).
 */

import { secureStoreGet, secureStoreRemove, secureStoreSet } from './storage';

export interface EmailCredentials {
  /** Unique account id (normalized email) — stable across renames. */
  id: string;
  /** IMAP/SMTP login address (also the "from" address). */
  email: string;
  /** Password or provider app-password / authorization code. */
  password: string;
  /** IMAP host (e.g. imap.gmail.com). */
  imapHost: string;
  /** SMTP host (e.g. smtp.gmail.com). */
  smtpHost: string;
  /** Optional display name for the From header. */
  fullName?: string;
  /** Optional IMAP port override (default 993). */
  imapPort?: number;
  /** Optional SMTP port override (default 465). */
  smtpPort?: number;
}

const EMAIL_ACCOUNTS_KEY = 'specai_email_accounts';
const LEGACY_EMAIL_CREDENTIALS_KEY = 'specai_email_credentials';

function normalizeAccountId(email: string): string {
  const trimmed = (email || '').trim().toLowerCase();
  if (!trimmed) return 'default';
  return trimmed.replace(/[^a-z0-9@._-]+/g, '-').slice(0, 64);
}

function sanitizeAccount(raw: Partial<EmailCredentials>): EmailCredentials | null {
  if (typeof raw.email !== 'string' || typeof raw.password !== 'string' || !raw.email.trim()) {
    return null;
  }
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : normalizeAccountId(raw.email),
    email: raw.email.trim(),
    password: raw.password,
    imapHost: typeof raw.imapHost === 'string' ? raw.imapHost : '',
    smtpHost: typeof raw.smtpHost === 'string' ? raw.smtpHost : '',
    fullName: typeof raw.fullName === 'string' ? raw.fullName : undefined,
    imapPort: typeof raw.imapPort === 'number' ? raw.imapPort : undefined,
    smtpPort: typeof raw.smtpPort === 'number' ? raw.smtpPort : undefined,
  };
}

/** Load all stored email accounts. Migrates the legacy single-account key. */
export async function getEmailAccounts(): Promise<EmailCredentials[]> {
  const raw = await secureStoreGet(EMAIL_ACCOUNTS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const list = parsed
          .map((a) => sanitizeAccount(a as Partial<EmailCredentials>))
          .filter((a): a is EmailCredentials => a !== null);
        if (list.length > 0) return list;
      }
    } catch {
      /* fall through to legacy */
    }
  }
  // Legacy single-account migration
  const legacy = await getEmailCredentialsLegacy();
  if (legacy) {
    const migrated = sanitizeAccount(legacy);
    if (migrated) {
      // Persist the list so the legacy key is only a fallback from now on
      await secureStoreSet(EMAIL_ACCOUNTS_KEY, JSON.stringify([migrated]));
      await secureStoreRemove(LEGACY_EMAIL_CREDENTIALS_KEY).catch(() => {});
      return [migrated];
    }
  }
  return [];
}

/** Read the legacy single-account key (used by migration). */
async function getEmailCredentialsLegacy(): Promise<Partial<EmailCredentials> | null> {
  const raw = await secureStoreGet(LEGACY_EMAIL_CREDENTIALS_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Partial<EmailCredentials>;
  } catch {
    return null;
  }
}

/** Get a single account by id (or email). */
export async function getEmailAccount(idOrEmail: string): Promise<EmailCredentials | null> {
  const accounts = await getEmailAccounts();
  const want = (idOrEmail || '').toLowerCase();
  return accounts.find((a) => a.id.toLowerCase() === want || a.email.toLowerCase() === want) ?? null;
}

/** Add or update an account (keyed by normalized email). */
export async function saveEmailAccount(account: EmailCredentials): Promise<void> {
  const accounts = await getEmailAccounts();
  const normalized = sanitizeAccount(account);
  if (!normalized) throw new Error('Invalid email account');
  const idx = accounts.findIndex((a) => a.id === normalized.id || a.email.toLowerCase() === normalized.email.toLowerCase());
  if (idx >= 0) {
    // Keep the original id so existing references stay stable
    accounts[idx] = { ...accounts[idx], ...normalized, id: accounts[idx].id };
  } else {
    accounts.push(normalized);
  }
  await secureStoreSet(EMAIL_ACCOUNTS_KEY, JSON.stringify(accounts));
}

/** Remove an account by id or email. */
export async function removeEmailAccount(idOrEmail: string): Promise<void> {
  const accounts = await getEmailAccounts();
  const want = (idOrEmail || '').toLowerCase();
  const next = accounts.filter((a) => a.id.toLowerCase() !== want && a.email.toLowerCase() !== want);
  if (next.length === accounts.length) return;
  if (next.length === 0) {
    await secureStoreRemove(EMAIL_ACCOUNTS_KEY);
    return;
  }
  await secureStoreSet(EMAIL_ACCOUNTS_KEY, JSON.stringify(next));
}

// ── Backward-compatible single-account helpers (still used by the old card) ──

/** Get the first account (legacy single-account read). */
export async function getEmailCredentials(): Promise<EmailCredentials | null> {
  const accounts = await getEmailAccounts();
  return accounts[0] ?? null;
}

/** Persist as the first account (legacy single-account write). */
export async function saveEmailCredentials(credentials: Omit<EmailCredentials, 'id'> & { id?: string }): Promise<void> {
  const accounts = await getEmailAccounts();
  const normalized = sanitizeAccount({ ...credentials, id: credentials.id ?? normalizeAccountId(credentials.email) });
  if (!normalized) throw new Error('Invalid email account');
  const idx = accounts.findIndex((a) => a.id === normalized.id || a.email.toLowerCase() === normalized.email.toLowerCase());
  if (idx >= 0) accounts[idx] = normalized;
  else accounts.unshift(normalized);
  await secureStoreSet(EMAIL_ACCOUNTS_KEY, JSON.stringify(accounts));
}

/** Remove all accounts (legacy single-account clear). */
export async function clearEmailCredentials(): Promise<void> {
  await secureStoreRemove(EMAIL_ACCOUNTS_KEY);
  await secureStoreRemove(LEGACY_EMAIL_CREDENTIALS_KEY);
}
