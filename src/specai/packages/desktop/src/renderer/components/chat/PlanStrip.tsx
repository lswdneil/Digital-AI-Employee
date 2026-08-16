/**
 * PlanStrip — composer 上方的计划状态条（dsh TodoPanel 等价物，D+B）。
 *
 * 数据源：后端 `/api/conversations/:id/messages` 中最近的 `type:'plan'`
 * 消息（ACP 会话管道实时更新 entries：pending/in_progress/completed）。
 * 空计划（或 Pi 平台无 plan 消息）时不渲染。
 */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './PlanStrip.module.css';

interface PlanEntry {
  content: string;
  status?: 'pending' | 'in_progress' | 'completed';
  priority?: 'low' | 'medium' | 'high';
}

interface PlanStripProps {
  conversation_id: string;
}

const PlanStrip: React.FC<PlanStripProps> = ({ conversation_id }) => {
  const { t } = useTranslation();
  const [entries, setEntries] = useState<PlanEntry[] | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setEntries(null);
    setCollapsed(false);

    const load = async () => {
      const port = (window as unknown as { __backendPort?: number }).__backendPort;
      if (!port) return;
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/conversations/${conversation_id}/messages`);
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as { data?: { items?: Array<{ type?: string; content?: { entries?: PlanEntry[] } }> } };
        const items = json.data?.items ?? [];
        // 取最近一条 plan 消息（消息列表按时间序，最后一个 plan 即最新）
        let latest: PlanEntry[] | null = null;
        for (const m of items) {
          if (m.type === 'plan' && m.content?.entries?.length) {
            latest = m.content.entries;
          }
        }
        if (!cancelled) setEntries(latest);
      } catch {
        if (!cancelled) setEntries(null);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [conversation_id]);

  if (!entries || entries.length === 0) {
    return null;
  }

  const doneCount = entries.filter((e) => e.status === 'completed').length;
  const inProgress = entries.some((e) => e.status === 'in_progress');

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
                  {status === 'completed' ? '✓' : status === 'in_progress' ? (inProgress ? '◐' : '○') : '○'}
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
