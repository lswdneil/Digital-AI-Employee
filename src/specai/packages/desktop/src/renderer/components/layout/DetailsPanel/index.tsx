/**
 * DetailsPanel — 右侧上下文详情栏。
 *
 * 交互（mockup 已确认）：左缘「»」手柄折叠；折叠后中栏右侧浮出「« 上下文详情」胶囊。
 * 数据：工作区文件树（ipcBridge.workspace.getWorkspace）、Agent 计划（后端 plan 消息）；
 *       上下文用量 待 token 数据源。
 */
import classNames from 'classnames';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import useSWR from 'swr';
import { ipcBridge } from '@/common';
import { useConversationHistoryContext } from '@/renderer/hooks/context/ConversationHistoryContext';
import type { IDirOrFile } from '@/common/adapter/ipcBridge';
import styles from './DetailsPanel.module.css';

const STORAGE_KEY = 'ui.detailsPanelCollapsed';

/** plan 消息条目（对齐 MessagePlan 的数据形状） */
interface PlanEntry {
  status?: string;
  content?: string;
}
interface PlanMessage {
  type: string;
  content?: { entries?: PlanEntry[] };
}

const DetailsPanel: React.FC = () => {
  const { t } = useTranslation();
  const { id: conversationId } = useParams<{ id: string }>();
  const { conversations } = useConversationHistoryContext();
  const conversation = conversations?.find((c) => c.id === conversationId);
  // workspace 仅在 TChatConversation 联合类型的部分变体上声明，运行时总存在
  const workspace = (conversation as { workspace?: string } | undefined)?.workspace || '';

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      // ignore persistence errors
    }
  }, [collapsed]);

  // 工作区根目录文件（真实数据）
  const { data: rootEntries, isLoading: filesLoading } = useSWR(
    conversationId && workspace ? ['workspace-root', conversationId, workspace] : null,
    () => ipcBridge.conversation.getWorkspace.invoke({ conversation_id: conversationId!, workspace, path: '' }),
    { revalidateOnFocus: false }
  );
  const rootDir: IDirOrFile | undefined = rootEntries?.[0];
  const children = rootDir?.children ?? [];

  // Agent 计划（真实数据：拉取会话消息，过滤 plan 类型）
  const { data: planEntries, isLoading: planLoading } = useSWR<PlanEntry[] | null>(
    conversationId ? ['conversation-plan', conversationId] : null,
    async () => {
      const port = (window as unknown as { __backendPort?: number }).__backendPort;
      if (!port) return null;
      const res = await fetch(`http://127.0.0.1:${port}/api/conversations/${conversationId}/messages`);
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: { items?: PlanMessage[] } };
      const items = json.data?.items ?? [];
      const plan = items.find((m) => m.type === 'plan');
      return plan?.content?.entries ?? null;
    },
    { revalidateOnFocus: false }
  );

  // 上下文用量（真实数据：后端 finish 事件携带的 last_token_usage）
  const lastTokenUsage = (conversation?.extra as { last_token_usage?: { total_tokens?: number } } | undefined)?.last_token_usage;
  const totalTokens = lastTokenUsage?.total_tokens ?? 0;
  const CONTEXT_CAP = 200000; // 名义上下文窗口（mockup 200k 展示）
  const usagePct = totalTokens > 0 ? Math.min(100, Math.round((totalTokens / CONTEXT_CAP) * 100)) : 0;
  const formatTokens = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

  if (collapsed) {
    // 展开手柄：常显冰蓝呼吸灯，鼠标靠近弹出（与折叠手柄完全一致的样式，仅镜像）
    return (
      <div
        className={classNames(styles.toggleZone, styles.toggleZoneRight)}
        role='button'
        title={t('details.expandPanel', { defaultValue: '展开上下文详情' })}
        aria-label={t('details.expandPanel', { defaultValue: '展开上下文详情' })}
        onClick={() => setCollapsed(false)}
      >
        <span className={styles.breathDot} aria-hidden='true' />
        <span className={styles.chevron} aria-hidden='true'>
          «
        </span>
      </div>
    );
  }

  return (
    <aside className={styles.panel}>
      <div
        className={classNames(styles.toggleZone, styles.toggleZoneLeft)}
        role='button'
        title={t('details.collapsePanel', { defaultValue: '折叠详情栏' })}
        aria-label={t('details.collapsePanel', { defaultValue: '折叠详情栏' })}
        onClick={() => setCollapsed(true)}
      >
        <span className={styles.breathDot} aria-hidden='true' />
        <span className={styles.chevron} aria-hidden='true'>
          »
        </span>
      </div>
      <div className={styles.section}>
        <h4>{t('details.workspace', { defaultValue: '工作区' })}</h4>
        {!workspace ? (
          <div className={styles.placeholder}>{t('details.noWorkspace', { defaultValue: '当前会话无工作区' })}</div>
        ) : filesLoading ? (
          <div className={styles.placeholder}>{t('details.loading', { defaultValue: '加载中…' })}</div>
        ) : children.length === 0 ? (
          <div className={styles.placeholder}>{t('details.emptyWorkspace', { defaultValue: '工作区为空' })}</div>
        ) : (
          <div className={styles.fileList}>
            {children.map((item) => (
              <div key={item.relativePath || item.name} className={styles.fileItem}>
                <span className={styles.fileIcon}>{item.isDir ? '📁' : '📄'}</span>
                <span className={styles.fileName} title={item.relativePath}>
                  {item.name}
                </span>
                {item.isDir && <span className={styles.fileDirTag}>dir</span>}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className={styles.section}>
        <h4>{t('details.contextUsage', { defaultValue: '上下文用量' })}</h4>
        {totalTokens > 0 ? (
          <div className={styles.meter}>
            <div className={styles.meterRow}>
              <span>{t('details.usedTokens', { defaultValue: '已用 {{value}} tokens', value: formatTokens(totalTokens) })}</span>
              <span style={{ color: 'var(--info)' }}>{usagePct}%</span>
            </div>
            <div className={styles.meterBar}>
              <i style={{ width: `${usagePct}%` }} />
            </div>
            <div className={styles.meterRow}>
              <span>{t('details.nominalCap', { defaultValue: '名义上限 {{value}}', value: formatTokens(CONTEXT_CAP) })}</span>
              <span>{t('details.updatesAfterRun', { defaultValue: 'Agent 运行后更新' })}</span>
            </div>
          </div>
        ) : (
          <div className={styles.placeholder}>{t('details.noUsageData', { defaultValue: '暂无用量数据 · Agent 运行后显示' })}</div>
        )}
      </div>
      <div className={styles.section}>
        <h4>{t('details.agentPlan', { defaultValue: 'Agent 计划' })}</h4>
        {planLoading ? (
          <div className={styles.placeholder}>{t('details.loading', { defaultValue: '加载中…' })}</div>
        ) : !planEntries || planEntries.length === 0 ? (
          <div className={styles.placeholder}>{t('details.noPlan', { defaultValue: '暂无计划' })}</div>
        ) : (
          <div className={styles.planList}>
            {planEntries.map((entry, index) => {
              const done = entry.status === 'completed';
              return (
                <div key={`${index}-${entry.content?.slice(0, 8)}`} className={styles.planItem}>
                  <span className={done ? styles.planDone : styles.planPending}>{done ? '✓' : '○'}</span>
                  <span className={done ? styles.planTextDone : styles.planText}>{entry.content}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};

export default DetailsPanel;
