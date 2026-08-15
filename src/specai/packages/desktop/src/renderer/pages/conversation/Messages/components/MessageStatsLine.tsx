/**
 * MessageStatsLine — 本回合 token 统计行（D+B）。
 * 数据来自 conversation.extra.last_token_usage（后端 finish 事件携带的真实 usage）。
 */
import React from 'react';
import styles from './MessageStatsLine.module.css';

const formatTokens = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

const MessageStatsLine: React.FC<{
  totalTokens: number;
  inputTokens?: number;
  outputTokens?: number;
}> = ({ totalTokens, inputTokens, outputTokens }) => (
  <div className={styles.stats}>
    <span>
      合计 <b>{formatTokens(totalTokens)}</b>
    </span>
    {typeof inputTokens === 'number' && inputTokens > 0 && (
      <span>
        输入 <b>{formatTokens(inputTokens)}</b>
      </span>
    )}
    {typeof outputTokens === 'number' && outputTokens > 0 && (
      <span>
        输出 <b>{formatTokens(outputTokens)}</b>
      </span>
    )}
    <span className={styles.label}>tokens · 本回合</span>
  </div>
);

export default MessageStatsLine;
