/**
 * 任务中心 — 聚合定时任务与最近会话的全景看板（P5）。
 * 数据源（真实数据，无伪造状态）：
 * - 定时任务：cron jobs（enabled + state.last_status + next_run_at_ms）
 * - 最近会话：ConversationHistoryContext.conversations
 * 点击卡片跳转到对应工作台。
 */
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useConversationHistoryContext } from '@/renderer/hooks/context/ConversationHistoryContext';
import { useAllCronJobs } from '@/renderer/pages/cron/useCronJobs';
import classNames from 'classnames';
import styles from './index.module.css';

const formatDateTime = (ts: number): string => {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86400000);
  const hm = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
  return diffDays === 0 ? `今天 ${hm}` : diffDays === 1 ? `昨天 ${hm}` : `${d.getMonth() + 1}-${d.getDate()} ${hm}`;
};

const TasksPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { conversations } = useConversationHistoryContext();
  const { jobs: cronJobs = [] } = useAllCronJobs();

  const scheduledJobs = useMemo(
    () => cronJobs.filter((j) => j.enabled && j.state.last_status !== 'error' && j.state.last_status !== 'missed'),
    [cronJobs]
  );
  const attentionJobs = useMemo(
    () => cronJobs.filter((j) => j.enabled && (j.state.last_status === 'error' || j.state.last_status === 'missed')),
    [cronJobs]
  );
  const recentConversations = useMemo(
    () =>
      [...(conversations ?? [])]
        .sort((a, b) => (b.modified_at ?? b.created_at ?? 0) - (a.modified_at ?? a.created_at ?? 0))
        .slice(0, 10),
    [conversations]
  );

  const title = (c: (typeof conversations)[number]): string => c.name || t('tasks.untitled', { defaultValue: '未命名会话' });

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <span className={styles.title}>{t('tasks.title', { defaultValue: '任务中心' })}</span>
        <div className={styles.statsRow}>
          <span className={classNames(styles.chip, styles.chipAcc)}>
            {t('tasks.scheduled', { defaultValue: '定时任务' })} {scheduledJobs.length}
          </span>
          <span className={classNames(styles.chip, styles.chipWarn)}>
            {t('tasks.attention', { defaultValue: '需关注' })} {attentionJobs.length}
          </span>
          <span className={classNames(styles.chip, styles.chipInfo)}>
            {t('tasks.recent', { defaultValue: '最近会话' })} {recentConversations.length}
          </span>
        </div>
      </div>

      <div className={styles.body}>
        {/* 定时任务 */}
        <div className={styles.col}>
          <div className={styles.colHead}>
            <span className={classNames(styles.dot, styles.dotRunning)} />
            {t('tasks.scheduled', { defaultValue: '定时任务' })}
            <span className={classNames(styles.count, styles.countPrimary)}>{scheduledJobs.length}</span>
          </div>
          {scheduledJobs.length === 0 && (
            <div className={styles.empty}>{t('tasks.empty', { defaultValue: '暂无启用的定时任务' })}</div>
          )}
          {scheduledJobs.map((job) => (
            <div key={job.id} className={styles.card} onClick={() => navigate('/scheduled')}>
              <div className={styles.cardTitle}>{job.name}</div>
              <div className={styles.cardMeta}>
                <span className={classNames(styles.tag, styles.tagOk)}>{t('tasks.enabled', { defaultValue: '已启用' })}</span>
                {job.state.next_run_at_ms ? (
                  <span>{t('tasks.nextRun', { defaultValue: '下次' })} {formatDateTime(job.state.next_run_at_ms)}</span>
                ) : (
                  <span>{t('tasks.noNextRun', { defaultValue: '待运行' })}</span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* 需关注 */}
        <div className={styles.col}>
          <div className={styles.colHead}>
            <span className={classNames(styles.dot, styles.dotAttention)} />
            {t('tasks.attention', { defaultValue: '需关注' })}
            <span className={classNames(styles.count, styles.countWarn)}>{attentionJobs.length}</span>
          </div>
          {attentionJobs.length === 0 && (
            <div className={styles.empty}>{t('tasks.allGood', { defaultValue: '一切正常，无需关注' })}</div>
          )}
          {attentionJobs.map((job) => (
            <div key={job.id} className={styles.card} onClick={() => navigate('/scheduled')}>
              <div className={styles.cardTitle}>{job.name}</div>
              <div className={styles.cardMeta}>
                <span className={classNames(styles.tag, styles.tagWarn)}>
                  {job.state.last_status === 'missed'
                    ? t('tasks.missed', { defaultValue: '已错过' })
                    : t('tasks.error', { defaultValue: '执行出错' })}
                </span>
                {job.state.last_error ? <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{job.state.last_error}</span> : null}
              </div>
            </div>
          ))}
        </div>

        {/* 最近会话 */}
        <div className={styles.col}>
          <div className={styles.colHead}>
            <span className={classNames(styles.dot, styles.dotRecent)} />
            {t('tasks.recent', { defaultValue: '最近会话' })}
            <span className={classNames(styles.count, styles.countInfo)}>{recentConversations.length}</span>
          </div>
          {recentConversations.length === 0 && (
            <div className={styles.empty}>{t('tasks.noConversations', { defaultValue: '暂无会话' })}</div>
          )}
          {recentConversations.map((c) => (
            <div key={c.id} className={styles.card} onClick={() => navigate(`/conversation/${c.id}`)}>
              <div className={styles.cardTitle}>{title(c)}</div>
              <div className={styles.cardMeta}>
                <span className={classNames(styles.tag, styles.tagInfo)}>
                  {t('tasks.conversation', { defaultValue: '对话' })}
                </span>
                <span>{formatDateTime(c.modified_at ?? c.created_at)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default TasksPage;
