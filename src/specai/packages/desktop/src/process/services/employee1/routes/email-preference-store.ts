/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Email preference store — Phase B (偏好模型 v1).
 *
 * Records the user's decisions on mails (approved / rejected / ignored /
 * handled) keyed by sender, so the employee can learn "how this sender's mail
 * is usually handled" and act accordingly. Persisted per account under
 * <dataPath>/employee1-email-preferences/<accountId>.json.
 *
 * The preference file is deliberately simple and human-inspectable. The agent
 * reads it (via the email_preferences tool) when judging a mail, and the page
 * appends to it whenever the user approves/rejects/ignores a suggestion.
 */

import * as fs from 'fs';
import * as path from 'path';

export type UserDecisionAction = 'approved' | 'rejected' | 'ignored' | 'handled';

export interface SenderPreference {
  /** Normalized sender address (lowercase). */
  sender: string;
  /** Mail category this sender usually maps to (best guess, optional). */
  category?: string;
  /** Count of decisions by action. */
  counts: Partial<Record<UserDecisionAction, number>>;
  /** Last decision action. */
  lastAction?: UserDecisionAction;
  /** Last decision timestamp (ms). */
  lastAt?: number;
}

interface PreferenceFile {
  version: 1;
  senders: Record<string, SenderPreference>;
}

const PREFERENCES_DIR = 'employee1-email-preferences';

function sanitizeAccountId(id: string): string {
  return (id || 'default').replace(/[^a-zA-Z0-9@._-]+/g, '-').slice(0, 80);
}

function prefFile(dataPath: string, accountId: string): string {
  return path.join(dataPath, PREFERENCES_DIR, `${sanitizeAccountId(accountId)}.json`);
}

function loadPrefs(dataPath: string, accountId: string): PreferenceFile {
  try {
    const raw = fs.readFileSync(prefFile(dataPath, accountId), 'utf8');
    const parsed = JSON.parse(raw) as Partial<PreferenceFile>;
    if (parsed && typeof parsed === 'object' && parsed.senders && typeof parsed.senders === 'object') {
      return { version: 1, senders: parsed.senders };
    }
  } catch {
    /* fresh file */
  }
  return { version: 1, senders: {} };
}

function savePrefs(dataPath: string, accountId: string, prefs: PreferenceFile): void {
  const fp = prefFile(dataPath, accountId);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  const tmp = fp + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(prefs, null, 2), 'utf8');
  fs.renameSync(tmp, fp);
}

/** Normalize a From header to a bare sender address. */
export function normalizeSender(from: string): string {
  const s = (from || '').trim();
  const bare = s.replace(/^.*<([^>]+)>.*$/, '$1').trim().toLowerCase();
  return bare || s.toLowerCase();
}

/** Record a user decision on a mail, keyed by sender. */
export function recordSenderPreference(
  dataPath: string,
  accountId: string,
  sender: string,
  action: UserDecisionAction,
  category?: string,
): SenderPreference {
  const prefs = loadPrefs(dataPath, accountId);
  const key = normalizeSender(sender);
  const now = Date.now();
  const cur: SenderPreference = prefs.senders[key] ?? {
    sender: key,
    counts: {},
  };
  if (category) cur.category = category;
  cur.counts[action] = (cur.counts[action] ?? 0) + 1;
  cur.lastAction = action;
  cur.lastAt = now;
  prefs.senders[key] = cur;
  savePrefs(dataPath, accountId, prefs);
  return cur;
}

/** Get the stored preference for a sender (null when unknown). */
export function getSenderPreference(
  dataPath: string,
  accountId: string,
  sender: string,
): SenderPreference | null {
  const prefs = loadPrefs(dataPath, accountId);
  return prefs.senders[normalizeSender(sender)] ?? null;
}

/** Get all stored preferences (for the agent / page). */
export function getAllPreferences(dataPath: string, accountId: string): SenderPreference[] {
  const prefs = loadPrefs(dataPath, accountId);
  return Object.values(prefs.senders).sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0));
}
