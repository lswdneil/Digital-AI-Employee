/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * ReviewTimeline — time-ordered record of the agent's mail operations
 * (总结/回复/整理/发送) for one account, a.k.a. the AI-native mailbox review.
 */

import { Empty, Spin } from '@arco-design/web-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ipcBridge } from '@/common';
import type { IEmailActivity } from '@/common/adapter/ipcBridge';

interface ReviewTimelineProps {
  accountId: string;
}

const KIND_ICON: Record<string, string> = {
  summarize: '📋',
  reply: '✉️',
  organize: '🗂️',
  send: '📤',
  read: '👁️',
  system: '⚙️',
};

const fmtTime = (ts: number): string => {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const ReviewTimeline: React.FC<ReviewTimelineProps> = ({ accountId }) => {
  const { t } = useTranslation();
  const [activities, setActivities] = useState<IEmailActivity[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!accountId) {
      setActivities([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await ipcBridge.email.listActivities.invoke({ accountId });
      setActivities(Array.isArray(list) ? list : []);
    } catch {
      setActivities([]);
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className='h-full flex items-center justify-center'>
        <Spin />
      </div>
    );
  }

  if (activities.length === 0) {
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
        {activities.map((a) => (
          <div key={a.id} className='relative mb-20px'>
            <div className='absolute -left-17px top-4px w-10px h-10px rd-50% bg-primary-6' />
            <div className='text-11px text-t-tertiary mb-4px'>{fmtTime(a.created_at)}</div>
            <div className='flex items-center gap-8px'>
              <span className='text-15px'>{KIND_ICON[a.kind] ?? '•'}</span>
              <span className='text-13px font-500 text-t-primary'>{a.title}</span>
            </div>
            {a.detail && <div className='mt-4px text-12px text-t-secondary whitespace-pre-wrap'>{a.detail}</div>}
          </div>
        ))}
      </div>
    </div>
  );
};

export default ReviewTimeline;
