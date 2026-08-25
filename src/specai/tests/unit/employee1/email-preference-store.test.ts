/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Email preference store (偏好模型 v1) — unit tests.
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  recordSenderPreference,
  getSenderPreference,
  getAllPreferences,
  normalizeSender,
} from '@process/services/employee1/routes/email-preference-store';

describe('email preference store', () => {
  let tmpDir: string;
  const dp = () => tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'email-pref-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('records and accumulates sender decisions', () => {
    recordSenderPreference(dp(), 'acct-1', 'Billing <billing@acme.com>', 'approved', 'transactional');
    recordSenderPreference(dp(), 'acct-1', 'Billing <billing@acme.com>', 'approved', 'transactional');
    recordSenderPreference(dp(), 'acct-1', 'billing@acme.com', 'ignored');

    const pref = getSenderPreference(dp(), 'acct-1', 'billing@acme.com');
    expect(pref).not.toBeNull();
    expect(pref!.counts.approved).toBe(2);
    expect(pref!.counts.ignored).toBe(1);
    expect(pref!.lastAction).toBe('ignored');
    expect(pref!.category).toBe('transactional');
  });

  it('normalizes display-name sender addresses', () => {
    expect(normalizeSender('John <john@x.com>')).toBe('john@x.com');
    expect(normalizeSender('john@x.com')).toBe('john@x.com');
    expect(normalizeSender('  JOHN@X.COM  ')).toBe('john@x.com');
  });

  it('returns null for unknown senders and lists all', () => {
    expect(getSenderPreference(dp(), 'acct-1', 'nobody@nowhere.com')).toBeNull();
    recordSenderPreference(dp(), 'acct-1', 'a@x.com', 'handled');
    recordSenderPreference(dp(), 'acct-1', 'b@x.com', 'rejected');
    const all = getAllPreferences(dp(), 'acct-1');
    expect(all).toHaveLength(2);
    // Newest first
    expect(all[0].sender).toBe('b@x.com');
  });

  it('is per-account isolated', () => {
    recordSenderPreference(dp(), 'acct-a', 'a@x.com', 'approved');
    recordSenderPreference(dp(), 'acct-b', 'b@x.com', 'rejected');
    expect(getAllPreferences(dp(), 'acct-a')).toHaveLength(1);
    expect(getAllPreferences(dp(), 'acct-b')).toHaveLength(1);
  });
});
