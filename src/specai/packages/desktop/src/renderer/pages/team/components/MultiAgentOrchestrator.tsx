/**
 * @license
 * Copyright 2026 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * MultiAgentOrchestrator — task delegation panel for team leader.
 *
 * Allows the team leader (1号员工) to:
 * 1. Describe a goal
 * 2. Select which CLI agents to use (OpenCode, OpenClaw, Hermes, etc.)
 * 3. Choose an orchestration strategy (sequential / parallel / review / debate / clarify)
 * 4. Monitor real-time task execution progress
 * 5. Interrupt at any time
 */

import { ipcBridge } from '@/common';
import { httpRequest } from '@/common/adapter/httpBridge';
import { Button, Input, Message, Select, Tag, Tooltip, Typography } from '@arco-design/web-react';
import { PauseOne, Peoples, PlayOne } from '@icon-park/react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

// ── Types ──────────────────────────────────────────────

export type AgentProfile = {
  id: string;
  name: string;
  backend: string;
  available: boolean;
  description: string;
};

export type TaskState = {
  id: string;
  agentName: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  description: string;
  result?: string;
  startedAt?: number;
  completedAt?: number;
  worktreePath?: string;
  worktreeBranch?: string;
  conversationId?: string;
};

export type StrategyType = 'sequential' | 'parallel' | 'review' | 'debate' | 'clarify';

const STRATEGY_ICONS: Record<StrategyType, string> = {
  clarify: '❓',
  sequential: '➡️',
  parallel: '⚡',
  review: '🔍',
  debate: '🎭',
};

// ── Component ──────────────────────────────────────────

const MultiAgentOrchestrator: React.FC<{ teamId: string; conversationId: string }> = ({
  teamId,
  conversationId,
}) => {
  const { t } = useTranslation();
  const [taskInput, setTaskInput] = useState('');
  const [selectedAgents, setSelectedAgents] = useState<string[]>([]);
  const [strategy, setStrategy] = useState<StrategyType>('parallel');
  const [running, setRunning] = useState(false);
  const [tasks, setTasks] = useState<TaskState[]>([]);
  const [availableAgents, setAvailableAgents] = useState<AgentProfile[]>([]);
  const [progress, setProgress] = useState<string>('');
  const [repoRoot, setRepoRoot] = useState('');

  // i18n-aware strategy definitions — built with useMemo so t() is available
  const strategies = useMemo<Array<{ type: StrategyType; label: string; desc: string }>>(
    () => [
      { type: 'clarify', label: t('team.orchestrator.strategyClarify', 'Clarify'), desc: t('team.orchestrator.strategyClarifyDesc', '先反问澄清需求，确认无误后再执行') },
      { type: 'sequential', label: t('team.orchestrator.strategySequential', 'Sequential'), desc: t('team.orchestrator.strategySequentialDesc', '按依赖顺序串行执行') },
      { type: 'parallel', label: t('team.orchestrator.strategyParallel', 'Parallel'), desc: t('team.orchestrator.strategyParallelDesc', '所有子任务并行执行，互不依赖') },
      { type: 'review', label: t('team.orchestrator.strategyReview', 'Review'), desc: t('team.orchestrator.strategyReviewDesc', '实现→审核循环，最多 3 轮重试') },
      { type: 'debate', label: t('team.orchestrator.strategyDebate', 'Debate'), desc: t('team.orchestrator.strategyDebateDesc', '多角色辩论后仲裁') },
    ],
    [t]
  );
  const abortRef = useRef(false);

  // Load available CLI agents on mount
  useEffect(() => {
    ipcBridge.acpConversation.getAvailableAgents.invoke().then((agents) => {
      if (Array.isArray(agents)) {
        const filtered: AgentProfile[] = agents
          .filter((a: any) => a.agent_source !== 'internal' && a.backend !== 'employee1')
          .map((a: any) => ({
            id: a.id || a.backend,
            name: a.name,
            backend: a.backend,
            available: a.available,
            description: a.description,
          }));
        setAvailableAgents(filtered);
      }
    }).catch(() => {});
  }, []);

  // ── ClarifyState ──────────────────────────────────────
  const [clarifyOpen, setClarifyOpen] = useState(false);
  const [clarifyContext, setClarifyContext] = useState<string[]>([]);
  const [clarifyQuestion, setClarifyQuestion] = useState('');
  const [clarifyAnswer, setClarifyAnswer] = useState('');
  const [clarifyLoading, setClarifyLoading] = useState(false);
  const [clarifyDone, setClarifyDone] = useState(false);

  const askClarify = useCallback(async () => {
    setClarifyLoading(true);
    try {
      const context = clarifyAnswer.trim() ? [...clarifyContext, `Q: ${clarifyQuestion}`, `A: ${clarifyAnswer}`] : clarifyContext;
      if (clarifyAnswer.trim()) setClarifyContext(context);
      setClarifyAnswer('');

      const result = await httpRequest<{ clarity_achieved: boolean; question: string }>('POST', '/api/employee1/clarify', { task: taskInput, context });
      if (result) {
        if ((result as any).clarity_achieved) {
          setClarifyDone(true);
          setClarifyQuestion('');
          Message.success(t('team.orchestrator.clarityAchieved', 'Requirements clarified!'));
        } else {
          setClarifyQuestion((result as any).question || 'Could you provide more details?');
        }
      }
    } catch (err) {
      Message.error(`Clarify error: ${(err as Error).message}`);
    } finally {
      setClarifyLoading(false);
    }
  }, [taskInput, clarifyContext, clarifyQuestion, clarifyAnswer, t]);

  const startClarify = useCallback(() => {
    setClarifyOpen(true);
    setClarifyContext([]);
    setClarifyAnswer('');
    setClarifyDone(false);
    setClarifyQuestion('');
    // Trigger first question
    setTimeout(() => void askClarify(), 100);
  }, [askClarify]);

  const startOrchestration = useCallback(async () => {
    if (!taskInput.trim() || selectedAgents.length === 0) return;

    // Reset clarify state for next use
    setClarifyDone(false);
    setClarifyContext([]);
    abortRef.current = false;
    setRunning(true);
    setTasks([]);
    setProgress(t('team.orchestrator.decomposing', 'Creating orchestration tasks...'));

    const agentList = selectedAgents.map((id) => {
      const a = availableAgents.find((ag) => ag.id === id);
      return { id, name: a?.name || id };
    });

    try {
      const result = await httpRequest<{ results: any[] }>('POST', '/api/employee1/orchestrate', {
        task: clarifyDone && clarifyContext.length > 0
          ? `${taskInput}\n\n[Clarified requirements]\n${clarifyContext.join('\n')}`
          : taskInput,
        agents: agentList,
        strategy,
        repo_root: repoRoot || undefined,
      });

      const { results } = result;

      const taskStates: TaskState[] = (results || []).map((r: any, i: number) => ({
        id: `task-${Date.now()}-${i}`,
        agentName: r.agentName,
        status: r.status === 'failed' ? 'failed' as const : 'completed' as const,
        description: r.agentName,
        result: r.conversationId,
        worktreePath: r.worktreePath,
        worktreeBranch: r.worktreeBranch,
        conversationId: r.conversationId,
      }));
      setTasks(taskStates);

      const worktreeCount = results.filter((r: any) => r.worktreePath).length;
      setProgress(t('team.orchestrator.completed',
        `Created ${taskStates.length} task(s)${worktreeCount > 0 ? ` with ${worktreeCount} git worktree(s)` : ''}`));
      Message.success(t('team.orchestrator.done', `${taskStates.length} task(s) deployed`));
    } catch (err) {
      console.error('[MultiAgentOrchestrator] Failed:', err);
      setProgress(`Error: ${(err as Error).message}`);
      Message.error(`Orchestration failed: ${(err as Error).message}`);
    } finally {
      setRunning(false);
    }
  }, [taskInput, selectedAgents, strategy, availableAgents, repoRoot, t]);

  const handleStop = useCallback(() => {
    abortRef.current = true;
    setRunning(false);
  }, []);

  // Poll a conversation for assistant messages (agent results)
  const pollResult = useCallback(async (task: TaskState) => {
    if (!task.conversationId) return;
    try {
      const data = await httpRequest<{ items?: unknown[] }>('GET', `/api/conversations/${task.conversationId}/messages?page=1&limit=10`);
      const items = data?.items || [];
      if (Array.isArray(items)) {
        for (let i = items.length - 1; i >= 0; i--) {
          const msg = items[i] as Record<string, unknown> | undefined;
          if (msg?.role === 'assistant' && typeof msg.content === 'string' && (msg.content as string).length > 10) {
            setTasks((prev) => prev.map((t) =>
              t.id === task.id ? { ...t, result: (msg.content as string).substring(0, 300), status: 'completed' } : t
            ));
            return msg.content as string;
          }
        }
      }
    } catch {}
    return null;
  }, []);

  // Worktree commit/merge (defined before batch ops that reference them)
  const handleCommit = useCallback(async (task: TaskState) => {
    if (!task.worktreePath || !task.worktreeBranch) return;
    try {
      const result = await httpRequest<{ success: boolean; data?: { error?: string } }>('POST', '/api/employee1/orchestrate/commit', {
        worktree_path: task.worktreePath,
        branch: task.worktreeBranch,
        message: `[e1-orch] Work from ${task.agentName}`,
      });
      if (result.success) {
        Message.success(`Committed ${task.agentName}'s work`);
        setTasks((prev) => prev.map((t) => t.id === task.id ? { ...t, status: 'completed' } : t));
      } else {
        Message.error(`Commit failed: ${(result as any).error || 'unknown'}`);
      }
    } catch (err) {
      Message.error(`Commit error: ${(err as Error).message}`);
    }
  }, []);

  const handleMerge = useCallback(async (task: TaskState) => {
    if (!task.worktreePath || !task.worktreeBranch) return;
    try {
      const result = await httpRequest<{ success: boolean; data?: { error?: string } }>('POST', '/api/employee1/orchestrate/merge', {
        worktree_path: task.worktreePath,
        branch: task.worktreeBranch,
        target_branch: 'main',
      });
      if (result.success) {
        Message.success(`Merged ${task.agentName}'s branch`);
        setTasks((prev) => prev.map((t) => t.id === task.id ? { ...t, worktreePath: undefined, status: 'completed' } : t));
      } else {
        Message.error(`Merge failed: ${(result as any).error || 'unknown'}`);
      }
    } catch (err) {
      Message.error(`Merge error: ${(err as Error).message}`);
    }
  }, []);

  // Auto-poll: check for results every 5s when tasks exist
  useEffect(() => {
    if (tasks.length === 0) return;
    const interval = setInterval(async () => {
      for (const task of tasks) {
        if (!task.result && task.conversationId) {
          await pollResult(task);
        }
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [tasks, pollResult]);

  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const dispatchedCount = tasks.filter((t) => t.conversationId).length;

  const handleCommitAll = useCallback(async () => {
    for (const task of tasks) {
      if (task.worktreePath && task.worktreeBranch) {
        await handleCommit(task);
      }
    }
    Message.success('All worktrees committed');
  }, [tasks, handleCommit]);

  const handleMergeAll = useCallback(async () => {
    for (const task of tasks) {
      if (task.worktreePath && task.worktreeBranch) {
        await handleMerge(task);
      }
    }
    Message.success('All worktrees merged and cleaned');
  }, [tasks, handleMerge]);

  const [qualityOpen, setQualityOpen] = useState(false);
  const [qualityResult, setQualityResult] = useState<any>(null);
  const [qualityLoading, setQualityLoading] = useState(false);
  const [qualityTarget, setQualityTarget] = useState<TaskState | null>(null);

  const handleQualityCheck = useCallback(async (task: TaskState) => {
    if (!task.result && !task.conversationId) return;
    setQualityLoading(true);
    setQualityTarget(task);
    try {
      const resultText = task.result || '(awaiting result) — checking conversation...';
      const data = await httpRequest<{ approved: boolean; score: number; issues: string[]; feedback: string }>('POST', '/api/employee1/quality-check', {
        conversation_id: task.conversationId,
        task: taskInput,
        result: resultText,
      });
      setQualityResult(data);
      setQualityOpen(true);
    } catch (err) {
      Message.error('Quality check failed: ' + (err as Error).message);
    } finally {
      setQualityLoading(false);
    }
  }, [taskInput]);

  // Poll a conversation for assistant messages (agent results)






  const availableOptions = availableAgents
    .filter((a) => a.available)
    .map((a) => ({ label: `${a.name} - ${a.description}`, value: a.id }));

  return (
    <div className='flex flex-col gap-16px p-16px h-full'>
      {/* Header */}
      <div className='flex items-center gap-8px'>
        <Peoples theme='outline' size='20' className='text-primary-6' />
        <Typography.Text className='text-16px font-semibold'>
          {t('team.orchestrator.title', 'Multi-Agent Orchestrator')}
        </Typography.Text>
      </div>

      {/* Agent Selection */}
      <div className='flex flex-col gap-6px'>
        <Typography.Text className='text-12px text-t-secondary'>
          {t('team.orchestrator.selectAgents', 'Select agents for this task')}
        </Typography.Text>
        <Select
          mode='multiple'
          placeholder={t('team.orchestrator.agentPlaceholder', 'Choose CLI agents...')}
          value={selectedAgents}
          onChange={setSelectedAgents}
          style={{ width: '100%' }}
        >
          {availableOptions.map((opt) => (
            <Select.Option key={opt.value} value={opt.value} disabled={!opt.value}>
              <div className='flex items-center gap-8px'>
                <span>{opt.label}</span>
              </div>
            </Select.Option>
          ))}
        </Select>
        {selectedAgents.length === 0 && availableOptions.length > 0 && (
          <Typography.Text className='text-11px text-t-tertiary'>
            {t('team.orchestrator.selectHint', 'Select at least one agent to start')}
          </Typography.Text>
        )}
      </div>

      {/* Strategy Selection */}
      <div className='flex flex-col gap-6px'>
        <Typography.Text className='text-12px text-t-secondary'>
          {t('team.orchestrator.strategy', 'Orchestration strategy')}
        </Typography.Text>
        <div className='flex flex-wrap gap-6px'>
          {strategies.map((s) => (
            <Tag
              key={s.type}
              data-testid={`strategy-${s.type}`}
              className={`cursor-pointer select-none px-10px py-4px rd-6px text-12px transition-colors ${
                strategy === s.type
                  ? 'bg-primary-6 text-white'
                  : 'bg-fill-2 text-t-secondary hover:bg-fill-3'
              }`}
              onClick={() => setStrategy(s.type)}
            >
              <Tooltip content={s.desc}>
                <span>{STRATEGY_ICONS[s.type]} {s.label}</span>
              </Tooltip>
            </Tag>
          ))}
        </div>
      </div>

      {/* Repository Root (optional, for git worktree support) */}
      <div className='flex flex-col gap-4px'>
        <Typography.Text className='text-11px text-t-tertiary'>
          {t('team.orchestrator.repoRoot', 'Git repo path (for worktree isolation)')}
        </Typography.Text>
        <div className='flex gap-4px'>
          <Input
            size='small'
            className='flex-1'
            value={repoRoot}
            onChange={setRepoRoot}
            placeholder={t('team.orchestrator.repoRootPlaceholder', 'Leave empty for no worktree')}
          />
          <Button
            size='small'
            onClick={async () => {
              try {
                const files = await ipcBridge.dialog.showOpen.invoke({
                  properties: ['openDirectory', 'createDirectory'],
                });
                if (files && files.length > 0) {
                  setRepoRoot(files[0]);
                }
              } catch { /* dialog cancelled */ }
            }}
          >
            {t('team.orchestrator.repoRootBrowse', 'Browse...')}
          </Button>
        </div>
      </div>

      {/* Task Input */}
      <div className='flex flex-col gap-6px flex-1 min-h-0'>
        <Typography.Text className='text-12px text-t-secondary'>
          {t('team.orchestrator.taskDescription', 'Describe your goal')}
        </Typography.Text>
        <Input.TextArea
          value={taskInput}
          onChange={setTaskInput}
          placeholder={t('team.orchestrator.taskPlaceholder', 'e.g., Build a REST API with Express, add user auth, write tests...')}
          className='flex-1 min-h-0'
          style={{ minHeight: 80, resize: 'vertical' }}
        />
      </div>

      {/* Action Buttons */}
      <div className='flex items-center gap-8px'>
        {!running ? (
          <>
            {strategy === 'clarify' && clarifyDone ? (
              <Button
                type='primary'
                icon={<PlayOne theme='outline' size='16' />}
                onClick={startOrchestration}
                disabled={!taskInput.trim() || selectedAgents.length === 0}
                className='flex-1'
              >
                ✅ {t('team.orchestrator.startOrchestration', 'Start Orchestration')}
              </Button>
            ) : (
              <Button
                type='primary'
                icon={<PlayOne theme='outline' size='16' />}
                onClick={() => strategy === 'clarify' ? startClarify() : void startOrchestration()}
                disabled={!taskInput.trim() || selectedAgents.length === 0}
                className='flex-1'
              >
                {t('team.orchestrator.start', 'Start Orchestration')}
              </Button>
            )}
          </>
        ) : (
          <Button
            type='primary'
            status='danger'
            icon={<PauseOne theme='outline' size='16' />}
            onClick={handleStop}
            className='flex-1'
          >
            {t('team.orchestrator.stop', 'Stop')}
          </Button>
        )}
      </div>

      {/* Progress */}
      {progress && (
        <div className='px-12px py-8px rd-8px bg-fill-2 text-12px text-t-secondary'>
          {progress}
        </div>
      )}

      {/* Task List */}
      {tasks.length > 0 && (
        <div className='flex flex-col gap-4px max-h-250px overflow-y-auto'>
          <div className='flex items-center justify-between px-2px'>
            <Typography.Text className='text-12px font-medium text-t-secondary'>
              {t('team.orchestrator.tasks', 'Tasks')} ({completedCount}/{dispatchedCount})
            </Typography.Text>
            {dispatchedCount > 0 && (
              <div className='flex items-center gap-4px'>
                <Button size='mini' type='text' className='!text-11px' onClick={handleCommitAll}>
                  Commit All
                </Button>
                <Button size='mini' type='text' className='!text-11px' onClick={handleMergeAll}>
                  Merge All
                </Button>
              </div>
            )}
          </div>
          {tasks.map((task) => (
            <div key={task.id} className='flex flex-col gap-2px px-10px py-8px rd-6px bg-fill-1'>
              <div className='flex items-center gap-6px text-12px'>
                <span>
                  {task.status === 'pending' && '⏳'}
                  {task.status === 'running' && '🔄'}
                  {task.status === 'completed' && '✅'}
                  {task.status === 'failed' && '❌'}
                  {task.status === 'cancelled' && '⏹️'}
                </span>
                <span className='flex-1 truncate text-t-primary font-medium'>{task.agentName}</span>
                {task.worktreeBranch && (
                  <span className='text-t-tertiary text-11px truncate max-w-150px'>
                    🌿{task.worktreeBranch.split('/').pop()}
                  </span>
                )}
                <div className='flex items-center gap-4px shrink-0'>
                  <Button size='mini' type='text' className='!text-11px'
                    onClick={() => void pollResult(task)}
                  >
                    🔄
                  </Button>
                  <Button size='mini' type='text' className='!text-11px'
                    loading={qualityLoading && qualityTarget?.id === task.id}
                    onClick={() => void handleQualityCheck(task)}
                  >
                    QC
                  </Button>
                  {task.worktreePath && task.worktreeBranch && (
                    <>
                      <Button size='mini' type='text' className='!text-11px'
                        onClick={() => void handleCommit(task)}
                      >
                        Commit
                      </Button>
                      <Button size='mini' type='text' className='!text-11px'
                        onClick={() => void handleMerge(task)}
                      >
                        Merge
                      </Button>
                    </>
                  )}
                </div>
              </div>
              {task.result && (
                <div className='text-11px text-t-tertiary ml-22px line-clamp-2 break-all'>
                  {task.result.substring(0, 200)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Unavailable agents note */}
      {availableOptions.length === 0 && availableAgents.length > 0 && (
        <div className='px-12px py-8px rd-8px bg-warning-1 text-warning text-12px'>
          {t('team.orchestrator.noAvailableAgents', 'No CLI agents detected on PATH. Install OpenCode, OpenClaw, or Hermes.')}
        </div>
      )}

      {/* Quality Check Result Modal */}
      {qualityOpen && qualityResult && (
        <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/30' onClick={() => setQualityOpen(false)}>
          <div className='w-[480px] max-w-[90vw] max-h-[70vh] bg-bg-1 rd-12px shadow-xl flex flex-col' onClick={(e) => e.stopPropagation()}>
            <div className='flex items-center justify-between px-16px py-12px border-b-1 border-solid border-arco-2'>
              <Typography.Text className='text-15px font-semibold'>
                {qualityResult.approved ? '✅ ' : '❌ '}
                {t('team.orchestrator.qualityTitle', 'Quality Check')}
              </Typography.Text>
              <span className='text-13px font-mono'>Score: {qualityResult.score ?? '?'}/100</span>
              <Button size='mini' type='text' onClick={() => setQualityOpen(false)}>✕</Button>
            </div>
            <div className='flex-1 overflow-y-auto p-16px flex flex-col gap-10px'>
              {qualityResult.issues && qualityResult.issues.length > 0 && (
                <div>
                  <div className='text-12px font-medium text-t-secondary mb-6px'>Issues found:</div>
                  <ul className='list-disc pl-20px text-12px text-t-primary flex flex-col gap-4px'>
                    {qualityResult.issues.map((issue: string, i: number) => (
                      <li key={i}>{issue}</li>
                    ))}
                  </ul>
                </div>
              )}
              {qualityResult.feedback && (
                <div>
                  <div className='text-12px font-medium text-t-secondary mb-6px'>Feedback:</div>
                  <div className='text-12px text-t-primary bg-fill-2 p-10px rd-6px whitespace-pre-wrap'>
                    {qualityResult.feedback}
                  </div>
                </div>
              )}
              {(!qualityResult.issues || qualityResult.issues.length === 0) && !qualityResult.feedback && (
                <div className='text-13px text-t-secondary text-center py-20px'>No specific issues found.</div>
              )}
            </div>
            <div className='flex justify-end gap-8px p-12px border-t-1 border-solid border-arco-2'>
              <Button size='small' onClick={() => setQualityOpen(false)}>
                {t('common.close', 'Close')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Clarify Dialogue Modal */}
      {clarifyOpen && (
        <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/30' onClick={() => setClarifyOpen(false)}>
          <div className='w-[500px] max-w-[90vw] max-h-[80vh] bg-bg-1 rd-12px shadow-xl flex flex-col' onClick={(e) => e.stopPropagation()}>
            <div className='flex items-center justify-between px-16px py-12px border-b-1 border-solid border-arco-2'>
              <Typography.Text className='text-15px font-semibold'>
                ❓ {t('team.orchestrator.clarifyTitle', 'Requirement Clarification')}
              </Typography.Text>
              <Button size='mini' type='text' onClick={() => setClarifyOpen(false)}>✕</Button>
            </div>
            <div className='flex-1 overflow-y-auto p-16px flex flex-col gap-12px min-h-200px'>
              <div className='px-12px py-8px rd-8px bg-fill-2 text-13px'>
                <div className='font-medium text-t-primary mb-4px'>{t('team.orchestrator.originalRequest', 'Original request')}:</div>
                <div className='text-t-secondary whitespace-pre-wrap'>{taskInput}</div>
              </div>
              {clarifyContext.map((c, i) => (
                <div key={i} className={`px-12px py-8px rd-8px text-13px ${i % 2 === 0 ? 'bg-primary-6/10 ml-20px' : 'bg-fill-2 mr-20px'}`}>
                  {c}
                </div>
              ))}
              {clarifyDone ? (
                <div className='px-12px py-12px rd-8px bg-success-1 text-success text-13px text-center font-medium'>
                  ✅ {t('team.orchestrator.clarityAchieved', 'Requirements are clear! You can now start the orchestration.')}
                </div>
              ) : clarifyQuestion && (
                <div className='px-12px py-8px rd-8px bg-primary-6/10 text-13px'>
                  <div className='font-medium text-primary-6 mb-4px'>🤔 {t('team.orchestrator.clarifyQuestion', 'Clarifying question')}:</div>
                  <div className='text-t-primary'>{clarifyQuestion}</div>
                </div>
              )}
            </div>
            {!clarifyDone && (
              <div className='flex items-center gap-8px p-12px border-t-1 border-solid border-arco-2'>
                <Input
                  size='small'
                  value={clarifyAnswer}
                  onChange={setClarifyAnswer}
                  placeholder={t('team.orchestrator.clarifyPlaceholder', 'Type your answer...')}
                  className='flex-1'
                  onPressEnter={() => { if (!clarifyLoading) void askClarify(); }}
                />
                <Button size='small' type='primary' loading={clarifyLoading} onClick={() => void askClarify()}>
                  {t('team.orchestrator.clarifySend', 'Send')}
                </Button>
              </div>
            )}
            {clarifyDone && (
              <div className='flex justify-end gap-8px p-12px border-t-1 border-solid border-arco-2'>
                <Button size='small' onClick={() => setClarifyOpen(false)}>
                  {t('common.cancel', 'Cancel')}
                </Button>
                <Button size='small' type='primary' onClick={() => { setClarifyOpen(false); void startOrchestration(); }}>
                  {t('team.orchestrator.startOrchestration', 'Start Orchestration')}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export { MultiAgentOrchestrator };
export default MultiAgentOrchestrator;
