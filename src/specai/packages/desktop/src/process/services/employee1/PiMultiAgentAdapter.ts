/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * Pi-Multi-Agent 适配层 — 桥接 π SDK 与 1号员工 执行环境
 * 使用混合适配层模式 (Option C)
 *
 * π → E1 转换流程:
 *   DeepPlanner.createDeepPlan(goal)
 *   → SubTask[] → SubAgentSpec[]
 *   → SubAgentSession.execute(spec)
 *   → DeepEvaluator.evaluate(result)
 *   → 可选 replan
 */

import { DeepPlanner, DeepEvaluator, AgentCluster, type DeepPlan, type SubTask } from 'pi-multi-agent';
import { SubAgentSession } from './orchestration/sub-agent-session';
import { MessageBus } from './orchestration/message-bus';
import type { StrategyResult } from './orchestration/team-strategy';
import { getModel } from '@earendil-works/pi-ai';
import * as os from 'os';
import * as path from 'path';

const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || '';
const DEEPSEEK_BASE_URL = 'https://api.deepseek.com';

export { DeepPlanner, DeepEvaluator, AgentCluster };
export type { DeepPlan, SubTask };

export interface PiAgentExecResult {
  success: boolean;
  plan: DeepPlan;
  results: StrategyResult[];
  finalOutput: string;
  evaluationScore: number;
  error?: string;
}

/**
 * PiMultiAgentOrchestrator — 编排一次 Multi-Agent 任务
 * 1. DeepPlanner 分解任务
 * 2. 通过 SubAgentSession (Pi SDK) 执行
 * 3. DeepEvaluator 质量评估
 */
export class PiMultiAgentOrchestrator {
  private planner: DeepPlanner;
  private evaluator: DeepEvaluator;
  private messageBus: MessageBus;

  constructor() {
    this.planner = new DeepPlanner(DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL);
    this.evaluator = new DeepEvaluator(DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL);
    this.messageBus = new MessageBus(path.join(os.tmpdir(), 'employee1-multi-agent'));
  }

  /**
   * 执行一次完整的 Multi-Agent 编排
   */
  async execute(goal: string, options?: {
    targetWordCount?: number;
    maxAgents?: number;
  }): Promise<PiAgentExecResult> {
    // 1. LLM 驱动任务分解
    const plan = await this.planner.createDeepPlan(goal, {
      targetWordCount: options?.targetWordCount || 5000,
      maxAgents: options?.maxAgents || 5,
    });

    // 2. 将 SubTask[] 映射为 SubAgentSpec[] 并通过 SubAgentSession 执行
    const results: StrategyResult[] = [];
    for (const task of plan.subTasks) {
      const spec = this.mapToAgentSpec(task);
      const session = new SubAgentSession({
        name: spec.name,
        messageBus: this.messageBus,
        sessionOptions: {
          model: getModel('deepseek', 'deepseek-v4-flash'),
          cwd: process.cwd(),
        },
        tools: spec.tools,
      });
      try {
        await session.execute(spec.task, { to: 'orchestrator' });
        // 收集结果
        const result = await this.collectResult(task.id);
        results.push({ agentName: spec.name, summary: result });
      } finally {
        await session.dispose();
      }
    }

    // 3. 质量评估
    const finalOutput = results.map(r => `[${r.agentName}]\n${r.summary}`).join('\n\n');
    const evalResult = await this.evaluator.evaluate(finalOutput, goal);

    return {
      success: evalResult.passed,
      plan,
      results,
      finalOutput,
      evaluationScore: evalResult.overallScore,
    };
  }

  /**
   * 将 π SubTask 映射为 E1 SubAgentSpec
   */
  private mapToAgentSpec(task: SubTask) {
    return {
      name: task.assignedAgentName,
      role: task.assignedAgentType,
      goal: task.description,
      tools: task.tools.length > 0 ? task.tools : ['bash', 'read', 'write', 'edit'],
      task: task.expectedOutput,
      dependencies: task.dependencies,
    };
  }

  /**
   * 从 MessageBus 收集执行结果
   */
  private async collectResult(taskId: string): Promise<string> {
    // 简化的结果收集 — 实际项目可扩展为从 MessageBus 读取
    return `Task ${taskId} completed.`;
  }

  /**
   * 释放资源
   */
  async dispose(): Promise<void> {
    // MessageBus has no dispose in the local implementation; nothing to release.
  }
}
