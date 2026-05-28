## Phase 2 Iteration 5: AgentTeamEngine — 入口 + 策略选择

CREATE: `packages/desktop/src/process/services/employee1/orchestration/agent-team-engine.ts`

AgentTeamEngine 是编排层的对外入口。分析任务 → 选择策略 → 创建子 Agent → 执行 → 汇总。

```typescript
import * as path from 'path'
import { MessageBus } from './message-bus'
import { SubAgentSession } from './sub-agent-session'
import { TeamStrategy, SubAgentSpec, StrategyResult, SequentialStrategy, ParallelStrategy, ReviewStrategy } from './team-strategy'
import type { Model } from '@earendil-works/pi-ai'
import { getDataPath } from '@process/utils/utils'

function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export class AgentTeamEngine {
  private strategies: Map<string, TeamStrategy> = new Map()
  private bus: MessageBus
  private model: Model<any>
  private teamId: string

  constructor(config: { model: Model<any> }) {
    this.model = config.model
    this.teamId = generateId()
    const teamDir = path.join(getDataPath(), 'employee1-teams', this.teamId)
    this.bus = new MessageBus(teamDir)

    // Register built-in strategies
    this.registerStrategy(new SequentialStrategy())
    this.registerStrategy(new ParallelStrategy())
    this.registerStrategy(new ReviewStrategy())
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

    // 3. Execute via strategy
    const results = await strategy.execute(agents, this.bus, (spec) => {
      return new SubAgentSession({
        name: spec.name,
        messageBus: this.bus,
        sessionOptions: { model: this.model, cwd: process.cwd() },
        tools: spec.tools,
      })
    })

    // 4. Summarize results
    return this.summarizeResults(results)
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

  // Cleanup: dispose all sub-agent resources
  async dispose(): Promise<void> {
    // MessageBus files will be cleaned up by OS temp management
    this.strategies.clear()
  }
}
```

### File Location
```
packages/desktop/src/process/services/employee1/orchestration/
  ├── message-bus.ts          ← 已有
  ├── sub-agent-session.ts    ← 已有
  ├── team-strategy.ts        ← 已有
  └── agent-team-engine.ts    ← CREATE (Iteration 5)
```

### Verification
```
cd src/AionUi && bunx tsc --noEmit
```
Must pass with zero errors.
