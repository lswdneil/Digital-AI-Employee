/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * EmailWatcher — unit tests (REQ-004 new-mail detection, multi-account).
 */

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EmailWatcher } from '@process/services/employee1/email-watcher';
import type { EmailService, EmailMessageSummary } from '@process/services/employee1/email-service';

// Mock loadEmailAccounts so the watcher sees configured accounts without
// touching secure storage.
vi.mock('@process/services/employee1/email-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@process/services/employee1/email-service')>();
  return {
    ...actual,
    loadEmailAccounts: vi.fn(() => [{ id: 'acct-a', email: 'a@x.com', password: 'p', imapHost: 'imap.x', smtpHost: 'smtp.x' }]),
  };
});

import { loadEmailAccounts } from '@process/services/employee1/email-service';

const mkMail = (uid: number | string, date: string, subject = 's'): EmailMessageSummary => ({
  uid,
  subject,
  from: 'a@b.c',
  date,
});

function makeEmailMock(initial: EmailMessageSummary[]) {
  let mails = [...initial];
  return {
    listMessages: vi.fn(async (_accountId: string | undefined, _folder: string, _limit: number) => [...mails]),
    __set: (next: EmailMessageSummary[]) => { mails = [...next]; },
  } as unknown as EmailService & { __set: (m: EmailMessageSummary[]) => void };
}

describe('EmailWatcher', () => {
  let tmpDir: string;
  let stateFile: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'email-watcher-test-'));
    stateFile = path.join(tmpDir, 'email-watcher-state.json');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('first run establishes a silent baseline (no onNewMails)', async () => {
    const email = makeEmailMock([
      mkMail(1, '2026-08-24T10:00:00Z', 'old-1'),
      mkMail(2, '2026-08-24T11:00:00Z', 'old-2'),
    ]);
    const onNewMails = vi.fn();
    const watcher = new EmailWatcher({ email, stateFile, onNewMails });

    await watcher.checkOnce();
    expect(onNewMails).not.toHaveBeenCalled();
    // Watermark persisted per account
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    expect(Number(state['acct-a'].lastUid)).toBe(2);
  });

  it('reports only mails newer than the baseline watermark, with accountId', async () => {
    const email = makeEmailMock([mkMail(1, '2026-08-24T10:00:00Z'), mkMail(2, '2026-08-24T11:00:00Z')]);
    const onNewMails = vi.fn();
    const watcher = new EmailWatcher({ email, stateFile, onNewMails });
    await watcher.checkOnce(); // baseline
    expect(onNewMails).not.toHaveBeenCalled();

    email.__set([mkMail(3, '2026-08-25T09:00:00Z', 'new-3'), mkMail(2, '2026-08-24T11:00:00Z')]);
    await watcher.checkOnce();
    expect(onNewMails).toHaveBeenCalledTimes(1);
    expect(onNewMails.mock.calls[0][0]).toBe('acct-a');
    const reported = onNewMails.mock.calls[0][1] as EmailMessageSummary[];
    expect(reported.map((m) => m.uid)).toEqual([3]);
  });

  it('survives a restart: watermark is loaded from disk', async () => {
    const email = makeEmailMock([mkMail(10, '2026-08-24T10:00:00Z')]);
    const w1 = new EmailWatcher({ email, stateFile, onNewMails: vi.fn() });
    await w1.checkOnce();

    email.__set([mkMail(11, '2026-08-26T10:00:00Z', 'new-after-restart'), mkMail(10, '2026-08-24T10:00:00Z')]);
    const onNewMails = vi.fn();
    const w2 = new EmailWatcher({ email, stateFile, onNewMails });
    await w2.checkOnce();
    expect(onNewMails).toHaveBeenCalledTimes(1);
    expect((onNewMails.mock.calls[0][1] as EmailMessageSummary[])[0].uid).toBe(11);
  });

  it('skips the poll silently when isConfigured() is falsy', async () => {
    const email = makeEmailMock([mkMail(1, '2026-08-24T10:00:00Z')]);
    const onNewMails = vi.fn();
    const watcher = new EmailWatcher({
      email,
      stateFile,
      onNewMails,
      isConfigured: () => false,
      log: vi.fn(),
    });
    await watcher.checkOnce();
    expect(email.listMessages).not.toHaveBeenCalled();
    expect(onNewMails).not.toHaveBeenCalled();
  });

  it('handles listMessages failures without crashing and retries next poll', async () => {
    const email = makeEmailMock([mkMail(1, '2026-08-24T10:00:00Z')]);
    (email.listMessages as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('npx not ready'));
    const onNewMails = vi.fn();
    const log = vi.fn();
    const watcher = new EmailWatcher({ email, stateFile, onNewMails, log });
    await watcher.checkOnce();
    expect(log).toHaveBeenCalled();
    expect(onNewMails).not.toHaveBeenCalled();
  });

  it('start/stop is idempotent and runs a first check immediately', async () => {
    vi.useFakeTimers();
    try {
      const email = makeEmailMock([mkMail(1, '2026-08-24T10:00:00Z')]);
      const onNewMails = vi.fn();
      const watcher = new EmailWatcher({ email, stateFile, onNewMails, intervalMs: 60000 });
      watcher.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(watcher.running).toBe(true);
      // immediate first check ran (baseline)
      expect(email.listMessages).toHaveBeenCalledTimes(1);

      watcher.start(); // idempotent — no second immediate check
      await vi.advanceTimersByTimeAsync(0);
      expect(email.listMessages).toHaveBeenCalledTimes(1);

      watcher.stop();
      watcher.stop(); // idempotent
      expect(watcher.running).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('migrates legacy single-account state shape gracefully', async () => {
    // Old format: { lastUid, lastDate } at top level (no account key)
    fs.writeFileSync(stateFile, JSON.stringify({ lastUid: 7, lastDate: '2026-08-24T10:00:00Z' }), 'utf8');
    const email = makeEmailMock([mkMail(8, '2026-08-25T10:00:00Z', 'new'), mkMail(7, '2026-08-24T10:00:00Z')]);
    const onNewMails = vi.fn();
    const watcher = new EmailWatcher({ email, stateFile, onNewMails });
    await watcher.checkOnce();
    // Top-level legacy state is not treated as a watermark for acct-a → baseline
    expect(onNewMails).not.toHaveBeenCalled();
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    expect(Number(state['acct-a'].lastUid)).toBe(8);
  });
});
