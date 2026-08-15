/**
 * DetailsPanel — 右侧上下文详情栏。
 *
 * 交互（mockup 已确认）：左缘「»」手柄折叠；折叠后中栏右侧浮出「« 上下文详情」胶囊。
 * 数据：工作区文件树（ipcBridge.workspace.getWorkspace）、Agent 计划（后端 plan 消息）；
 *       上下文用量 待 token 数据源。
 */
import classNames from 'classnames';
import React, { useEffect, useState } from 'react';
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
  const { id: conversationId } = useParams<{ id: string }>();
  const { conversations } = useConversationHistoryContext();
  const conversation = conversations?.find((c) => c.id === conversationId);
  const workspace = conversation?.workspace || '';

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
    () => ipcBridge.workspace.getWorkspace.invoke({ conversation_id: conversationId!, workspace, path: '' }),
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

  if (collapsed) {
    // 展开手柄：常显冰蓝呼吸灯，鼠标靠近弹出（与折叠手柄完全一致的样式，仅镜像）
    return (
      <div
        className={classNames(styles.toggleZone, styles.toggleZoneRight)}
        role='button'
        title='展开上下文详情'
        aria-label='展开上下文详情'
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
        title='折叠详情栏'
        aria-label='折叠详情栏'
        onClick={() => setCollapsed(true)}
      >
        <span className={styles.breathDot} aria-hidden='true' />
        <span className={styles.chevron} aria-hidden='true'>
          »
        </span>
      </div>
      <div className={styles.section}>
        <h4>{workspace ? '工作区' : '工作区'}</h4>
        {!workspace ? (
          <div className={styles.placeholder}>当前会话无工作区</div>
        ) : filesLoading ? (
          <div className={styles.placeholder}>加载中…</div>
        ) : children.length === 0 ? (
          <div className={styles.placeholder}>工作区为空</div>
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
        <h4>上下文用量</h4>
        <div className={styles.placeholder}>Token 计量 · 待数据源</div>
      </div>
      <div className={styles.section}>
        <h4>Agent 计划</h4>
        {planLoading ? (
          <div className={styles.placeholder}>加载中…</div>
        ) : !planEntries || planEntries.length === 0 ? (
          <div className={styles.placeholder}>暂无计划</div>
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
