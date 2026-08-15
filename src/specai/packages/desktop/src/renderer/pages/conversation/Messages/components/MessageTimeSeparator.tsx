/**
 * MessageTimeSeparator — 消息时间轴分隔线。
 * 同一会话中相隔较久的消息之间显示（间隔阈值由 MessageList 控制）。
 * 语言无关的格式化：今天只显示 HH:MM，更早显示 MM-DD HH:MM。
 */
import React from 'react';
import styles from './MessageTimeSeparator.module.css';

const formatTime = (d: Date): string =>
  d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });

const MessageTimeSeparator: React.FC<{ timestamp: number }> = ({ timestamp }) => {
  const d = new Date(timestamp);
  const now = new Date();
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86400000);

  const dayPrefix = diffDays === 0 ? '' : `${d.getMonth() + 1}-${d.getDate()} `;
  const label = `${dayPrefix}${formatTime(d)}`;

  return (
    <div className={styles.separator}>
      <span className={styles.line} />
      <span className={styles.text}>{label}</span>
      <span className={styles.line} />
    </div>
  );
};

export default MessageTimeSeparator;
