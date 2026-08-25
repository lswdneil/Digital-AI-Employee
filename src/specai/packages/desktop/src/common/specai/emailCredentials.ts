/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Email assistant credentials — persisted through the same secure bridge as
 * the online tokens (Electron safeStorage on desktop, localStorage fallback
 * in WebUI). Never written into MCP server configs or logs in plaintext.
 */

import { secureStoreGet, secureStoreRemove, secureStoreSet } from './storage';

export interface EmailCredentials {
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

const EMAIL_CREDENTIALS_KEY = 'specai_email_credentials';

/** Load the stored email credentials, or null when not configured. */
export async function getEmailCredentials(): Promise<EmailCredentials | null> {
  const raw = await secureStoreGet(EMAIL_CREDENTIALS_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<EmailCredentials>;
    if (typeof parsed.email !== 'string' || typeof parsed.password !== 'string' || !parsed.email) {
      return null;
    }
    return {
      email: parsed.email,
      password: parsed.password,
      imapHost: typeof parsed.imapHost === 'string' ? parsed.imapHost : '',
      smtpHost: typeof parsed.smtpHost === 'string' ? parsed.smtpHost : '',
      fullName: typeof parsed.fullName === 'string' ? parsed.fullName : undefined,
      imapPort: typeof parsed.imapPort === 'number' ? parsed.imapPort : undefined,
      smtpPort: typeof parsed.smtpPort === 'number' ? parsed.smtpPort : undefined,
    };
  } catch {
    return null;
  }
}

/** Persist email credentials (safeStorage-encrypted on desktop). */
export async function saveEmailCredentials(credentials: EmailCredentials): Promise<void> {
  await secureStoreSet(EMAIL_CREDENTIALS_KEY, JSON.stringify(credentials));
}

/** Remove stored email credentials. */
export async function clearEmailCredentials(): Promise<void> {
  await secureStoreRemove(EMAIL_CREDENTIALS_KEY);
}
