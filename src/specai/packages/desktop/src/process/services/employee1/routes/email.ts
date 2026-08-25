/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Email assistant routes — multi-account mailbox read + send + activity log.
 *
 * Data flows:
 * - Accounts are read/written through the shared secure-storage-backed
 *   credentials module (never return passwords to the renderer).
 * - Mailbox reads/sends go through the main-process EmailService (MCP client
 *   over npx @fuyouai/email-mcp), same source the agent tools use.
 * - The activity log (for the "回顾" timeline) is persisted under
 *   <dataPath>/employee1-email-activities/<accountId>.json.
 */

import * as fs from 'fs';
import * as path from 'path';
import type http from 'http';
import { registerHandler } from './registry';
import type { RouteCtx } from './registry';
import { collectBody } from '../utils';
// Main-process secure store access (the renderer-facing common module relies
// on window.electronAPI and returns null in the main process).
import type { EmailCredentials } from '../../../../common/specai/emailCredentials';
import { loadAccountsMain, saveEmailAccountMain, removeEmailAccountMain } from './email-account-store';
import {
  getEmailTasks,
  upsertEmailTask,
  setEmailTaskCategory,
  recordEmailTaskDecision,
  setEmailTaskState,
  removeEmailTask,
  classifyByRule,
  type EmailTaskCategory,
  type EmailTaskState,
} from './email-task-store';
import {
  recordSenderPreference,
  getAllPreferences,
  normalizeSender,
  type UserDecisionAction,
} from './email-preference-store';

const ACTIVITIES_DIR = 'employee1-email-activities';

export interface EmailActivity {
  id: string;
  accountId: string;
  /** kind: summarize | reply | organize | read | send | system */
  kind: string;
  /** Short human title (e.g. "回复：Meeting notes") */
  title: string;
  /** Detail text (summary body / reply body / notes) */
  detail?: string;
  /** Mail uid this activity relates to (optional) */
  uid?: string | number;
  created_at: number;
}

function activitiesFile(getDataPath: () => string, accountId: string): string {
  return path.join(getDataPath(), ACTIVITIES_DIR, `${sanitizeAccountId(accountId)}.json`);
}

function sanitizeAccountId(id: string): string {
  return (id || 'default').replace(/[^a-zA-Z0-9@._-]+/g, '-').slice(0, 80);
}

function loadActivities(getDataPath: () => string, accountId: string): EmailActivity[] {
  try {
    const raw = fs.readFileSync(activitiesFile(getDataPath, accountId), 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as EmailActivity[]) : [];
  } catch {
    return [];
  }
}

function saveActivities(getDataPath: () => string, accountId: string, list: EmailActivity[]): void {
  const fp = activitiesFile(getDataPath, accountId);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  const tmp = fp + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list), 'utf8');
  fs.renameSync(tmp, fp);
}

/** Append an activity record (used by the email page + agent flows). */
export function appendEmailActivity(
  getDataPath: () => string,
  activity: Omit<EmailActivity, 'id' | 'created_at'>,
): EmailActivity {
  const record: EmailActivity = {
    ...activity,
    id: 'act-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
    created_at: Date.now(),
  };
  const list = loadActivities(getDataPath, record.accountId);
  list.unshift(record);
  // Cap the log to the most recent 500 entries per account
  saveActivities(getDataPath, record.accountId, list.slice(0, 500));
  return record;
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function sanitizeAccountPublic(a: EmailCredentials): Record<string, unknown> {
  return {
    id: a.id,
    email: a.email,
    imapHost: a.imapHost,
    smtpHost: a.smtpHost,
    fullName: a.fullName,
    imapPort: a.imapPort,
    smtpPort: a.smtpPort,
  };
}

registerHandler((ctx: RouteCtx, req: http.IncomingMessage, res: http.ServerResponse, pathname: string): boolean => {
  if (!pathname.startsWith('/api/email')) return false;
  const { requireAuth, generateId, getDataPath } = ctx;
  if (!requireAuth(req, res)) return true;

  const send = (status: number, body: unknown): void => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  // ── Accounts ────────────────────────────────────────────────────────
  if (pathname === '/api/email/accounts' && req.method === 'GET') {
    try {
      const accounts = loadAccountsMain();
      send(200, { ok: true, data: accounts.map(sanitizeAccountPublic) });
    } catch (e: unknown) {
      send(500, { ok: false, error: errMsg(e) });
    }
    return true;
  }

  if (pathname === '/api/email/accounts' && req.method === 'POST') {
    collectBody(req, res, (body: string) => {
      try {
        const input = JSON.parse(body) as Partial<EmailCredentials>;
        if (typeof input.email !== 'string' || !input.email.trim() || typeof input.password !== 'string' || !input.password) {
          send(400, { ok: false, error: 'email 和 password 必填' });
          return;
        }
        const account: EmailCredentials = {
          id: input.id ?? input.email.trim().toLowerCase(),
          email: input.email.trim(),
          password: input.password,
          imapHost: (input.imapHost || '').trim(),
          smtpHost: (input.smtpHost || '').trim(),
          fullName: typeof input.fullName === 'string' ? input.fullName : undefined,
          imapPort: typeof input.imapPort === 'number' ? input.imapPort : undefined,
          smtpPort: typeof input.smtpPort === 'number' ? input.smtpPort : undefined,
        };
        try {
          saveEmailAccountMain(account);
          appendEmailActivity(getDataPath, {
            accountId: account.id,
            kind: 'system',
            title: '账户已配置',
            detail: account.email,
          });
          send(200, { ok: true, data: sanitizeAccountPublic(account) });
        } catch (e) {
          send(500, { ok: false, error: errMsg(e) });
        }
      } catch (e) {
        send(400, { ok: false, error: errMsg(e) });
      }
    });
    return true;
  }

  const delMatch = pathname.match(/^\/api\/email\/accounts\/([^/]+)$/);
  if (delMatch && req.method === 'DELETE') {
    const id = decodeURIComponent(delMatch[1]);
    try {
      removeEmailAccountMain(id);
      appendEmailActivity(getDataPath, {
        accountId: id,
        kind: 'system',
        title: '账户已移除',
      });
      send(200, { ok: true });
    } catch (e) {
      send(500, { ok: false, error: errMsg(e) });
    }
    return true;
  }

  // ── Per-account chat conversation (find or create + return messages) ──
  // The email page's agent chat is a regular conversation tagged with
  // extra.email_account_id — this endpoint finds it, or creates it, so the
  // page never needs to scan the global conversation list.
  const chatMatch = pathname.match(/^\/api\/email\/([^/]+)\/chat$/);
  if (chatMatch && req.method === 'GET') {
    const accountId = decodeURIComponent(chatMatch[1]);
    const { conversations, saveConversations } = ctx;
    const existing = Array.from(conversations.values()).find(
      (c) => c.extra?.email_account_id === accountId
    );
    const conv = existing ?? (() => {
      const convId = generateId();
      const stub = {
        id: convId,
        name: `邮箱 · ${accountId}`,
        type: 'employee1',
        created_at: Date.now(),
        modified_at: Date.now(),
        messages: [] as import('./registry').ConversationMessage[],
        extra: { email_account_id: accountId, workspace: '', session_id: generateId() },
      };
      conversations.set(convId, stub);
      saveConversations();
      return stub;
    })();
    send(200, {
      ok: true,
      data: {
        conversation_id: conv.id,
        messages: (conv.messages || []).map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          created_at: m.created_at,
        })),
      },
    });
    return true;
  }

  // ── Activities (回顾时间线) ─────────────────────────────────────────
  const actMatch = pathname.match(/^\/api\/email\/([^/]+)\/activities$/);
  if (actMatch && req.method === 'GET') {
    const accountId = decodeURIComponent(actMatch[1]);
    send(200, { ok: true, data: loadActivities(getDataPath, accountId) });
    return true;
  }

  if (actMatch && req.method === 'POST') {
    const accountId = decodeURIComponent(actMatch[1]);
    collectBody(req, res, (body: string) => {
      try {
        const input = JSON.parse(body) as { kind?: string; title?: string; detail?: string; uid?: string | number };
        if (!input.title) {
          send(400, { ok: false, error: 'title 必填' });
          return;
        }
        const record = appendEmailActivity(getDataPath, {
          accountId,
          kind: String(input.kind ?? 'system'),
          title: String(input.title),
          detail: typeof input.detail === 'string' ? input.detail : undefined,
          uid: input.uid,
        });
        send(200, { ok: true, data: record });
      } catch (e) {
        send(400, { ok: false, error: errMsg(e) });
      }
    });
    return true;
  }

  // ── Mailbox reads (list / detail) ───────────────────────────────────
  const listMatch = pathname.match(/^\/api\/email\/([^/]+)\/messages$/);
  if (listMatch && req.method === 'GET') {
    const accountId = decodeURIComponent(listMatch[1]);
    const url = new URL(req.url || '/', 'http://localhost');
    const limit = Number(url.searchParams.get('limit') || 20);
    void ctx.agentService.email
      .listMessages(accountId, 'INBOX', Math.min(Math.max(limit, 1), 50))
      .then((mails) => send(200, { ok: true, data: mails }))
      .catch((e: unknown) => send(500, { ok: false, error: errMsg(e) }));
    return true;
  }

  const detailMatch = pathname.match(/^\/api\/email\/([^/]+)\/messages\/([^/]+)$/);
  if (detailMatch && req.method === 'GET') {
    const accountId = decodeURIComponent(detailMatch[1]);
    const uid = decodeURIComponent(detailMatch[2]);
    void ctx.agentService.email
      .getMessage(accountId, uid)
      .then((detail) => (detail ? send(200, { ok: true, data: detail }) : send(404, { ok: false, error: '邮件不存在' })))
      .catch((e: unknown) => send(500, { ok: false, error: errMsg(e) }));
    return true;
  }

  // ── Task state machine (事务状态机) ──────────────────────────────────
  // GET /api/email/:accountId/tasks — all tasks for the account
  const tasksMatch = pathname.match(/^\/api\/email\/([^/]+)\/tasks$/);
  if (tasksMatch && req.method === 'GET') {
    const accountId = decodeURIComponent(tasksMatch[1]);
    send(200, { ok: true, data: getEmailTasks(getDataPath(), accountId) });
    return true;
  }

  // POST /api/email/:accountId/tasks/sync — upsert current mailbox into the
  // task store (called by the page on load, so every mail becomes a task).
  const tasksSyncMatch = pathname.match(/^\/api\/email\/([^/]+)\/tasks\/sync$/);
  if (tasksSyncMatch && req.method === 'POST') {
    const accountId = decodeURIComponent(tasksSyncMatch[1]);
    collectBody(req, res, (body: string) => {
      try {
        const input = JSON.parse(body) as { mails?: Array<{ uid: string | number; subject: string; from: string; date?: string }> };
        const mails = Array.isArray(input.mails) ? input.mails : [];
        const synced = mails.map((m) => {
          const task = upsertEmailTask(getDataPath(), accountId, {
            uid: m.uid,
            subject: String(m.subject ?? ''),
            from: String(m.from ?? ''),
            date: m.date,
          });
          // Apply the same rule-based silent handling as the watcher
          const cat = classifyByRule(m);
          if (cat) {
            const updated = setEmailTaskCategory(getDataPath(), accountId, m.uid, cat);
            return updated ?? task;
          }
          return task;
        });
        send(200, { ok: true, data: synced });
      } catch (e) {
        send(400, { ok: false, error: errMsg(e) });
      }
    });
    return true;
  }

  // POST /api/email/:accountId/tasks/:uid/state — user/agent state change
  const taskStateMatch = pathname.match(/^\/api\/email\/([^/]+)\/tasks\/([^/]+)\/state$/);
  if (taskStateMatch && req.method === 'POST') {
    const accountId = decodeURIComponent(taskStateMatch[1]);
    const uid = decodeURIComponent(taskStateMatch[2]);
    collectBody(req, res, (body: string) => {
      try {
        const input = JSON.parse(body) as { state?: EmailTaskState };
        if (!input.state) { send(400, { ok: false, error: 'state 必填' }); return; }
        const task = setEmailTaskState(getDataPath(), accountId, uid, input.state);
        if (!task) { send(404, { ok: false, error: '任务不存在' }); return; }
        send(200, { ok: true, data: task });
      } catch (e) {
        send(400, { ok: false, error: errMsg(e) });
      }
    });
    return true;
  }

  // POST /api/email/:accountId/tasks/:uid/category — agent/rule triage
  const taskCatMatch = pathname.match(/^\/api\/email\/([^/]+)\/tasks\/([^/]+)\/category$/);
  if (taskCatMatch && req.method === 'POST') {
    const accountId = decodeURIComponent(taskCatMatch[1]);
    const uid = decodeURIComponent(taskCatMatch[2]);
    collectBody(req, res, (body: string) => {
      try {
        const input = JSON.parse(body) as { category?: EmailTaskCategory };
        if (!input.category) { send(400, { ok: false, error: 'category 必填' }); return; }
        const task = setEmailTaskCategory(getDataPath(), accountId, uid, input.category);
        if (!task) { send(404, { ok: false, error: '任务不存在' }); return; }
        send(200, { ok: true, data: task });
      } catch (e) {
        send(400, { ok: false, error: errMsg(e) });
      }
    });
    return true;
  }

  // POST /api/email/:accountId/tasks/:uid/decision — employee judgment
  const taskDecisionMatch = pathname.match(/^\/api\/email\/([^/]+)\/tasks\/([^/]+)\/decision$/);
  if (taskDecisionMatch && req.method === 'POST') {
    const accountId = decodeURIComponent(taskDecisionMatch[1]);
    const uid = decodeURIComponent(taskDecisionMatch[2]);
    collectBody(req, res, (body: string) => {
      try {
        const input = JSON.parse(body) as {
          summary?: string; suggestedAction?: string; reason?: string;
          handled?: boolean; source?: 'agent' | 'rule' | 'user';
        };
        if (!input.summary && !input.suggestedAction) {
          send(400, { ok: false, error: 'summary 或 suggestedAction 必填' });
          return;
        }
        const task = recordEmailTaskDecision(getDataPath(), accountId, uid, {
          summary: String(input.summary ?? ''),
          suggestedAction: String(input.suggestedAction ?? ''),
          reason: String(input.reason ?? ''),
          handled: input.handled,
          source: input.source,
        });
        if (!task) { send(404, { ok: false, error: '任务不存在' }); return; }
        send(200, { ok: true, data: task });
      } catch (e) {
        send(400, { ok: false, error: errMsg(e) });
      }
    });
    return true;
  }

  // DELETE /api/email/:accountId/tasks/:uid
  const taskDelMatch = pathname.match(/^\/api\/email\/([^/]+)\/tasks\/([^/]+)$/);
  if (taskDelMatch && req.method === 'DELETE') {
    const accountId = decodeURIComponent(taskDelMatch[1]);
    const uid = decodeURIComponent(taskDelMatch[2]);
    removeEmailTask(getDataPath(), accountId, uid);
    send(200, { ok: true });
    return true;
  }

  // POST /api/email/:accountId/tasks/:uid/respond — user decision on the
  // employee's suggestion (approve / reject / ignore). Records the sender
  // preference (偏好模型 v1) and updates the task state.
  const taskRespondMatch = pathname.match(/^\/api\/email\/([^/]+)\/tasks\/([^/]+)\/respond$/);
  if (taskRespondMatch && req.method === 'POST') {
    const accountId = decodeURIComponent(taskRespondMatch[1]);
    const uid = decodeURIComponent(taskRespondMatch[2]);
    collectBody(req, res, (body: string) => {
      try {
        const input = JSON.parse(body) as {
          action?: UserDecisionAction;
          sender?: string;
          category?: string;
        };
        const action = input.action;
        if (action !== 'approved' && action !== 'rejected' && action !== 'ignored' && action !== 'handled') {
          send(400, { ok: false, error: 'action 必填（approved/rejected/ignored/handled）' });
          return;
        }
        // Record sender preference (best-effort — sender may be unknown)
        if (input.sender) {
          recordSenderPreference(getDataPath(), accountId, input.sender, action, input.category);
        }
        // Map the user's decision to a task state
        const state: EmailTaskState =
          action === 'approved' ? 'handled' :
          action === 'rejected' ? 'ignored' :
          action === 'ignored' ? 'ignored' :
          'handled';
        const task = setEmailTaskState(getDataPath(), accountId, uid, state);
        if (!task) { send(404, { ok: false, error: '任务不存在' }); return; }
        appendEmailActivity(getDataPath, {
          accountId,
          kind: action === 'approved' ? 'reply' : 'system',
          title: action === 'approved'
            ? `已批准处理：${task.subject}`
            : `已${action === 'rejected' ? '否决' : '忽略'}：${task.subject}`,
          detail: task.decision?.suggestedAction,
          uid,
        });
        send(200, { ok: true, data: task });
      } catch (e) {
        send(400, { ok: false, error: errMsg(e) });
      }
    });
    return true;
  }

  // ── Sender preferences (偏好模型 v1) ────────────────────────────────
  const prefsMatch = pathname.match(/^\/api\/email\/([^/]+)\/preferences$/);
  if (prefsMatch && req.method === 'GET') {
    const accountId = decodeURIComponent(prefsMatch[1]);
    send(200, { ok: true, data: getAllPreferences(getDataPath(), accountId) });
    return true;
  }

  // ── Daily brief (每日简报) ───────────────────────────────────────────
  const briefMatch = pathname.match(/^\/api\/email\/([^/]+)\/brief$/);
  if (briefMatch && req.method === 'GET') {
    const accountId = decodeURIComponent(briefMatch[1]);
    const tasks = getEmailTasks(getDataPath(), accountId);
    const needs = tasks.filter((t) => t.state === 'new' || t.state === 'pending' || t.state === 'escalated');
    const handled = tasks.filter((t) => t.state === 'handled' || t.state === 'ignored');
    const risk = tasks.filter((t) => t.category === 'risk' && (t.state === 'new' || t.state === 'pending'));
    const opportunity = tasks.filter((t) => t.category === 'opportunity' && (t.state === 'new' || t.state === 'pending'));
    send(200, {
      ok: true,
      data: {
        generated_at: Date.now(),
        total: tasks.length,
        needs_attention: needs.length,
        handled: handled.length,
        risk: risk.length,
        opportunity: opportunity.length,
        needs: needs.slice(0, 10).map((t) => ({
          uid: t.uid,
          subject: t.subject,
          from: t.from,
          category: t.category,
          state: t.state,
          decision: t.decision,
        })),
      },
    });
    return true;
  }

  // ── Send (must be pre-authorized by the page) ───────────────────────
  const sendMatch = pathname.match(/^\/api\/email\/([^/]+)\/send$/);
  if (sendMatch && req.method === 'POST') {
    const accountId = decodeURIComponent(sendMatch[1]);
    collectBody(req, res, (body: string) => {
      try {
        const input = JSON.parse(body) as { to?: string; subject?: string; text?: string; cc?: string; bcc?: string };
        if (!input.to || !input.subject) {
          send(400, { ok: false, error: 'to 和 subject 必填' });
          return;
        }
        void ctx.agentService.email
          .sendMessage(accountId, {
            to: input.to,
            subject: input.subject,
            text: input.text ?? '',
            cc: input.cc,
            bcc: input.bcc,
          })
          .then((result) => {
            if (result.ok) {
              appendEmailActivity(getDataPath, {
                accountId,
                kind: 'send',
                title: `已发送：${input.subject}`,
                detail: `收件人：${input.to}`,
              });
              send(200, { ok: true, data: result });
            } else {
              send(500, { ok: false, error: result.error || '发送失败' });
            }
          })
          .catch((e: unknown) => send(500, { ok: false, error: errMsg(e) }));
      } catch (e) {
        send(400, { ok: false, error: errMsg(e) });
      }
    });
    return true;
  }

  // ── Generic id helper (unused placeholder to keep generateId referenced) ──
  void generateId;
  send(404, { ok: false, error: 'Unknown email endpoint' });
  return true;
});
