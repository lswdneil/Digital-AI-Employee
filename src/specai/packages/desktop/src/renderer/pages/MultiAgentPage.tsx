/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * Multi-Agent 编排页面 — 使用 Pi-Multi-Agent SDK
 * UI 采用全局一致风格：UnoCSS 语义类 + Arco 组件
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Checkbox, Input } from '@arco-design/web-react';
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
        <div className='flex items-center justify-center w-40px h-40px rd-10px bg-fill-2 overflow-hidden shrink-0'>
          <span className='text-20px'>🧠</span>
        </div>
        <div>
          <div className='text-16px font-600 text-t-primary'>
            {t('multiAgent.title', { defaultValue: 'Multi-Agent Orchestration' })}
          </div>
          <div className='text-12px text-t-tertiary'>
            {t('multiAgent.desc', { defaultValue: '使用 AI 驱动的多 Agent 协作完成复杂任务' })}
          </div>
        </div>
      </div>

      {/* Input card */}
      <div className='bg-[var(--color-bg-2)] rd-12px p-20px border-1 border-solid border-arco-2 mb-20px'>
        <label className='text-13px font-500 text-t-secondary mb-8px block'>
          {t('multiAgent.goalLabel', { defaultValue: '任务目标' })}
        </label>
        <Input.TextArea
          value={goal}
          onChange={setGoal}
          placeholder={t('multiAgent.goalPlaceholder', { defaultValue: '输入任务目标，例如：写一份 AI Agent 市场分析报告' })}
          autoSize={{ minRows: 2, maxRows: 6 }}
          style={{ width: '100%' }}
        />
        <div className='flex items-center justify-between mt-12px'>
          <Checkbox checked={planOnly} onChange={setPlanOnly}>
            <span className='text-12px text-t-tertiary'>{t('multiAgent.planOnly', { defaultValue: '仅规划（不执行）' })}</span>
          </Checkbox>
          <Button
            type='primary'
            loading={loading}
            disabled={!goal.trim()}
            onClick={handleExecute}
          >
            {loading
              ? t('multiAgent.executing', { defaultValue: '执行中...' })
              : t('multiAgent.execute', { defaultValue: '开始执行' })}
          </Button>
        </div>
      </div>

      {/* Output path card */}
      <div className='bg-[var(--color-bg-2)] rd-12px p-20px border-1 border-solid border-arco-2 mb-20px'>
        <label className='text-13px font-500 text-t-secondary mb-8px block'>
          {t('multiAgent.outputPath', { defaultValue: '文档输出路径' })}
        </label>
        <div className='flex gap-8px items-center'>
          <Input
            value={outputPath}
            onChange={setOutputPath}
            placeholder={t('multiAgent.outputPathPlaceholder', { defaultValue: '选择输出目录或打开已有项目' })}
            style={{ flex: 1 }}
            allowClear
          />
          <Button onClick={pickOutputPath}>
            {t('settings.selectFolder', { defaultValue: '选择文件夹' })}
          </Button>
        </div>
      </div>

      {/* Loading state */}
      {loading && (
        <div className='bg-[var(--color-bg-2)] rd-10px p-16px border-1 border-solid border-arco-2 mb-16px'>
          <div className='flex items-center gap-8px text-13px text-t-tertiary'>
            {t('multiAgent.executingDesc', { defaultValue: 'Agent 正在规划并执行任务，请稍候...' })}
          </div>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className='bg-danger-1 rd-10px p-14px mb-16px border border-danger-2 text-13px text-danger-6'>
          {error}
        </div>
      )}

      {/* Result */}
      {result && (
        <div className='flex flex-col gap-16px'>
          {/* Plan */}
          {result.plan && result.plan.subTasks.length > 0 && (
            <div className='bg-[var(--color-bg-2)] rd-12px p-20px border-1 border-solid border-arco-2'>
              <div className='text-14px font-500 text-t-primary mb-12px'>
                {t('multiAgent.plan', { defaultValue: '执行计划' })}
              </div>
              <div className='text-13px text-t-secondary mb-12px leading-5'>{result.plan.goal}</div>
              <div className='flex flex-col gap-6px'>
                {result.plan.subTasks.map((task, i) => (
                  <div key={i} className='flex items-start gap-10px text-13px py-6px px-12px rd-6px bg-1'>
                    <span className='text-primary-6 shrink-0 mt-3px font-mono text-11px'>{i + 1}</span>
                    <div className='min-w-0'>
                      <span className='font-500 text-t-primary'>{task.assignedAgentName}</span>
                      <span className='text-t-tertiary ml-6px'>{task.title}</span>
                    </div>
                    <span className='ml-auto text-11px text-t-tertiary shrink-0'>{task.description?.slice(0, 40)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Results */}
          {result.results.length > 0 && (
            <div className='bg-[var(--color-bg-2)] rd-12px p-20px border-1 border-solid border-arco-2'>
              <div className='flex items-center justify-between mb-12px'>
                <span className='text-14px font-500 text-t-primary'>
                  {t('multiAgent.results', { defaultValue: '执行结果' })}
                </span>
                <span className='text-12px text-t-tertiary'>
                  {t('multiAgent.score', { defaultValue: '质量评分' })}: <span className='font-500 text-primary-6'>{result.evaluationScore?.toFixed(1) ?? '-'}/10</span>
                </span>
              </div>
              <div className='flex flex-col gap-8px'>
                {result.results.map((r, i) => (
                  <details key={i} className='rd-8px border-1 border-solid border-2 overflow-hidden'>
                    <summary className='px-14px py-10px text-13px font-500 text-t-primary cursor-pointer bg-1 hover:bg-fill-2 transition-colors select-none'>
                      {r.agentName}
                    </summary>
                    <div className='px-14px py-10px text-13px leading-6 text-t-secondary whitespace-pre-wrap border-t-1 border-solid border-2'>
                      {r.summary}
                    </div>
                  </details>
                ))}
              </div>
            </div>
          )}

          {/* Final Output */}
          {result.finalOutput && (
            <div className='bg-[var(--color-bg-2)] rd-12px p-20px border-1 border-solid border-arco-2'>
              <div className='text-14px font-500 text-t-primary mb-12px'>
                {t('multiAgent.finalOutput', { defaultValue: '最终输出' })}
              </div>
              <pre className='text-13px leading-6 text-t-secondary whitespace-pre-wrap break-words max-h-480px overflow-auto rd-6px bg-1 p-14px'>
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
