/**
 * MessageStatsLine — 本回合 token/耗时统计行（D+B）。
 * 数据来自 conversation.extra.last_token_usage（后端 finish 事件携带的真实 usage）
 * + last_runtime_stats（后端从 Pi 生命周期事件折算的 turns/steps/llm/tool 耗时）。
 * 数据项按 D+B 语义色着色：轮次/步数=中性、耗时=warning、输入=info、输出/吞吐=success、成本=brand。
 */
import React from 'react';
import styles from './MessageStatsLine.module.css';

const formatTokens = (n: number): string => {
  if (n < 1_000) return String(n);
  if (n < 1_000_000) {
    const v = n / 1_000;
    return `${v >= 100 ? Math.round(v) : Math.round(v * 10) / 10}K`;
  }
  const v = n / 1_000_000;
  return `${v >= 100 ? Math.round(v) : Math.round(v * 10) / 10}M`;
};

const formatDuration = (ms: number): string => {
  const s = ms / 1_000;
  if (s < 60) return `${Math.round(s * 10) / 10}s`;
  const whole = Math.round(s);
  return `${Math.floor(whole / 60)}m${whole % 60}s`;
};

const formatCost = (c: unknown): string => {
  if (typeof c === 'number') return `¥${c.toFixed(5)}`;
  if (c && typeof c === 'object') {
    const o = c as { input?: number; output?: number; cacheRead?: number };
    const total = (o.input ?? 0) + (o.output ?? 0) + (o.cacheRead ?? 0);
    if (total > 0) return `¥${total.toFixed(5)}`;
  }
  return '';
};

export interface RuntimeStats {
  turns: number;
  steps: number;
  llmMs: number;
  toolMs: number;
  outputTokens: number;
}

const MessageStatsLine: React.FC<{
  totalTokens: number;
  inputTokens?: number;
  outputTokens?: number;
  cost?: unknown;
  runtimeStats?: RuntimeStats;
}> = ({ totalTokens, inputTokens, outputTokens, cost, runtimeStats }) => {
  const costText = formatCost(cost);

  // dsh 风格分组：`N 轮 · M 步 | 输入 X · 输出 Y | 耗时 ...`（组内 · 分隔，组间 | 分隔）
  const groups: React.ReactNode[] = [];

  if (runtimeStats && (runtimeStats.steps > 0 || runtimeStats.turns > 0)) {
    groups.push(
      <span key='counts' className={styles.groupCounts}>
        {runtimeStats.turns} 轮 · {runtimeStats.steps} 步
      </span>
    );
    const durations: string[] = [];
    if (runtimeStats.llmMs > 0) durations.push(`模型 ${formatDuration(runtimeStats.llmMs)}`);
    if (runtimeStats.toolMs > 0) durations.push(`工具 ${formatDuration(runtimeStats.toolMs)}`);
    if (durations.length > 0) {
      groups.push(
        <span key='durations' className={styles.groupDurations}>
          {durations.join(' · ')}
        </span>
      );
    }
  }

  groups.push(
    <span key='tokens' className={styles.groupTokens}>
      输入 <b className={styles.input}>{formatTokens(inputTokens ?? 0)}</b>
      {' · '}
      输出 <b className={styles.output}>{formatTokens(outputTokens ?? 0)}</b>
      {runtimeStats && runtimeStats.outputTokens > 0 && runtimeStats.llmMs > 0 ? (
        <span className={styles.throughput}>
          {' · '}
          {formatTokens(Math.round((runtimeStats.outputTokens / (runtimeStats.llmMs / 1000)) * 10) / 10)}
          tok/s
        </span>
      ) : null}
    </span>
  );

  if (costText) {
    groups.push(
      <span key='cost' className={styles.groupCost}>
        成本 <b className={styles.cost}>{costText}</b>
      </span>
    );
  }

  return (
    <div className={styles.stats}>
      {groups.map((group, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span className={styles.sep} aria-hidden>|</span>}
          {group}
        </React.Fragment>
      ))}
      <span className={styles.label}>tokens · 本回合</span>
    </div>
  );
};

export default MessageStatsLine;
