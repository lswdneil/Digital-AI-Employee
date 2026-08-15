/**
 * DetailsPanel — 右侧上下文详情栏。
 *
 * 交互（mockup 已确认）：左缘「»」手柄折叠；折叠后中栏右侧浮出「« 上下文详情」胶囊。
 * 数据：工作区文件树接真实数据（ipcBridge.workspace.getWorkspace）；
 *       上下文用量/Agent 计划 待数据源（token 统计、plan 消息）。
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
        <div className={styles.placeholder}>任务计划 · 待数据源</div>
      </div>
    </aside>
  );
};

export default DetailsPanel;
