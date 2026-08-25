/**
 * MessageStatsLine — 本回合 token/耗时统计行（D+B）。
 * 数据来自 conversation.extra.last_token_usage（后端 finish 事件携带的真实 usage）
 * + last_runtime_stats（后端从 Pi 生命周期事件折算的 turns/steps/llm/tool 耗时）。
 * 数据项按 D+B 语义色着色：轮次/步数=中性、耗时=warning、输入=info、输出/吞吐=success、成本=brand。
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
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

const formatCost = (c: unknown, currencySymbol: string): string => {
  if (typeof c === 'number') return `${currencySymbol}${c.toFixed(5)}`;
  if (c && typeof c === 'object') {
    const o = c as { input?: number; output?: number; cacheRead?: number };
    const total = (o.input ?? 0) + (o.output ?? 0) + (o.cacheRead ?? 0);
    if (total > 0) return `${currencySymbol}${total.toFixed(5)}`;
  }
  return '';
};

export interface RuntimeStats {
  turns: number;
  steps: number;
  llmMs: number;
  toolMs: number;
  outputTokens: number;
  cacheRead?: number;
  cacheWrite?: number;
}

/** 缓存命中占比：cacheRead / (input + cacheRead + cacheWrite)。
 *  仅当确有 cacheRead 时返回百分比（避免普通对话显示「缓存命中 0%」噪音），
 *  无可计费输入时为 null（对齐 dsh cacheHitPercent）。 */
const cacheHitPercent = (inputTokens: number, stats?: RuntimeStats): number | null => {
  const read = stats?.cacheRead ?? 0;
  const write = stats?.cacheWrite ?? 0;
  const denominator = inputTokens + read + write;
  if (read <= 0 || denominator <= 0) return null;
  return Math.round((read / denominator) * 100);
};

const MessageStatsLine: React.FC<{
  totalTokens: number;
  inputTokens?: number;
  outputTokens?: number;
  cost?: unknown;
  runtimeStats?: RuntimeStats;
}> = ({ totalTokens, inputTokens, outputTokens, cost, runtimeStats }) => {
  const { t } = useTranslation();
  const currencySymbol = t('settings.currencySymbol', { defaultValue: '¥' });
  const costText = formatCost(cost, currencySymbol);

  // dsh 风格分组：`N 轮 · M 步 | 输入 X · 输出 Y | 耗时 ...`（组内 · 分隔，组间 | 分隔）
  const groups: React.ReactNode[] = [];

  if (runtimeStats && (runtimeStats.steps > 0 || runtimeStats.turns > 0)) {
    groups.push(
      <span key='counts' className={styles.groupCounts}>
        {t('messages.stats.turnsSteps', '{{turns}} 轮 · {{steps}} 步', {
          turns: runtimeStats.turns,
          steps: runtimeStats.steps,
        })}
      </span>
    );
    const durations: string[] = [];
    if (runtimeStats.llmMs > 0) durations.push(t('messages.stats.model', '模型 {{duration}}', { duration: formatDuration(runtimeStats.llmMs) }));
    if (runtimeStats.toolMs > 0) durations.push(t('messages.stats.tool', '工具 {{duration}}', { duration: formatDuration(runtimeStats.toolMs) }));
    if (durations.length > 0) {
      groups.push(
        <span key='durations' className={styles.groupDurations}>
          {durations.join(' · ')}
        </span>
      );
    }
  }

  // dsh 风格：缓存命中率作为独立组（`缓存命中 X%`），置于 tokens 组之前
  const cacheHit = cacheHitPercent(inputTokens ?? 0, runtimeStats);
  if (cacheHit !== null) {
    groups.push(
      <span key='cacheHit' className={styles.groupCacheHit}>
        {t('messages.stats.cacheHit', '缓存命中')} <b className={styles.cacheHit}>{cacheHit}%</b>
      </span>
    );
  }

  groups.push(
    <span key='tokens' className={styles.groupTokens}>
      {t('messages.stats.input', '输入')} <b className={styles.input}>{formatTokens(inputTokens ?? 0)}</b>
      {' · '}
      {t('messages.stats.output', '输出')} <b className={styles.output}>{formatTokens(outputTokens ?? 0)}</b>
      {runtimeStats && runtimeStats.outputTokens > 0 && runtimeStats.llmMs > 0 ? (
        <span className={styles.throughput}>
          {' · '}
          {t('messages.stats.throughput', '{{tokens}} tok/s', {
            tokens: formatTokens(Math.round((runtimeStats.outputTokens / (runtimeStats.llmMs / 1000)) * 10) / 10),
          })}
        </span>
      ) : null}
    </span>
  );

  if (costText) {
    groups.push(
      <span key='cost' className={styles.groupCost}>
        {t('messages.stats.cost', '成本')} <b className={styles.cost}>{costText}</b>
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
      <span className={styles.label}>{t('messages.stats.label', 'tokens · 本回合')}</span>
    </div>
  );
};

export default MessageStatsLine;
