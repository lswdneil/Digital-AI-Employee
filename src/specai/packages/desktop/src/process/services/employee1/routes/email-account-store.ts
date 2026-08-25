/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Main-process email account store — multi-account credentials persisted
 * through the Electron safeStorage-backed secure store (getSecureValue /
 * secureStorageService). This is the *main-process* counterpart to the
 * renderer-facing common/specai/emailCredentials module, which relies on
 * window.electronAPI and cannot be used from the main process.
 *
 * Also migrates the legacy single-account key (specai_email_credentials)
 * into the multi-account list on first read.
 */

import { getSecureValue, setSecureValue, removeSecureValue } from '../../secureStorageService';
import type { EmailCredentials } from '../../../../common/specai/emailCredentials';

const EMAIL_ACCOUNTS_KEY = 'specai_email_accounts';
const LEGACY_EMAIL_CREDENTIALS_KEY = 'specai_email_credentials';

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

/** Read a secure value (sync) — mirrors getSecureValue but public here. */
function readSecure(key: string): string | null {
  return getSecureValue(key);
}

/** Persist a secure value through the same store the renderer bridge uses. */
function writeSecure(key: string, value: string): void {
  setSecureValue(key, value);
}

function removeSecure(key: string): void {
  removeSecureValue(key);
}

/** Load all accounts (multi-account list, with legacy migration). */
export function loadAccountsMain(): EmailCredentials[] {
  const raw = readSecure(EMAIL_ACCOUNTS_KEY);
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
  const legacy = readSecure(LEGACY_EMAIL_CREDENTIALS_KEY);
  if (legacy) {
    try {
      const acct = sanitizeAccount(JSON.parse(legacy) as Partial<EmailCredentials>);
      if (acct) {
        try {
          writeSecure(EMAIL_ACCOUNTS_KEY, JSON.stringify([acct]));
          removeSecure(LEGACY_EMAIL_CREDENTIALS_KEY);
        } catch {
          /* migration persistence is best-effort */
        }
        return [acct];
      }
    } catch {
      /* ignore corrupt legacy */
    }
  }
  return [];
}

/** Save an account (add or update by id/email). */
export function saveEmailAccountMain(account: EmailCredentials): EmailCredentials {
  const accounts = loadAccountsMain();
  const normalized = sanitizeAccount(account);
  if (!normalized) throw new Error('Invalid email account');
  const idx = accounts.findIndex(
    (a) => a.id === normalized.id || a.email.toLowerCase() === normalized.email.toLowerCase()
  );
  if (idx >= 0) {
    accounts[idx] = { ...accounts[idx], ...normalized, id: accounts[idx].id };
  } else {
    accounts.push(normalized);
  }
  writeSecure(EMAIL_ACCOUNTS_KEY, JSON.stringify(accounts));
  return normalized;
}

/** Remove an account by id or email. */
export function removeEmailAccountMain(idOrEmail: string): void {
  const accounts = loadAccountsMain();
  const want = (idOrEmail || '').toLowerCase();
  const next = accounts.filter((a) => a.id.toLowerCase() !== want && a.email.toLowerCase() !== want);
  if (next.length === accounts.length) return;
  if (next.length === 0) {
    removeSecure(EMAIL_ACCOUNTS_KEY);
    return;
  }
  writeSecure(EMAIL_ACCOUNTS_KEY, JSON.stringify(next));
}
