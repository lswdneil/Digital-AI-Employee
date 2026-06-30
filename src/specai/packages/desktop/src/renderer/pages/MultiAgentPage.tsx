/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * Multi-Agent 编排页面 — 使用 Pi-Multi-Agent SDK
 * UI 风格与 SPEC 1# 设计系统完全一致
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dialog } from '@/common/adapter/ipcBridge';
import { getBaseUrl } from '@/common/adapter/httpBridge';

interface SubTaskResult {
  agentName: string;
  summary: string;
}

interface ExecResult {
  success: boolean;
  plan: { goal: string; subTasks: Array<{ title: string; assignedAgentName: string; description: string }> };
  results: SubTaskResult[];
  finalOutput: string;
  evaluationScore: number;
  error?: string;
}

const MultiAgentPage: React.FC = () => {
  const { t } = useTranslation();
  const [goal, setGoal] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ExecResult | null>(null);
  const [error, setError] = useState('');
  const [planOnly, setPlanOnly] = useState(false);
  const [outputPath, setOutputPath] = useState('');

  const pickOutputPath = async () => {
    try {
      const result = await dialog.showOpen.invoke({ properties: ['openDirectory'] });
      if (result && result.length > 0) setOutputPath(result[0]);
    } catch { /* fallback: manual entry */ }
  };

  const handleExecute = async () => {
    if (!goal.trim()) return;
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const endpoint = planOnly ? '/api/multi-agent/plan' : '/api/multi-agent/execute';
      const res = await fetch(`${getBaseUrl()}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal, maxAgents: 5, targetWordCount: 5000, outputPath: outputPath || undefined }),
      });
      const data = await res.json();
      if (!data.success && data.error) {
        setError(data.error);
      } else {
        setResult(planOnly ? { success: true, plan: data.plan, results: [], finalOutput: '', evaluationScore: 0 } : data);
      }
    } catch (err: any) {
      setError(err.message || 'Request failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className='w-full flex-1 min-w-0 overflow-x-hidden overflow-y-auto p-24px' style={{ maxWidth: 780, margin: '0 auto' }}>
      {/* Header */}
      <div className='flex items-center gap-12px mb-24px'>
        <div className='flex items-center justify-center w-40px h-40px rd-10px bg-[var(--color-fill-3)] overflow-hidden shrink-0'>
          <span className='text-20px'>🧠</span>
        </div>
        <div>
          <div className='text-16px font-600 text-[var(--color-text-1)]'>
            {t('multiAgent.title', { defaultValue: 'Multi-Agent Orchestration' })}
          </div>
          <div className='text-12px text-[var(--color-text-3)]'>
            {t('multiAgent.desc', { defaultValue: '使用 AI 驱动的多 Agent 协作完成复杂任务' })}
          </div>
        </div>
      </div>

      {/* Input card */}
      <div className='bg-[var(--color-fill-2)] rd-12px p-20px border border-[var(--color-border-2)] mb-20px'>
        <label className='text-13px font-500 text-[var(--color-text-2)] mb-8px block'>
          {t('multiAgent.goalLabel', { defaultValue: '任务目标' })}
        </label>
        <textarea
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder={t('multiAgent.goalPlaceholder', { defaultValue: '输入任务目标，例如：写一份 AI Agent 市场分析报告' })}
          rows={2}
          className='w-full box-border min-h-[80px] rd-8px px-12px py-10px text-14px leading-5 border border-[var(--color-border-2)] bg-[var(--color-bg-1)] text-[var(--color-text-1)] outline-none resize-vertical focus:border-[var(--color-primary-6)] transition-colors placeholder:text-[var(--color-text-4)]'
        />
        <div className='flex items-center justify-between mt-12px'>
          <label className='flex items-center gap-6px text-12px text-[var(--color-text-3)] cursor-pointer select-none'>
            <input
              type='checkbox'
              checked={planOnly}
              onChange={(e) => setPlanOnly(e.target.checked)}
              className='cursor-pointer accent-[var(--color-primary-6)]'
            />
            {t('multiAgent.planOnly', { defaultValue: '仅规划（不执行）' })}
          </label>
          <button
            onClick={handleExecute}
            disabled={loading || !goal.trim()}
            className='h-36px px-18px rd-8px text-13px font-500 cursor-pointer border border-[var(--color-border-2)] bg-[var(--color-fill-3)] text-[var(--color-text-2)] hover:bg-[var(--color-fill-4)] disabled:opacity-40 transition-colors shrink-0'
          >
            {loading ? (
              <span className='inline-flex items-center gap-6px'>
                <span className='inline-block w-14px h-14px border-2 border-white border-t-transparent rd-50% animate-spin' />
                {t('multiAgent.executing', { defaultValue: '执行中...' })}
              </span>
            ) : (
              t('multiAgent.execute', { defaultValue: '开始执行' })
            )}
          </button>
        </div>
      </div>

      {/* Output path card */}
      <div className='bg-[var(--color-fill-2)] rd-12px p-20px border border-[var(--color-border-2)] mb-20px'>
        <label className='text-13px font-500 text-[var(--color-text-2)] mb-8px block'>
          {t('multiAgent.outputPath', { defaultValue: '文档输出路径' })}
        </label>
        <div className='flex gap-8px items-center'>
          <input
            value={outputPath}
            onChange={(e) => setOutputPath(e.target.value)}
            placeholder={t('multiAgent.outputPathPlaceholder', { defaultValue: '选择输出目录或打开已有项目' })}
            className='flex-1 h-36px rd-8px px-12px text-13px border border-[var(--color-border-2)] bg-[var(--color-bg-1)] text-[var(--color-text-1)] outline-none transition-colors focus:border-[var(--color-primary-6)] placeholder:text-[var(--color-text-4)]'
          />
          <button
            onClick={pickOutputPath}
            className='shrink-0 h-36px px-14px rd-8px text-13px font-500 cursor-pointer border border-[var(--color-border-2)] bg-[var(--color-fill-3)] text-[var(--color-text-2)] hover:bg-[var(--color-fill-4)] transition-colors'
          >
            {t('browse', { defaultValue: '浏览...' })}
          </button>
        </div>
      </div>

      {/* Loading state */}{/* Loading state */}
      {loading && (
        <div className='bg-[var(--color-fill-2)] rd-10px p-16px border border-[var(--color-border-2)] mb-16px'>
          <div className='flex items-center gap-8px text-13px text-[var(--color-text-3)]'>
            <span className='inline-block w-16px h-16px border-2 border-current border-t-transparent rd-50% animate-spin shrink-0' />
            {t('multiAgent.executingDesc', { defaultValue: 'Agent 正在规划并执行任务，请稍候...' })}
          </div>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className='bg-[var(--color-danger-1)] rd-10px p-14px mb-16px border border-[var(--color-danger-2)] text-13px text-[var(--color-danger-6)]'>
          {error}
        </div>
      )}

      {/* Result */}
      {result && (
        <div className='flex flex-col gap-16px'>
          {/* Plan */}
          {result.plan && result.plan.subTasks.length > 0 && (
            <div className='bg-[var(--color-fill-2)] rd-12px p-20px border border-[var(--color-border-2)]'>
              <div className='text-14px font-500 text-[var(--color-text-1)] mb-12px'>
                {t('multiAgent.plan', { defaultValue: '执行计划' })}
              </div>
              <div className='text-13px text-[var(--color-text-2)] mb-12px leading-5'>{result.plan.goal}</div>
              <div className='flex flex-col gap-6px'>
                {result.plan.subTasks.map((task, i) => (
                  <div key={i} className='flex items-start gap-10px text-13px py-6px px-12px rd-6px bg-[var(--color-bg-1)]'>
                    <span className='text-[var(--color-primary-6)] shrink-0 mt-3px font-mono text-11px'>{i + 1}</span>
                    <div className='min-w-0'>
                      <span className='font-500 text-[var(--color-text-1)]'>{task.assignedAgentName}</span>
                      <span className='text-[var(--color-text-3)] ml-6px'>{task.title}</span>
                    </div>
                    <span className='ml-auto text-11px text-[var(--color-text-4)] shrink-0'>{task.description?.slice(0, 40)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Results */}
          {result.results.length > 0 && (
            <div className='bg-[var(--color-fill-2)] rd-12px p-20px border border-[var(--color-border-2)]'>
              <div className='flex items-center justify-between mb-12px'>
                <span className='text-14px font-500 text-[var(--color-text-1)]'>
                  {t('multiAgent.results', { defaultValue: '执行结果' })}
                </span>
                <span className='text-12px text-[var(--color-text-3)]'>
                  {t('multiAgent.score', { defaultValue: '质量评分' })}: <span className='font-500 text-[var(--color-primary-6)]'>{result.evaluationScore?.toFixed(1) ?? '-'}/10</span>
                </span>
              </div>
              <div className='flex flex-col gap-8px'>
                {result.results.map((r, i) => (
                  <details key={i} className='rd-8px border border-[var(--color-border-2)] overflow-hidden'>
                    <summary className='px-14px py-10px text-13px font-500 text-[var(--color-text-1)] cursor-pointer bg-[var(--color-bg-1)] hover:bg-[var(--color-fill-3)] transition-colors select-none'>
                      {r.agentName}
                    </summary>
                    <div className='px-14px py-10px text-13px leading-6 text-[var(--color-text-2)] whitespace-pre-wrap border-t border-[var(--color-border-2)]'>
                      {r.summary}
                    </div>
                  </details>
                ))}
              </div>
            </div>
          )}

          {/* Final Output */}
          {result.finalOutput && (
            <div className='bg-[var(--color-fill-2)] rd-12px p-20px border border-[var(--color-border-2)]'>
              <div className='text-14px font-500 text-[var(--color-text-1)] mb-12px'>
                {t('multiAgent.finalOutput', { defaultValue: '最终输出' })}
              </div>
              <pre className='text-13px leading-6 text-[var(--color-text-2)] whitespace-pre-wrap break-words max-h-480px overflow-auto rd-6px bg-[var(--color-bg-1)] p-14px'>
                {result.finalOutput}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default MultiAgentPage;
