/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { MessageBus } from './message-bus'
import { SubAgentSession } from './sub-agent-session'
import { TaskSystem } from './task-system'

export interface SubAgentSpec {
  name: string
  role: string
  goal: string
  tools: string[]
  task: string
  dependencies?: string[]
}

export interface StrategyResult {
  agentName: string
  summary: string
}

export interface TeamStrategy {
  readonly name: string
  readonly description: string
  canHandle(task: string): boolean
  execute(
    agents: SubAgentSpec[],
    bus: MessageBus,
    createSubAgent: (spec: SubAgentSpec) => SubAgentSession,
  ): Promise<StrategyResult[]>
}

export class SequentialStrategy implements TeamStrategy {
  readonly name = 'sequential'
  readonly description = 'Topological sort by dependency, execute agents one by one'

  canHandle(task: string): boolean {
    return /重构|重写|迁移|refactor|rewrite|migrate|implement|create|build|setup|搭建|实现|创建/i.test(task)
  }

  async execute(
    agents: SubAgentSpec[],
    bus: MessageBus,
    createSubAgent: (spec: SubAgentSpec) => SubAgentSession,
  ): Promise<StrategyResult[]> {
    const sorted = this.topologicalSort(agents)
    const results: StrategyResult[] = []

    for (const agent of sorted) {
      // Collect dependency outputs from agents already executed
      const depResults = agent.dependencies?.length
        ? results.filter((r) => agent.dependencies!.includes(r.agentName))
        : []

      const session = createSubAgent(agent)
      await session.execute(agent.task, {
        metadata: {
          role: agent.role,
          goal: agent.goal,
          dependencyResults: depResults,
        },
        to: 'orchestrator',
      })

      const summary = await collectResult(bus, agent.name)
      results.push({ agentName: agent.name, summary })
    }

    return results
  }

  /**
   * Kahn's algorithm: topological sort by dependency edges.
   * Throws on circular dependencies.
   */
  private topologicalSort(agents: SubAgentSpec[]): SubAgentSpec[] {
    const map = new Map(agents.map((a) => [a.name, a]))
    const inDegree = new Map<string, number>()
    const adj = new Map<string, string[]>()

    for (const a of agents) {
      inDegree.set(a.name, 0)
      adj.set(a.name, [])
    }

    for (const a of agents) {
      if (!a.dependencies) continue
      for (const dep of a.dependencies) {
        adj.get(dep)?.push(a.name)
        inDegree.set(a.name, (inDegree.get(a.name) ?? 0) + 1)
      }
    }

    const queue: string[] = []
    for (const [name, deg] of inDegree) {
      if (deg === 0) queue.push(name)
    }

    const sorted: SubAgentSpec[] = []
    while (queue.length > 0) {
      const name = queue.shift()!
      const spec = map.get(name)
      if (spec) sorted.push(spec)

      for (const neighbor of adj.get(name) ?? []) {
        const nd = (inDegree.get(neighbor) ?? 1) - 1
        inDegree.set(neighbor, nd)
        if (nd === 0) queue.push(neighbor)
      }
    }

    if (sorted.length !== agents.length) {
      throw new Error('Circular dependency detected in agent specs')
    }

    return sorted
  }

}

/**
 * Read the result message sent by a specific agent from the orchestrator
 * mailbox. execute() sends the result synchronously before returning, so
 * the message is guaranteed to be available without polling.
 */
async function collectResult(bus: MessageBus, agentName: string): Promise<string> {
  const messages = await bus.readBySender('orchestrator', agentName)
  const msg = messages.find((m) => m.type === 'result')
  if (msg) return msg.content
  throw new Error(`Result not found for agent: ${agentName}`)
}

export class ParallelStrategy implements TeamStrategy {
  readonly name = 'parallel'
  readonly description = 'Execute all agents simultaneously, collect all results'

  canHandle(task: string): boolean {
    return /搜索|收集|分析所有|scan|collect|audit|analyze all|review all|check all|inspect all/i.test(task)
  }

  async execute(
    agents: SubAgentSpec[],
    bus: MessageBus,
    createSubAgent: (spec: SubAgentSpec) => SubAgentSession,
  ): Promise<StrategyResult[]> {
    const results = await Promise.allSettled(
      agents.map(async (agent) => {
        const session = createSubAgent(agent)
        await session.execute(agent.task, {
          metadata: {
            role: agent.role,
            goal: agent.goal,
          },
          to: 'orchestrator',
        })
        const summary = await collectResult(bus, agent.name)
        return { agentName: agent.name, summary }
      }),
    )

    return results.map((r) => {
      if (r.status === 'fulfilled') {
        return r.value
      }
      return { agentName: 'unknown', summary: `Error: ${r.reason}` }
    })
  }
}

export class ReviewStrategy implements TeamStrategy {
  readonly name = 'review'
  readonly description = 'Implementer does work → Reviewer checks → cycle until approved or max retries'

  private maxRetries = 3

  canHandle(task: string): boolean {
    return /审查|review|approve|quality|规范|check|verify|validate|审计/i.test(task)
  }

  async execute(
    agents: SubAgentSpec[],
    bus: MessageBus,
    createSubAgent: (spec: SubAgentSpec) => SubAgentSession,
  ): Promise<StrategyResult[]> {
    if (agents.length < 2) {
      throw new Error('ReviewStrategy requires at least 2 agents: implementer and reviewer')
    }

    const implementer = agents[0]
    const reviewer = agents[1]
    let implementerTask = implementer.task

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      // a. Implementer executes the task
      const implSession = createSubAgent(implementer)
      await implSession.execute(implementerTask, {
        metadata: {
          role: implementer.role,
          goal: implementer.goal,
        },
        to: 'orchestrator',
      })
      const implSummary = await collectResult(bus, implementer.name)

      // b. Reviewer reviews the result
      const reviewGoal =
        "Review the following and decide if it's adequate. Respond with PASSED: <reason> or FAILED: <reason_for_revision>"
      const reviewSession = createSubAgent(reviewer)
      await reviewSession.execute(implSummary, {
        metadata: {
          role: reviewer.role,
          goal: reviewGoal,
          dependencyResults: [{ agentName: implementer.name, summary: implSummary }],
        },
        to: 'orchestrator',
      })
      const reviewSummary = await collectResult(bus, reviewer.name)

      // c. If reviewer says PASSED → return implementer's result
      if (/^pass(ed|es)?[:：\s]/i.test(reviewSummary.trim()) || /^✅|^通过$/i.test(reviewSummary.trim())) {
        return [{ agentName: implementer.name, summary: implSummary }]
      }

      // d. If FAILED → update implementer's task with review feedback, retry
      if (attempt < this.maxRetries) {
        implementerTask = `${implementer.task}\n\nReview feedback from previous attempt:\n${reviewSummary}`
      }
    }

    // 2. If all retries exhausted, return failure
    return [{ agentName: implementer.name, summary: 'Review failed after max attempts' }]
  }
}

export class AutonomousStrategy implements TeamStrategy {
  readonly name = 'autonomous';
  readonly description = 'Spawn agents that self-organize via idle polling';

  canHandle(task: string): boolean {
    return /自治|autonomous|self.?org(anize)?|idle.?poll|自组织/i.test(task);
  }

  async execute(
    agents: SubAgentSpec[],
    bus: MessageBus,
    _createSubAgent: (spec: SubAgentSpec) => SubAgentSession,
  ): Promise<StrategyResult[]> {
    // Each autonomous agent needs its OWN SubAgentSession (they run in parallel).
    // Unlike sequential/parallel strategies that share one session, autonomous
    // agents each have independent Pi sessions for independent polling loops.
    const sharedTaskSystem = new TaskSystem();

    const results = await Promise.allSettled(
      agents.map(async (agent) => {
        const session = new SubAgentSession({
          name: agent.name,
          messageBus: bus,
          tools: agent.tools,
        });

        try {
          const summary = await session.runAutonomous(agent.task, {
            taskSystem: sharedTaskSystem,
            role: agent.role,
            to: 'orchestrator',
          });
          return { agentName: agent.name, summary };
        } finally {
          await session.dispose().catch(() => {});
        }
      }),
    );

    return results.map((r) => {
      if (r.status === 'fulfilled') return r.value;
      return { agentName: 'unknown', summary: `Error: ${r.reason}` };
    });
  }
}

export interface AgentMessage {
  from: string
  to: string
  type: string
  content: string
  metadata?: Record<string, unknown>
}

export interface SkillPatch {
  type: 'add' | 'modify' | 'delete'
  target: string
  content: string
  rationale: string
  confidence: number
}

export interface SkillDocument {
  id: string
  name: string
  context: string
  version: number
}

export interface SkillRegistryEntry {
  name: string
  description: string
  context: string
}

export class HierarchicalStrategy implements TeamStrategy {
  readonly name = 'hierarchical'
  readonly description = 'Manager breaks task down, workers execute subtasks, manager synthesizes'

  canHandle(task: string): boolean {
    return /层次|hierarch|complex|大型|复杂|multi.?step|pipeline|multi.?stage/i.test(task)
  }

  async execute(
    agents: SubAgentSpec[],
    bus: MessageBus,
    createSubAgent: (spec: SubAgentSpec) => SubAgentSession,
  ): Promise<StrategyResult[]> {
    if (agents.length < 2) {
      throw new Error('HierarchicalStrategy requires at least 2 agents: manager + workers')
    }

    const manager = agents[0]
    const workers = agents.slice(1)

    // 1. Manager decomposes the task into subtasks
    const decomposeSession = createSubAgent(manager)
    await decomposeSession.execute(manager.task, {
      metadata: { role: manager.role, goal: manager.goal },
      to: 'orchestrator',
    })
    const decomposition = await collectResult(bus, manager.name)

    // 2. Workers execute subtasks in parallel
    const workerResults = await Promise.allSettled(
      workers.map(async (worker, i) => {
        const workerTask = `${worker.task}\n\nContext from manager:\n${decomposition.substring(0, 2000)}`
        const session = createSubAgent(worker)
        await session.execute(workerTask, {
          metadata: { role: worker.role, goal: worker.goal, subtaskIndex: i },
          to: 'orchestrator',
        })
        const summary = await collectResult(bus, worker.name)
        return { agentName: worker.name, summary }
      }),
    )

    const workerResultsList: StrategyResult[] = workerResults.map((r) => {
      if (r.status === 'fulfilled') return r.value
      return { agentName: 'unknown', summary: `Worker error: ${r.reason}` }
    })

    // 3. Return both manager's decomposition and worker results so the caller
    //    can see the full hierarchical output.
    return [
      { agentName: manager.name, summary: `## Manager Analysis\n${decomposition}` },
      ...workerResultsList,
    ]
  }
}

export class DebateStrategy implements TeamStrategy {
  readonly name = 'debate'
  readonly description = 'Multiple agents debate from different perspectives, moderator synthesizes'

  canHandle(task: string): boolean {
    return /辩论|debate|discuss|分析利弊|pros.?cons|trade.?off|compare|对比|方案选择|decision/i.test(task)
  }

  async execute(
    agents: SubAgentSpec[],
    bus: MessageBus,
    createSubAgent: (spec: SubAgentSpec) => SubAgentSession,
  ): Promise<StrategyResult[]> {
    if (agents.length < 3) {
      throw new Error('DebateStrategy requires at least 3 agents: 2 debaters + 1 moderator')
    }

    const debaters = agents.slice(0, -1)
    const moderator = agents[agents.length - 1]

    // 1. Each debater argues from their assigned perspective
    const debateResults = await Promise.allSettled(
      debaters.map(async (debater) => {
        const session = createSubAgent(debater)
        await session.execute(debater.task, {
          metadata: { role: debater.role, goal: debater.goal },
          to: 'orchestrator',
        })
        const summary = await collectResult(bus, debater.name)
        return { agentName: debater.name, argument: summary }
      }),
    )

    const arguments_: Array<{ agentName: string; argument: string }> = debateResults.map((r) => {
      if (r.status === 'fulfilled') return r.value
      return { agentName: 'unknown', argument: `Debater error: ${r.reason}` }
    })

    // 2. Moderator reviews all arguments and produces a synthesis
    const debateTranscript = arguments_.map((a) => `## ${a.agentName}\n${a.argument}`).join('\n\n')
    const moderatorTask = `${moderator.task}\n\n## Debate Transcript\n${debateTranscript.substring(0, 4000)}`

    const moderatorSession = createSubAgent(moderator)
    await moderatorSession.execute(moderatorTask, {
      metadata: { role: moderator.role, goal: moderator.goal },
      to: 'orchestrator',
    })
    const moderatorSummary = await collectResult(bus, moderator.name)

    // 3. Return debate results + moderator verdict
    return [
      ...arguments_.map((a) => ({ agentName: a.agentName, summary: a.argument })),
      { agentName: moderator.name, summary: `## Moderator Verdict\n${moderatorSummary}` },
    ]
  }
}

export class SelfImprovementStrategy implements TeamStrategy {
  readonly name = 'self-improvement'
  readonly description = 'Analyze task failures, generate skill patches, and apply updates to skill documents'

  private learningRate: number
  private minConfidence: number

  constructor(options?: { learningRate?: number; minConfidence?: number }) {
    this.learningRate = options?.learningRate ?? 3
    this.minConfidence = options?.minConfidence ?? 0.5
  }

  canHandle(task: string): boolean {
    return task.startsWith('__self_improve__')
  }

  async execute(
    agents: SubAgentSpec[],
    bus: MessageBus,
    createSubAgent: (spec: SubAgentSpec) => SubAgentSession,
  ): Promise<StrategyResult[]> {
    // 1. Parse task payload: __self_improve__\n{ "history": AgentMessage[], "skill": SkillDocument }
    const payload = agents[0]?.task ?? ''
    const jsonPart = payload.startsWith('__self_improve__\n')
      ? payload.slice('__self_improve__\n'.length)
      : payload
    const parsed = JSON.parse(jsonPart)
    const history: AgentMessage[] = parsed.history
    const skillDoc: SkillDocument = parsed.skill

    // 2. Rollout Analysis: extract trajectory from history
    const trajectory = history
      .map((m) => `[${m.from} → ${m.to}] ${m.type}: ${m.content}`)
      .join('\n')

    // 3. Reflect: run optimizer sub-agent to generate patches
    const optimizerSpec: SubAgentSpec = {
      name: 'optimizer',
      role: 'Skill Optimizer',
      goal: 'Analyze task execution and generate structured skill improvement patches',
      tools: [],
      task: this.buildOptimizerPrompt(skillDoc, trajectory),
    }

    const optimizerSession = createSubAgent(optimizerSpec)
    await optimizerSession.execute(optimizerSpec.task, {
      metadata: { role: optimizerSpec.role, goal: optimizerSpec.goal },
      to: 'orchestrator',
    })

    const optimizerResult = await collectResult(bus, 'optimizer')
    const patches: SkillPatch[] = this.parsePatches(optimizerResult)

    // 4. Select: filter by minConfidence, sort by confidence desc, take top-K
    const selected = patches
      .filter((p) => p.confidence >= this.minConfidence)
      .toSorted((a, b) => b.confidence - a.confidence)
      .slice(0, this.learningRate)

    // 5. Update: apply patches to skill document context
    const updatedContext = this.applyPatches(skillDoc.context, selected)
    const updatedSkill: SkillDocument = {
      ...skillDoc,
      context: updatedContext,
      version: skillDoc.version + 1,
    }

    return [{ agentName: 'self-improvement', summary: JSON.stringify(updatedSkill) }]
  }

  private buildOptimizerPrompt(skillDoc: SkillDocument, trajectory: string): string {
    return [
      'You are a skill optimizer. Analyze the following agent execution history and current skill document to identify improvements.',
      '',
      `## Current Skill Document: ${skillDoc.name}`,
      '```',
      skillDoc.context,
      '```',
      '',
      '## Task Execution Trajectory',
      '```',
      trajectory,
      '```',
      '',
      '## Output Format',
      'For each improvement suggestion, output a JSON patch on a separate line:',
      '{"type":"add|modify|delete","target":"section name","content":"new content","rationale":"why this change","confidence":0.0-1.0}',
    ].join('\n')
  }

  private parsePatches(raw: string): SkillPatch[] {
    const patches: SkillPatch[] = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('{')) continue
      try {
        const parsed = JSON.parse(trimmed)
        if (
          parsed.type && parsed.target !== undefined &&
          parsed.content !== undefined && parsed.rationale !== undefined &&
          parsed.confidence !== undefined
        ) {
          patches.push({
            type: parsed.type as SkillPatch['type'],
            target: String(parsed.target),
            content: String(parsed.content),
            rationale: String(parsed.rationale),
            confidence: Number(parsed.confidence),
          })
        }
      } catch {
        // skip malformed JSON lines
      }
    }
    return patches
  }

  private applyPatches(context: string, patches: SkillPatch[]): string {
    let result = context
    for (const patch of patches) {
      const target = this.escapeRegex(patch.target)
      switch (patch.type) {
        case 'add':
          result += `\n\n## ${patch.target}\n${patch.content}`
          break
        case 'modify': {
          const re = new RegExp(`(## ${target}\\n)([\\s\\S]*?)(?=\\n## |$)`)
          result = result.replace(re, `$1${patch.content}\n`)
          break
        }
        case 'delete': {
          const re = new RegExp(`## ${target}\\n[\\s\\S]*?(?=\\n## |$)`)
          result = result.replace(re, '')
          break
        }
      }
    }
    return result.trim()
  }

  private escapeRegex(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
}


