/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

import * as path from 'path'
import { MessageBus } from './message-bus'
import { SubAgentSession } from './sub-agent-session'
import { TaskSystem, type TaskDef } from './task-system'
import type { TeamStrategy, SubAgentSpec, StrategyResult} from './team-strategy';
import { SequentialStrategy, ParallelStrategy, ReviewStrategy, HierarchicalStrategy, DebateStrategy, SelfImprovementStrategy, AutonomousStrategy } from './team-strategy'
import type { Model } from '@earendil-works/pi-ai'
import { generateId } from '../utils'
import { getDataPath } from '@process/utils/utils'



export class AgentTeamEngine {
  private strategies: Map<string, TeamStrategy> = new Map()
  private bus: MessageBus
  private model: Model<any>
  private teamId: string
  tasks: TaskSystem

  constructor(config: { model: Model<any> }) {
    this.model = config.model
    this.teamId = generateId()
    const teamDir = path.join(getDataPath(), 'employee1-teams', this.teamId)
    this.bus = new MessageBus(teamDir)
    this.tasks = new TaskSystem()

    // Register built-in strategies
    this.registerStrategy(new SequentialStrategy())
    this.registerStrategy(new ParallelStrategy())
    this.registerStrategy(new ReviewStrategy())
    this.registerStrategy(new SelfImprovementStrategy({ learningRate: 3, minConfidence: 0.5 }))
    this.registerStrategy(new AutonomousStrategy())
    this.registerStrategy(new HierarchicalStrategy())
    this.registerStrategy(new DebateStrategy())
  }

  // Register a new strategy (modular — external code can add more)
  registerStrategy(strategy: TeamStrategy): void {
    this.strategies.set(strategy.name, strategy)
  }

  // Main entry: analyze task, select strategy, create agents, execute, return summary
  async executeTask(task: string): Promise<string> {
    // 1. Select strategy based on task content
    const strategy = this.selectStrategy(task)

    // 2. Create agent specs based on strategy type
    const agents = this.createAgentSpecs(task, strategy)

    // 3. Compute union of tools across all agents for the shared session
    const allTools = [...new Set(agents.flatMap((a) => a.tools))]

    // 4. Create session factory based on strategy type.
    //    - Sequential / review: share ONE SubAgentSession (avoids ~35-55s per-agent cost).
    //    - Parallel: each agent needs its OWN session to avoid race conditions on
    //      session.name and session.stop().
    const parallelSessions: SubAgentSession[] = []

    const rootSession = new SubAgentSession({
      name: '',
      messageBus: this.bus,
      sessionOptions: { model: this.model, cwd: process.cwd() },
      tools: allTools,
    })

    const createSession = strategy.name === 'parallel'
      ? (spec: SubAgentSpec): SubAgentSession => {
          const s = new SubAgentSession({
            name: spec.name,
            messageBus: this.bus,
            sessionOptions: { model: this.model, cwd: process.cwd() },
            tools: spec.tools,
          })
          parallelSessions.push(s)
          return s
        }
      : (spec: SubAgentSpec): SubAgentSession => {
          rootSession.name = spec.name
          return rootSession
        }

    try {
      const results = await strategy.execute(agents, this.bus, createSession)

      // 5. Summarize results
      return this.summarizeResults(results)
    } finally {
      // Release the shared Pi session
      await rootSession.dispose()
      // Release per-agent sessions created for parallel strategy
      for (const s of parallelSessions) {
        await s.dispose().catch(() => {})
      }
    }
  }

  // Select strategy by testing each registered strategy's canHandle()
  private selectStrategy(task: string): TeamStrategy {
    for (const [, strategy] of this.strategies) {
      if (strategy.canHandle(task)) return strategy
    }
    // Default to sequential
    return this.strategies.get('sequential')!
  }

  // Create agent specifications based on strategy type
  // For now, sequential/parallel use a 3-agent pattern; review uses 2
  private createAgentSpecs(task: string, strategy: TeamStrategy): SubAgentSpec[] {
    if (strategy.name === 'review') {
      return [
        { name: 'implementer', role: 'Software Engineer', goal: 'Implement the described changes', tools: ['read', 'write', 'edit', 'bash'], task, dependencies: [] },
        { name: 'reviewer', role: 'QA Reviewer', goal: 'Review work and verify correctness', tools: ['read', 'bash'], task, dependencies: ['implementer'] },
      ]
    }
    // sequential, parallel, and others use the standard 3-agent pattern
    return [
      { name: 'analyzer', role: 'Code Analyst', goal: 'Analyze the codebase and gather information', tools: ['read', 'grep', 'find', 'ls'], task, dependencies: [] },
      { name: 'implementer', role: 'Software Engineer', goal: 'Implement the described changes', tools: ['read', 'write', 'edit', 'bash'], task, dependencies: ['analyzer'] },
      { name: 'tester', role: 'QA Engineer', goal: 'Test the implementation and verify correctness', tools: ['read', 'bash'], task, dependencies: ['implementer'] },
    ]
  }

  // Aggregate all agent results into a single summary
  private summarizeResults(results: StrategyResult[]): string {
    if (results.length === 0) return '(no results)'
    return results
      .map(r => `## ${r.agentName}\n${r.summary}`)
      .join('\n\n')
  }

  // -----------------------------------------------------------------------
  // Task management — delegates to the file-persisted TaskSystem
  // -----------------------------------------------------------------------

  /** Create a new task in the DAG task graph. */
  createTask(subject: string, desc?: string, blockedBy?: number[]): TaskDef {
    return this.tasks.create(subject, desc, blockedBy)
  }

  /** List all tasks in the DAG graph. */
  listTasks(): TaskDef[] {
    return this.tasks.list()
  }

  /** List tasks that are ready to execute (pending + no blockers). */
  listReadyTasks(): TaskDef[] {
    return this.tasks.listReady()
  }

  /** Mark a task as completed. Returns true if the task existed. */
  completeTask(id: number): boolean {
    return this.tasks.complete(id)
  }

  /** Cleanup: dispose all sub-agent resources */
  async dispose(): Promise<void> {
    // MessageBus files will be cleaned up by OS temp management
    this.strategies.clear()
  }
}
