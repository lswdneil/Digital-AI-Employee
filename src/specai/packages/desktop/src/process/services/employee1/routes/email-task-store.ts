/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Email task store — the "事务状态机" for the digital employee (Phase A).
 *
 * Each mail is tracked as a *task* with a lifecycle state, because from the
 * user's interest standpoint mail is not a message stream but a stream of
 * affairs needing attention. Persisted per account under
 * <dataPath>/employee1-email-tasks/<accountId>.json.
 *
 * States:
 *   new        — arrived, not yet triaged
 *   pending    — triaged, waiting on the user (or on the employee after a
 *                decision card was pushed)
 *   handled    — resolved (user approved / employee acted / user acted)
 *   ignored    — no action wanted (junk/subscription read-only, etc.)
 *   escalated  — needs the user's urgent attention (risk/opportunity)
 */

import * as fs from 'fs';
import * as path from 'path';

export type EmailTaskCategory =
  | 'transactional' // 事务性：账单/订单/验证码 — 需要动作
  | 'relational'    // 关系性：人写来的信 — 需要回应
  | 'informational' // 信息性：新闻/通知/周报 — 需要提炼
  | 'opportunity'   // 机会性：合作/offer — 需要评估
  | 'risk'          // 风险性：欠费/安全 — 需要升级
  | 'junk'          // 垃圾：营销/无关 — 静默处理
  | 'subscription'  // 订阅：可读但非紧急 — 静默归类
  | 'unknown';

export type EmailTaskState = 'new' | 'pending' | 'handled' | 'ignored' | 'escalated';

export interface EmailTaskDecision {
  /** 判断摘要（站在用户利益角度：这封邮件对用户意味着什么） */
  summary: string;
  /** 建议动作（需要用户做什么 / 员工打算做什么） */
  suggestedAction: string;
  /** 理由（为什么这样判断） */
  reason: string;
  /** 是否已由员工代为处理（如自动归档、自动归类） */
  handled?: boolean;
  /** 分类来源：agent | rule | user */
  source?: 'agent' | 'rule' | 'user';
}

export interface EmailTask {
  uid: string | number;
  subject: string;
  from: string;
  date?: string;
  category: EmailTaskCategory;
  state: EmailTaskState;
  decision?: EmailTaskDecision;
  /** Last updated at (ms) — drives the "待你决策" sort */
  updated_at: number;
  created_at: number;
}

const TASKS_DIR = 'employee1-email-tasks';

function sanitizeAccountId(id: string): string {
  return (id || 'default').replace(/[^a-zA-Z0-9@._-]+/g, '-').slice(0, 80);
}

function tasksFile(dataPath: string, accountId: string): string {
  return path.join(dataPath, TASKS_DIR, `${sanitizeAccountId(accountId)}.json`);
}

function loadTasks(dataPath: string, accountId: string): EmailTask[] {
  try {
    const raw = fs.readFileSync(tasksFile(dataPath, accountId), 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as EmailTask[]) : [];
  } catch {
    return [];
  }
}

function saveTasks(dataPath: string, accountId: string, list: EmailTask[]): void {
  const fp = tasksFile(dataPath, accountId);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  const tmp = fp + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list), 'utf8');
  fs.renameSync(tmp, fp);
}

/** Get all tasks for an account (newest first). */
export function getEmailTasks(dataPath: string, accountId: string): EmailTask[] {
  return loadTasks(dataPath, accountId);
}

/** Upsert a task for a mail (keeps existing decision/state on refresh). */
export function upsertEmailTask(
  dataPath: string,
  accountId: string,
  input: { uid: string | number; subject: string; from: string; date?: string },
): EmailTask {
  const list = loadTasks(dataPath, accountId);
  const existing = list.find((t) => String(t.uid) === String(input.uid));
  const now = Date.now();
  let task: EmailTask;
  if (existing) {
    existing.subject = input.subject || existing.subject;
    existing.from = input.from || existing.from;
    existing.date = input.date || existing.date;
    existing.updated_at = now;
    task = existing;
  } else {
    task = {
      uid: input.uid,
      subject: input.subject,
      from: input.from,
      date: input.date,
      category: 'unknown',
      state: 'new',
      updated_at: now,
      created_at: now,
    };
    list.unshift(task);
  }
  saveTasks(dataPath, accountId, list);
  return task;
}

/** Set a task's category (agent/rule triage). */
export function setEmailTaskCategory(
  dataPath: string,
  accountId: string,
  uid: string | number,
  category: EmailTaskCategory,
): EmailTask | null {
  const list = loadTasks(dataPath, accountId);
  const task = list.find((t) => String(t.uid) === String(uid));
  if (!task) return null;
  task.category = category;
  task.updated_at = Date.now();
  // Junk/subscription are auto-ignored — they never deserve a push.
  if (category === 'junk' || category === 'subscription') {
    if (task.state === 'new' || task.state === 'pending') task.state = 'ignored';
  }
  saveTasks(dataPath, accountId, list);
  return task;
}

/** Record a decision on a task (the employee's judgment). */
export function recordEmailTaskDecision(
  dataPath: string,
  accountId: string,
  uid: string | number,
  decision: EmailTaskDecision,
): EmailTask | null {
  const list = loadTasks(dataPath, accountId);
  const task = list.find((t) => String(t.uid) === String(uid));
  if (!task) return null;
  task.decision = decision;
  task.updated_at = Date.now();
  // A recorded decision implies the mail has been triaged.
  if (task.state === 'new') {
    task.state = decision.handled ? 'handled' : 'pending';
  }
  saveTasks(dataPath, accountId, list);
  return task;
}

/** Set a task's state explicitly (user action / escalation). */
export function setEmailTaskState(
  dataPath: string,
  accountId: string,
  uid: string | number,
  state: EmailTaskState,
): EmailTask | null {
  const list = loadTasks(dataPath, accountId);
  const task = list.find((t) => String(t.uid) === String(uid));
  if (!task) return null;
  task.state = state;
  task.updated_at = Date.now();
  saveTasks(dataPath, accountId, list);
  return task;
}

/** Remove a task (e.g. mail deleted from the mailbox). */
export function removeEmailTask(dataPath: string, accountId: string, uid: string | number): void {
  const list = loadTasks(dataPath, accountId);
  const next = list.filter((t) => String(t.uid) !== String(uid));
  if (next.length === list.length) return;
  if (next.length === 0) {
    const fp = tasksFile(dataPath, accountId);
    try { fs.unlinkSync(fp); } catch { /* ignore */ }
    return;
  }
  saveTasks(dataPath, accountId, next);
}

/** Lightweight rule-based triage for silent handling (Phase A). Returns a
 * category when a cheap, reliable rule matches; null when the mail needs the
 * agent (or the user) to judge it. Conservative on purpose — false negatives
 * are fine, silencing something the user cares about is not. */
export function classifyByRule(m: { uid: string | number; subject: string; from: string; date?: string }):
  | 'junk'
  | 'subscription'
  | null {
  const from = (m.from || '').toLowerCase();
  const subject = (m.subject || '').toLowerCase();
  const sender = from.replace(/^.*<([^>]+)>.*$/, '$1').trim();
  const domain = sender.split('@').pop() || '';

  // Explicitly personal/life-important — never auto-silence.
  const personal = ['@163.com', '@126.com', '@qq.com', '@gmail.com', '@outlook.com', '@foxmail.com'];
  if (personal.some((d) => sender.endsWith(d)) || from.includes('deepseek')) {
    return null;
  }

  // Obvious no-reply / bulk senders
  if (/^(no-reply|noreply|donotreply|do-not-reply|no_reply)@/.test(sender)) {
    return 'junk';
  }
  if (/^(newsletter|weekly|digest|alert|notification|update)@/.test(sender)) {
    return 'subscription';
  }
  const bulkDomains = [
    'amazonses.com', 'sendgrid.net', 'mailchimp.com', 'mailgun.org',
    'hubspot.com', 'braze.com', 'klaviyo.com', 'customer.io', 'sendinblue.com',
    'brevo.com', 'constantcontact.com', 'emarsys.net', 'salesforce.com',
  ];
  if (bulkDomains.some((d) => domain.endsWith(d))) {
    return 'junk';
  }
  if (/(^|[^a-z])(newsletter|digest|weekly|monthly report|promo|sale now)/.test(subject)) {
    return 'subscription';
  }
  return null;
}
