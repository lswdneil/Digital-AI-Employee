/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * TaskPanel — the "事务工作台" for the mail digital employee (Phase A + B).
 *
 * Every tracked mail is a task with state + category + the employee's
 * decision (summary / suggested action / reason). When the employee proposes
 * an action the user can APPROVE / REJECT / EDIT from the decision card:
 *   • approve  → records sender preference (偏好模型) + marks handled
 *   • reject   → records preference + ignores
 *   • edit/reply → opens the compose modal prefilled with the suggestion
 * A daily brief banner sits on top (P4-B 每日简报).
 */

import { Button, Empty, Spin, Tag, Tooltip } from '@arco-design/web-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ipcBridge } from '@/common';
import type { IEmailTask } from '@/common/adapter/ipcBridge';
import EmailComposeModal from './EmailComposeModal';

interface TaskPanelProps {
  accountId: string;
}

interface DailyBrief {
  generated_at: number;
  needs_attention: number;
  handled: number;
  risk: number;
  opportunity: number;
}

const CATEGORY_COLOR: Record<string, string> = {
  transactional: 'orange',
  relational: 'blue',
  informational: 'gray',
  opportunity: 'green',
  risk: 'red',
  junk: 'gray',
  subscription: 'purple',
  unknown: 'gray',
};

const STATE_COLOR: Record<string, string> = {
  new: 'arcoblue',
  pending: 'orange',
  handled: 'green',
  ignored: 'gray',
  escalated: 'red',
};

const CATEGORY_LABEL = (t: (k: string, o?: { defaultValue?: string }) => string) =>
  ({ transactional: t('email.catTransactional', { defaultValue: '事务' }), relational: t('email.catRelational', { defaultValue: '关系' }), informational: t('email.catInformational', { defaultValue: '信息' }), opportunity: t('email.catOpportunity', { defaultValue: '机会' }), risk: t('email.catRisk', { defaultValue: '风险' }), junk: t('email.catJunk', { defaultValue: '垃圾' }), subscription: t('email.catSubscription', { defaultValue: '订阅' }), unknown: t('email.catUnknown', { defaultValue: '未分类' }) } as Record<string, string>);

const STATE_LABEL = (t: (k: string, o?: { defaultValue?: string }) => string) =>
  ({ new: t('email.stateNew', { defaultValue: '新' }), pending: t('email.statePending', { defaultValue: '待你决策' }), handled: t('email.stateHandled', { defaultValue: '已处理' }), ignored: t('email.stateIgnored', { defaultValue: '已忽略' }), escalated: t('email.stateEscalated', { defaultValue: '需升级' }) } as Record<string, string>);

const fmtTime = (ts: number): string => {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const TaskPanel: React.FC<TaskPanelProps> = ({ accountId }) => {
  const { t } = useTranslation();
  const [tasks, setTasks] = useState<IEmailTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'needs' | 'handled'>('needs');
  const [brief, setBrief] = useState<DailyBrief | null>(null);
  const [compose, setCompose] = useState<{ visible: boolean; to?: string; subject?: string }>({ visible: false });

  const load = useCallback(async () => {
    if (!accountId) {
      setTasks([]);
      setBrief(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      // Sync the live mailbox into the task store first (rule-based silent
      // handling applies), then read tasks back.
      const mails = await ipcBridge.email.listMessages.invoke({ accountId, limit: 50 }).catch((): never[] => []);
      if (Array.isArray(mails) && mails.length > 0) {
        await ipcBridge.email.syncTasks.invoke({
          accountId,
          mails: mails.map((m) => ({ uid: m.uid, subject: m.subject, from: m.from, date: m.date })),
        }).catch(() => {});
      }
      const [list, briefRes] = await Promise.all([
        ipcBridge.email.listTasks.invoke({ accountId }),
        ipcBridge.email.getDailyBrief.invoke({ accountId }).catch((): null => null),
      ]);
      setTasks(Array.isArray(list) ? list : []);
      if (briefRes) setBrief(briefRes);
    } catch {
      setTasks([]);
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Refresh on new-mail events + live daily brief broadcasts
  useEffect(() => {
    const unsubMail = ipcBridge.email.newMail.on((evt) => {
      if (evt.account_id === accountId) void load();
    });
    const unsubBrief = ipcBridge.email.dailyBrief.on(() => void load());
    return () => {
      unsubMail();
      unsubBrief();
    };
  }, [accountId, load]);

  const visible = useMemo(() => {
    if (filter === 'needs') {
      return tasks.filter((t) => t.state === 'new' || t.state === 'pending' || t.state === 'escalated');
    }
    if (filter === 'handled') {
      return tasks.filter((t) => t.state === 'handled' || t.state === 'ignored');
    }
    return tasks;
  }, [tasks, filter]);

  /** User decision on the employee's suggestion — records preference + state. */
  const respond = useCallback(
    async (task: IEmailTask, action: 'approved' | 'rejected' | 'ignored' | 'handled') => {
      try {
        await ipcBridge.email.respondTask.invoke({
          accountId,
          uid: task.uid,
          action,
          sender: task.from,
          category: task.category,
        });
        await load();
      } catch { /* ignore */ }
    },
    [accountId, load]
  );

  /** Approve a reply suggestion → open compose prefilled with the target. */
  const handleApproveWithReply = useCallback(
    (task: IEmailTask) => {
      const target = (task.from || '').replace(/^.*<([^>]+)>.*$/, '$1').trim();
      setCompose({ visible: true, to: target || task.from, subject: task.decision?.suggestedAction?.includes('回复') ? `Re: ${task.subject}` : '' });
      void respond(task, 'approved');
    },
    [respond]
  );

  if (loading) {
    return (
      <div className='h-full flex items-center justify-center'>
        <Spin />
      </div>
    );
  }

  return (
    <div className='h-full flex flex-col'>
      {/* Daily brief banner */}
      {brief && brief.needs_attention > 0 && (
        <div className='shrink-0 mx-16px mt-12px px-14px py-10px rd-10px bg-primary-1 border-1 border-solid border-primary-3 flex items-center gap-10px'>
          <span className='text-18px'>📋</span>
          <div className='flex-1 text-12px leading-5 text-t-primary'>
            <span className='font-500'>
              {t('email.briefToday', { defaultValue: '今日简报' })}：
            </span>
            {t('email.briefBody', {
              defaultValue: '{{needs}} 件待你决策，{{risk}} 件风险，{{opp}} 件机会，已处理 {{handled}} 件',
              needs: brief.needs_attention,
              risk: brief.risk,
              opp: brief.opportunity,
              handled: brief.handled,
            })}
          </div>
          <Button size='mini' onClick={() => void load()}>
            {t('email.briefRefresh', { defaultValue: '刷新' })}
          </Button>
        </div>
      )}

      {/* Filter bar */}
      <div className='shrink-0 flex items-center gap-8px px-16px py-8px border-b-1 border-solid border-2'>
        {([
          ['needs', t('email.taskNeedsMe', { defaultValue: '待你处理' })],
          ['handled', t('email.taskHandled', { defaultValue: '已处理' })],
          ['all', t('email.taskAll', { defaultValue: '全部' })],
        ] as const).map(([key, label]) => (
          <Button
            key={key}
            size='mini'
            type={filter === key ? 'primary' : 'secondary'}
            onClick={() => setFilter(key)}
          >
            {label}
          </Button>
        ))}
        <div className='ml-auto text-11px text-t-tertiary'>
          {visible.length} / {tasks.length}
        </div>
      </div>

      {/* Task list */}
      <div className='flex-1 min-h-0 overflow-y-auto px-16px py-12px'>
        {visible.length === 0 ? (
          <div className='h-full flex items-center justify-center'>
            <Empty description={t('email.taskEmpty', { defaultValue: '暂无待处理事项' })} />
          </div>
        ) : (
          visible.map((task) => (
            <div
              key={String(task.uid)}
              className='mb-10px px-14px py-12px rd-10px bg-2 border-1 border-solid border-2'
            >
              <div className='flex items-center gap-8px mb-6px'>
                <Tag color={CATEGORY_COLOR[task.category] ?? 'gray'} size='small'>
                  {CATEGORY_LABEL(t)[task.category] ?? task.category}
                </Tag>
                <Tag color={STATE_COLOR[task.state] ?? 'gray'} size='small'>
                  {STATE_LABEL(t)[task.state] ?? task.state}
                </Tag>
                <span className='text-11px text-t-tertiary ml-auto'>{fmtTime(task.updated_at)}</span>
              </div>
              <div className='text-13px font-500 text-t-primary truncate'>{task.subject || t('email.noSubject', { defaultValue: '(无主题)' })}</div>
              <div className='text-11px text-t-tertiary truncate'>{task.from}</div>

              {/* Employee decision card */}
              {task.decision && (
                <div className='mt-8px px-10px py-8px rd-8px bg-fill-1 text-12px leading-5'>
                  <div className='text-t-secondary'>
                    <span className='font-500'>💡 {t('email.taskDecision', { defaultValue: '员工判断' })}：</span>
                    {task.decision.summary}
                  </div>
                  <div className='text-t-primary mt-2px'>
                    <span className='font-500'>→ {t('email.taskSuggested', { defaultValue: '建议' })}：</span>
                    {task.decision.suggestedAction}
                  </div>
                  {task.decision.reason && (
                    <div className='text-t-tertiary mt-2px'>{task.decision.reason}</div>
                  )}
                </div>
              )}

              {/* Decision-card actions (授权) */}
              {(task.state === 'pending' || task.state === 'new') && task.decision && (
                <div className='flex items-center gap-8px mt-8px'>
                  <Button size='mini' type='primary' status='success' onClick={() => void respond(task, 'approved')}>
                    {t('email.taskApprove', { defaultValue: '批准' })}
                  </Button>
                  {task.decision.suggestedAction.toLowerCase().includes('回复') && (
                    <Button size='mini' type='primary' onClick={() => handleApproveWithReply(task)}>
                      {t('email.taskApproveAndReply', { defaultValue: '批准并回复' })}
                    </Button>
                  )}
                  <Button size='mini' status='danger' onClick={() => void respond(task, 'rejected')}>
                    {t('email.taskReject', { defaultValue: '否决' })}
                  </Button>
                  <Tooltip content={t('email.taskDecideLaterHint', { defaultValue: '稍后决定' })}>
                    <Button size='mini' onClick={() => void ipcBridge.email.setTaskState.invoke({ accountId, uid: task.uid, state: 'pending' }).then(() => load())}>
                      {t('email.taskLater', { defaultValue: '稍后' })}
                    </Button>
                  </Tooltip>
                </div>
              )}

              {/* Manual actions */}
              {!task.decision && (
                <div className='flex items-center gap-8px mt-8px'>
                  {task.state !== 'handled' && (
                    <Button size='mini' status='success' onClick={() => void respond(task, 'handled')}>
                      {t('email.taskMarkHandled', { defaultValue: '标记已处理' })}
                    </Button>
                  )}
                  {task.state !== 'ignored' && (
                    <Button size='mini' onClick={() => void respond(task, 'ignored')}>
                      {t('email.taskMarkIgnored', { defaultValue: '忽略' })}
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <EmailComposeModal
        visible={compose.visible}
        accountId={accountId}
        initial={{ to: compose.to, subject: compose.subject }}
        onClose={() => setCompose({ visible: false })}
        onSent={() => void load()}
      />
    </div>
  );
};

export default TaskPanel;
