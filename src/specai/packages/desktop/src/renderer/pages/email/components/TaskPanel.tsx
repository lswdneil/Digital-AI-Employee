/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * TaskPanel — the "事务工作台" for the mail digital employee (Phase A).
 *
 * Shows every tracked mail as a task with its state (new/pending/handled/
 * ignored/escalated) and, once the employee has judged it, the decision
 * (summary / suggested action / reason). Tasks needing the user's attention
 * surface first. This is the shift from "unread mail" to "what needs me".
 */

import { Button, Empty, Spin, Tag } from '@arco-design/web-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ipcBridge } from '@/common';
import type { IEmailTask } from '@/common/adapter/ipcBridge';

interface TaskPanelProps {
  accountId: string;
}

const CATEGORY_LABEL: Record<string, string> = {
  transactional: '事务',
  relational: '关系',
  informational: '信息',
  opportunity: '机会',
  risk: '风险',
  junk: '垃圾',
  subscription: '订阅',
  unknown: '未分类',
};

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

const STATE_LABEL: Record<string, string> = {
  new: '新',
  pending: '待你决策',
  handled: '已处理',
  ignored: '已忽略',
  escalated: '需升级',
};

const STATE_COLOR: Record<string, string> = {
  new: 'arcoblue',
  pending: 'orange',
  handled: 'green',
  ignored: 'gray',
  escalated: 'red',
};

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

  const load = useCallback(async () => {
    if (!accountId) {
      setTasks([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await ipcBridge.email.listTasks.invoke({ accountId });
      setTasks(Array.isArray(list) ? list : []);
    } catch {
      setTasks([]);
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Refresh when the account changes or a new-mail event arrives
  useEffect(() => {
    return ipcBridge.email.newMail.on((evt) => {
      if (evt.account_id === accountId) void load();
    });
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

  const setState = useCallback(
    async (uid: string | number, state: IEmailTask['state']) => {
      try {
        await ipcBridge.email.setTaskState.invoke({ accountId, uid, state });
        await load();
      } catch { /* ignore */ }
    },
    [accountId, load]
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
                  {CATEGORY_LABEL[task.category] ?? task.category}
                </Tag>
                <Tag color={STATE_COLOR[task.state] ?? 'gray'} size='small'>
                  {STATE_LABEL[task.state] ?? task.state}
                </Tag>
                <span className='text-11px text-t-tertiary ml-auto'>{fmtTime(task.updated_at)}</span>
              </div>
              <div className='text-13px font-500 text-t-primary truncate'>{task.subject || '(无主题)'}</div>
              <div className='text-11px text-t-tertiary truncate'>{task.from}</div>

              {/* Employee decision */}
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

              {/* Actions */}
              <div className='flex items-center gap-8px mt-8px'>
                {task.state === 'new' && (
                  <Button size='mini' type='primary' onClick={() => void setState(task.uid, 'pending')}>
                    {t('email.taskMarkPending', { defaultValue: '标记待处理' })}
                  </Button>
                )}
                {task.state !== 'handled' && (
                  <Button size='mini' status='success' onClick={() => void setState(task.uid, 'handled')}>
                    {t('email.taskMarkHandled', { defaultValue: '标记已处理' })}
                  </Button>
                )}
                {task.state !== 'ignored' && (
                  <Button size='mini' onClick={() => void setState(task.uid, 'ignored')}>
                    {t('email.taskMarkIgnored', { defaultValue: '忽略' })}
                  </Button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default TaskPanel;
