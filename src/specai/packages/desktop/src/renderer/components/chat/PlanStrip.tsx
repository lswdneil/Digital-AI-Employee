/**
 * PlanStrip — composer 上方的计划状态条（dsh TodoPanel 等价物，D+B）。
 *
 * 数据源：后端 `/api/conversations/:id/messages` 中最近的 `type:'plan'`
 * 消息。计划执行中 entries 状态变化（pending/in_progress/completed）由
 * 客户端 POST 落库，但后端 WS 无 plan 实时事件，因此挂载期间以轻量轮询
 * 刷新（默认 3s），仅当 entries 实际变化时重渲染。空计划不渲染。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getStoredAccessToken } from '@/renderer/services/auth/auth-storage';
import styles from './PlanStrip.module.css';

/** 轮询间隔（ms）——计划条目变化粒度足以支持任务进度展示 */
const PLAN_POLL_MS = 3000;

interface PlanEntry {
  content: string;
  status?: 'pending' | 'in_progress' | 'completed';
  priority?: 'low' | 'medium' | 'high';
}

interface PlanStripProps {
  conversation_id: string;
}

/** 深度比较两份 entries 是否等价（避免无变化时重渲染/闪烁）。 */
const sameEntries = (a: PlanEntry[] | null, b: PlanEntry[] | null): boolean => {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((entry, i) => {
    const other = b[i];
    return entry.content === other.content && (entry.status ?? 'pending') === (other.status ?? 'pending');
  });
};

const PlanStrip: React.FC<PlanStripProps> = ({ conversation_id }) => {
  const { t } = useTranslation();
  const [entries, setEntries] = useState<PlanEntry[] | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    const port = (window as unknown as { __backendPort?: number }).__backendPort;
    const token = getStoredAccessToken();
    if (!port) return;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/conversations/${conversation_id}/messages`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) return;
      const json = (await res.json()) as { data?: { items?: Array<{ type?: string; content?: { entries?: PlanEntry[] } }> } };
      const items = json.data?.items ?? [];
      // 取最近一条 plan 消息（消息列表按时间序，最后一个 plan 即最新）
      let latest: PlanEntry[] | null = null;
      for (const m of items) {
        if (m.type === 'plan' && m.content?.entries?.length) {
          latest = m.content.entries;
        }
      }
      // 仅在内容变化时更新，避免每 3s 无谓重渲染
      setEntries((prev) => (sameEntries(prev, latest) ? prev : latest));
    } catch {
      // 网络瞬断时保持现有内容，不闪空
    }
  }, [conversation_id]);

  useEffect(() => {
    let cancelled = false;
    setEntries(null);
    setCollapsed(false);
    if (timerRef.current) clearInterval(timerRef.current);

    void load();
    timerRef.current = setInterval(() => {
      if (!cancelled) void load();
    }, PLAN_POLL_MS);

    return () => {
      cancelled = true;
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [conversation_id, load]);

  if (!entries || entries.length === 0) {
    return null;
  }

  const doneCount = entries.filter((e) => e.status === 'completed').length;

  return (
    <div className={styles.strip} data-plan-strip=''>
      <button
        type='button'
        className={styles.header}
        aria-expanded={!collapsed}
        onClick={() => setCollapsed((v) => !v)}
      >
        <span className={styles.title}>
          {t('conversation.planStrip.title', { defaultValue: '计划' })}
          <span className={styles.count}>
            {doneCount}/{entries.length}
          </span>
        </span>
        <span className={styles.chevron} aria-hidden>{collapsed ? '▸' : '▾'}</span>
      </button>
      {!collapsed && (
        <ul className={styles.list}>
          {entries.map((entry, index) => {
            const status = entry.status ?? 'pending';
            return (
              <li key={`${index}-${entry.content.slice(0, 12)}`} className={styles.row}>
                <span
                  className={`${styles.glyph} ${styles['glyph_' + status]}`}
                  aria-label={t(`conversation.planStrip.status.${status}`, { defaultValue: status })}
                >
                  {status === 'completed' ? '✓' : status === 'in_progress' ? '◐' : '○'}
                </span>
                <span className={styles.text}>{entry.content}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default PlanStrip;
