/**
 * MessageStatsLine — 本回合 token 统计行（D+B）。
 * 数据来自 conversation.extra.last_token_usage（后端 finish 事件携带的真实 usage）。
 */
import React from 'react';
import styles from './MessageStatsLine.module.css';

const formatTokens = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const formatCost = (c: unknown): string => {
  if (typeof c === 'number') return `¥${c.toFixed(5)}`;
  if (c && typeof c === 'object') {
    const o = c as { input?: number; output?: number; cacheRead?: number };
    const total = (o.input ?? 0) + (o.output ?? 0) + (o.cacheRead ?? 0);
    if (total > 0) return `¥${total.toFixed(5)}`;
  }
  return '';
};

const MessageStatsLine: React.FC<{
  totalTokens: number;
  inputTokens?: number;
  outputTokens?: number;
  cost?: unknown;
}> = ({ totalTokens, inputTokens, outputTokens, cost }) => {
  const costText = formatCost(cost);
  return (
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
      {costText && (
        <span>
          成本 <b>{costText}</b>
        </span>
      )}
      <span className={styles.label}>tokens · 本回合</span>
    </div>
  );
};

export default MessageStatsLine;
