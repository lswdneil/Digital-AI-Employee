/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * ReviewTimeline — the employee's decision audit log for one account.
 * Combines:
 *   • task decisions (email_triage judgments: category/summary/action/reason)
 *   • activity records (sent / configured / organized …)
 * This is "why did the employee handle this the way they did", not a bare
 * operation log.
 */

import { Empty, Spin, Tag } from '@arco-design/web-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ipcBridge } from '@/common';
import type { IEmailActivity, IEmailTask } from '@/common/adapter/ipcBridge';

interface ReviewTimelineProps {
  accountId: string;
}

const CATEGORY_COLOR: Record<string, string> = {
  transactional: 'orange', relational: 'blue', informational: 'gray',
  opportunity: 'green', risk: 'red', junk: 'gray', subscription: 'purple', unknown: 'gray',
};

const KIND_ICON: Record<string, string> = {
  summarize: '📋', reply: '✉️', organize: '🗂️', send: '📤', read: '👁️', system: '⚙️',
};

interface TimelineEntry {
  id: string;
  time: number;
  kind: string;
  title: string;
  detail?: string;
  category?: string;
}

const fmtTime = (ts: number): string => {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const ReviewTimeline: React.FC<ReviewTimelineProps> = ({ accountId }) => {
  const { t } = useTranslation();
  const [activities, setActivities] = useState<IEmailActivity[]>([]);
  const [tasks, setTasks] = useState<IEmailTask[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!accountId) {
      setActivities([]);
      setTasks([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [actList, taskList] = await Promise.all([
        ipcBridge.email.listActivities.invoke({ accountId }),
        ipcBridge.email.listTasks.invoke({ accountId }),
      ]);
      setActivities(Array.isArray(actList) ? actList : []);
      setTasks(Array.isArray(taskList) ? taskList : []);
    } catch {
      setActivities([]);
      setTasks([]);
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  const entries = useMemo<TimelineEntry[]>(() => {
    const list: TimelineEntry[] = [];
    // Task decisions — the employee's judgments
    for (const task of tasks) {
      if (!task.decision) continue;
      list.push({
        id: 'task-' + String(task.uid),
        time: task.updated_at,
        kind: 'judgment',
        title: task.decision.summary || task.subject,
        detail: task.decision.suggestedAction
          ? `→ ${task.decision.suggestedAction}${task.decision.reason ? `\n（${task.decision.reason}）` : ''}`
          : task.decision.reason,
        category: task.category,
      });
    }
    // Activity records
    for (const a of activities) {
      list.push({
        id: a.id,
        time: a.created_at,
        kind: a.kind,
        title: a.title,
        detail: a.detail,
      });
    }
    return list.sort((a, b) => b.time - a.time);
  }, [tasks, activities]);

  if (loading) {
    return (
      <div className='h-full flex items-center justify-center'>
        <Spin />
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className='h-full flex items-center justify-center'>
        <Empty
          description={t('email.reviewEmpty', {
            defaultValue: '暂无邮件操作记录 — 让 1号员工 查看/整理邮件后，这里会出现时间线',
          })}
        />
      </div>
    );
  }

  return (
    <div className='h-full overflow-y-auto px-24px py-20px'>
      <div className='relative pl-20px'>
        {/* Timeline rail */}
        <div className='absolute left-6px top-0 bottom-0 w-1px bg-fill-3' />
        {entries.map((e) => (
          <div key={e.id} className='relative mb-20px'>
            <div
              className={`absolute -left-17px top-4px w-10px h-10px rd-50% ${
                e.kind === 'judgment' ? 'bg-primary-6' : 'bg-fill-4'
              }`}
            />
            <div className='text-11px text-t-tertiary mb-4px'>{fmtTime(e.time)}</div>
            <div className='flex items-center gap-8px'>
              <span className='text-15px'>{e.kind === 'judgment' ? '🧠' : (KIND_ICON[e.kind] ?? '•')}</span>
              <span className='text-13px font-500 text-t-primary'>{e.title}</span>
              {e.category && (
                <Tag color={CATEGORY_COLOR[e.category] ?? 'gray'} size='small'>
                  {e.category}
                </Tag>
              )}
            </div>
            {e.detail && <div className='mt-4px text-12px text-t-secondary whitespace-pre-wrap'>{e.detail}</div>}
          </div>
        ))}
      </div>
    </div>
  );
};

export default ReviewTimeline;

