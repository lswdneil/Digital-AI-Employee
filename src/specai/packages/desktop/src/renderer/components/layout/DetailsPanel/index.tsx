/**
 * DetailsPanel — 右侧上下文详情栏（P2 骨架）。
 *
 * 交互（mockup 已确认）：
 * - 左缘「»」手柄折叠整栏；折叠后中栏右侧浮出「« 上下文详情」胶囊，点击展开
 * - 折叠状态持久化到 localStorage（key: ui.detailsPanelCollapsed）
 *
 * 内容分区为 P3 填充位（文件树复用 Workspace 组件、上下文用量接 token 统计、
 * Agent 计划接 plan 消息）。本节骨架只承载结构与交互。
 */
import classNames from 'classnames';
import React, { useEffect, useState } from 'react';
import styles from './DetailsPanel.module.css';

const STORAGE_KEY = 'ui.detailsPanelCollapsed';

const DetailsPanel: React.FC = () => {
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

  if (collapsed) {
    return (
      <button
        type='button'
        className={styles.expandBtn}
        onClick={() => setCollapsed(false)}
        title='展开上下文详情'
        aria-label='展开上下文详情'
      >
        <span className={styles.chevron}>«</span> 上下文详情
      </button>
    );
  }

  return (
    <aside className={styles.panel}>
      <button
        type='button'
        className={styles.toggle}
        onClick={() => setCollapsed(true)}
        title='折叠详情栏'
        aria-label='折叠详情栏'
      >
        »
      </button>
      <div className={styles.section}>
        <h4>工作区</h4>
        {/* P3: 复用 conversation/Workspace 的文件树组件 */}
        <div className={styles.placeholder}>文件树 · P3 接入</div>
      </div>
      <div className={styles.section}>
        <h4>上下文用量</h4>
        {/* P3: 接入 token 统计（现有统计 API/IPC） */}
        <div className={styles.placeholder}>Token 计量 · P3 接入</div>
      </div>
      <div className={styles.section}>
        <h4>Agent 计划</h4>
        {/* P3: 渲染 plan 消息类型 */}
        <div className={styles.placeholder}>任务计划 · P3 接入</div>
      </div>
    </aside>
  );
};

export default DetailsPanel;
