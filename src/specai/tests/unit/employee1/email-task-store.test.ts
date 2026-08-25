/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Email task store (事务状态机) — unit tests.
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  getEmailTasks,
  upsertEmailTask,
  setEmailTaskCategory,
  recordEmailTaskDecision,
  setEmailTaskState,
  removeEmailTask,
  classifyByRule,
} from '@process/services/employee1/routes/email-task-store';

describe('email task store', () => {
  let tmpDir: string;
  const dp = () => tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'email-task-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('upserts a mail into a new task with state new', () => {
    const task = upsertEmailTask(dp(), 'acct-1', {
      uid: 101,
      subject: 'Invoice #123',
      from: 'billing@x.com',
      date: '2026-08-25T10:00:00Z',
    });
    expect(task.state).toBe('new');
    expect(task.category).toBe('unknown');
    expect(getEmailTasks(dp(), 'acct-1')).toHaveLength(1);
  });

  it('keeps existing decision on re-upsert (mailbox refresh)', () => {
    upsertEmailTask(dp(), 'acct-1', { uid: 1, subject: 'A', from: 'a@x.com' });
    recordEmailTaskDecision(dp(), 'acct-1', 1, {
      summary: '账单需要处理',
      suggestedAction: '请在截止日前支付',
      reason: '涉及资金',
      source: 'agent',
    });
    const again = upsertEmailTask(dp(), 'acct-1', { uid: 1, subject: 'A', from: 'a@x.com' });
    expect(again.decision?.summary).toBe('账单需要处理');
    expect(again.state).toBe('pending'); // decision without handled → pending
  });

  it('junk/subscription categories auto-ignore the task', () => {
    const task = upsertEmailTask(dp(), 'acct-1', { uid: 2, subject: 'Promo', from: 'noreply@spam.com' });
    const updated = setEmailTaskCategory(dp(), 'acct-1', 2, 'junk');
    expect(updated?.category).toBe('junk');
    expect(updated?.state).toBe('ignored');
    expect(task).toBeTruthy();
  });

  it('handled decision marks task handled', () => {
    upsertEmailTask(dp(), 'acct-1', { uid: 3, subject: 'C', from: 'c@x.com' });
    const task = recordEmailTaskDecision(dp(), 'acct-1', 3, {
      summary: '已自动归档',
      suggestedAction: '无需操作',
      reason: '订阅内容',
      handled: true,
      source: 'agent',
    });
    expect(task?.state).toBe('handled');
  });

  it('explicit state change works', () => {
    upsertEmailTask(dp(), 'acct-1', { uid: 4, subject: 'D', from: 'd@x.com' });
    const task = setEmailTaskState(dp(), 'acct-1', 4, 'escalated');
    expect(task?.state).toBe('escalated');
  });

  it('removes a task', () => {
    upsertEmailTask(dp(), 'acct-1', { uid: 5, subject: 'E', from: 'e@x.com' });
    removeEmailTask(dp(), 'acct-1', 5);
    expect(getEmailTasks(dp(), 'acct-1')).toHaveLength(0);
  });

  it('is per-account isolated', () => {
    upsertEmailTask(dp(), 'acct-a', { uid: 1, subject: 'A', from: 'a@x.com' });
    upsertEmailTask(dp(), 'acct-b', { uid: 1, subject: 'B', from: 'b@x.com' });
    expect(getEmailTasks(dp(), 'acct-a')).toHaveLength(1);
    expect(getEmailTasks(dp(), 'acct-b')).toHaveLength(1);
    expect(getEmailTasks(dp(), 'acct-a')[0].subject).toBe('A');
  });
});

describe('classifyByRule (silent handling)', () => {
  it('flags no-reply bulk senders as junk', () => {
    expect(classifyByRule({ uid: 1, subject: 'Great deals!', from: 'no-reply@marketing.example.com' })).toBe('junk');
    expect(classifyByRule({ uid: 2, subject: 'Promo', from: 'news@sendgrid.net' })).toBe('junk');
  });

  it('flags newsletter/subscription senders as subscription', () => {
    expect(classifyByRule({ uid: 3, subject: 'Weekly digest', from: 'newsletter@tech.example.com' })).toBe('subscription');
    expect(classifyByRule({ uid: 4, subject: 'June monthly report', from: 'report@finance.example.com' })).toBe('subscription');
  });

  it('never silences personal domains or deepseek', () => {
    expect(classifyByRule({ uid: 5, subject: 'Anything', from: 'friend@163.com' })).toBeNull();
    expect(classifyByRule({ uid: 6, subject: 'Balance low', from: 'support@sc.mail.deepseek.com' })).toBeNull();
    expect(classifyByRule({ uid: 7, subject: 'Hi', from: 'me@gmail.com' })).toBeNull();
  });

  it('returns null for normal transactional senders', () => {
    expect(classifyByRule({ uid: 8, subject: 'Invoice #9', from: 'billing@acme.com' })).toBeNull();
  });
});
