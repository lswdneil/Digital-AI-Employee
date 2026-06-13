## Phase 2 Iteration 3: TeamStrategy + SequentialStrategy

CREATE: `packages/desktop/src/process/services/employee1/orchestration/team-strategy.ts`

实现 TeamStrategy 抽象接口和第一个内置策略 SequentialStrategy（按依赖顺序执行）。每个策略独立可注册，Engine 不关心具体策略实现。

### TeamStrategy 接口

```typescript
export interface SubAgentSpec {
  name: string
  role: string
  goal: string
  tools: string[]
  task: string
  dependencies?: string[]   // agent names to wait for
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
    createSubAgent: (spec: SubAgentSpec) => SubAgentSession
  ): Promise<StrategyResult[]>
}
```

### SequentialStrategy

```typescript
export class SequentialStrategy implements TeamStrategy {
  name = 'sequential'
  description = 'Topological sort by dependency, execute agents one by one'

  canHandle(task: string): boolean {
    // Match tasks that imply sequential work
    return /重构|重写|迁移|refactor|rewrite|migrate|implement|implement|create|build|setup|搭建|实现|创建/i.test(task)
  }

  async execute(agents, bus, createSubAgent): Promise<StrategyResult[]> {
    // 1. Sort agents topologically (Kahn's algorithm)
    // 2. For each agent in sorted order:
    //    a. Collect dependency outputs from previous results
    //    b. Create SubAgentSession
    //    c. Call execute(task, context)
    //    d. Wait for result (MessageBus receives it)
    //    e. Store result
    // 3. Return all results
  }
}
```

### Exports

```typescript
export { SequentialStrategy }
export type { TeamStrategy, SubAgentSpec, StrategyResult }
```

### File Location

```
packages/desktop/src/process/services/employee1/orchestration/
  ├── message-bus.ts          ← 已有
  ├── sub-agent-session.ts    ← 已有
  └── team-strategy.ts        ← CREATE (Iteration 3)
```

### Import Notes

Use existing MessageBus and SubAgentSession from sibling modules:
```typescript
import { MessageBus } from './message-bus'
import { SubAgentSession } from './sub-agent-session'
```

### Verification
```
cd src/specai && bunx tsc --noEmit
```
Must pass with zero errors.
