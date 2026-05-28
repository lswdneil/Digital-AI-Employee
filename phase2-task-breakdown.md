# Phase 2 — Agent Team Engine: 实现任务清单

## 背景

基于 learn-claude-code 的**文件收件箱 + 策略化 Agent 团队**模式，用 Pi SDK 的 AgentSession 作为子 Agent 载体。

**设计文档**: `docs/09-orchestration-design.md`

## 文件结构

```
packages/desktop/src/process/services/employee1/orchestration/
  ├── message-bus.ts         ← 文件收件箱 JSONL + Protocol
  ├── sub-agent-session.ts   ← Pi SDK AgentSession 包装器
  ├── team-strategy.ts       ← TeamStrategy 接口 + 5 种内置策略
  ├── sub-agent-pool.ts      ← 子 Agent 生命周期管理
  └── agent-team-engine.ts   ← 外部入口 + 策略选择
```

## 实现顺序

### Iteration 1: MessageBus (文件收件箱)

`orchestration/message-bus.ts`

核心机制：每个 Agent 有一个 `.jsonl` 文件作为收件箱。发消息 = append 一行 JSON。读消息 = 读文件 + 删除。

```typescript
interface Message {
  id: string
  from: string
  to: string
  type: 'message' | 'result' | 'shutdown_request' | 'shutdown_response' 
        | 'approval_request' | 'approval_response' | 'info_request'
  content: string
  metadata?: Record<string, unknown>
  ts: number
}

export class MessageBus {
  private mailDir: string

  constructor(teamDir: string) {
    // teamDir = path.join(getDataPath(), 'employee1-teams', teamId)
    this.mailDir = path.join(teamDir, 'mailboxes')
  }

  // 确保收件箱目录存在
  private ensureDir(): void { 
    mkdirSync(this.mailDir, { recursive: true }) 
  }

  // 发送消息到指定 Agent 的收件箱
  async send(msg: Omit<Message, 'id' | 'ts'>): Promise<void> {
    // 生成 uuid, 记录时间戳
    // append JSON line 到 {mailDir}/{to}.jsonl
  }

  // 读取指定 Agent 的收件箱（消费式读取）
  async read(name: string): Promise<Message[]> {
    // 读 {mailDir}/{name}.jsonl 所有行
    // 解析 JSON
    // 删除文件（消费式）
    // 返回消息数组
  }

  // 获取收件箱路径
  private inboxPath(name: string): string {
    return path.join(this.mailDir, `${name}.jsonl`)
  }
}

// 协议层
interface ProtocolState {
  requestId: string
  type: string
  sender: string
  target: string
  status: 'pending' | 'approved' | 'rejected' | 'completed'
  payload?: string
  createdAt: number
}

export class Protocol {
  private pending: Map<string, ProtocolState> = new Map()

  // 发起 shutdown 请求
  requestShutdown(agentName: string): ProtocolState { ... }
  
  // 处理 shutdown 回复  
  resolveShutdown(requestId: string, approved: boolean): void { ... }

  // 发起 approval 请求
  requestApproval(agentName: string, action: string): ProtocolState { ... }
  
  // 处理 approval 回复
  resolveApproval(requestId: string, approved: boolean): void { ... }
}
```

**验证**: `bunx tsc --noEmit` — zero errors

---

### Iteration 2: SubAgentSession (子 Agent 载体)

`orchestration/sub-agent-session.ts`

Pi SDK 的 AgentSession 包装器，提供子 Agent 专用的 run/stop/dispose 接口。

```typescript
import { createAgentSession, AgentSession } from '@earendil-works/pi-coding-agent'
import type { Model } from '@earendil-works/pi-ai'
import { MessageBus } from './message-bus'

export interface SubAgentConfig {
  name: string
  role: string
  goal: string
  tools: string[]
  model: Model<any>
  bus: MessageBus
  maxTurns?: number  // 默认 10
}

export class SubAgentSession {
  private session: AgentSession | null = null
  private config: SubAgentConfig
  private abortController: AbortController | null = null

  constructor(config: SubAgentConfig) { this.config = config }

  // 执行单次任务
  async execute(task: string, context?: string): Promise<string> {
    // 1. 创建 AgentSession（使用受限工具集 + 角色 system prompt）
    // 2. 调用 session.prompt() 
    // 3. 监听事件，通过 MessageBus 转发结果
    // 4. return 摘要文本
  }

  // 多轮运行（持续检查 inbox，类似 learn-claude-code 的 idle loop）
  async runLoop(): Promise<void> {
    // while (没有收到 shutdown_request) {
    //   读 inbox → 有消息就处理
    //   自己的循环
    // }
  }

  // 停止
  async stop(): Promise<void> {
    this.abortController?.abort()
    this.session?.dispose()
    this.session = null
  }
}
```

**验证**: `bunx tsc --noEmit` — zero errors

---

### Iteration 3: TeamStrategy (策略接口 + Sequential)

`orchestration/team-strategy.ts`

```typescript
import { SubAgentSession, SubAgentConfig } from './sub-agent-session'
import { MessageBus } from './message-bus'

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
  artifacts?: string[]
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

// SequentialStrategy — 按依赖顺序执行
export class SequentialStrategy implements TeamStrategy {
  name = 'sequential'
  description = 'Task dependency graph execution'

  canHandle(task: string): boolean {
    // 匹配"重构"、"迁移"、"重写"等有明显先后依赖的任务
    return /重构|重写|迁移|refactor|rewrite|migrate|重构/i.test(task)
  }

  async execute(agents, bus, createSubAgent): Promise<StrategyResult[]> {
    const results: StrategyResult[] = []
    const completed = new Map<string, string>()
    
    // 按依赖排序
    const sorted = this.topologicalSort(agents)
    
    for (const spec of sorted) {
      // 收集依赖的输出
      const context = spec.dependencies
        ?.map(depId => {
          const depResult = results.find(r => r.agentName === depId)
          return depResult ? `[Context from ${depId}]:\n${depResult.summary}` : ''
        })
        .filter(Boolean)
        .join('\n\n---\n\n')
      
      const agent = createSubAgent(spec)
      const summary = await agent.execute(spec.task, context)
      results.push({ agentName: spec.name, summary })
      await agent.stop()
    }
    
    return results
  }

  private topologicalSort(agents: SubAgentSpec[]): SubAgentSpec[] {
    // Kahn 算法按依赖排序
    // 无依赖的先执行
    // ...
  }
}
```

**验证**: `bunx tsc --noEmit` — zero errors

---

### Iteration 4: ParallelStrategy + ReviewStrategy

加到 `orchestration/team-strategy.ts`

```typescript
// ParallelStrategy — 所有子 Agent 同时启动
export class ParallelStrategy implements TeamStrategy {
  name = 'parallel'
  description = 'Execute all agents in parallel'

  canHandle(task: string): boolean {
    // 匹配"收集"、"分析所有"、"搜索"等可并行任务
    return /搜索|收集|分析所有|scan|collect|analyze all|audit/i.test(task)
  }

  async execute(agents, bus, createSubAgent): Promise<StrategyResult[]> {
    // Promise.allSettled — 一个失败不影响其他
    const promises = agents.map(async (spec) => {
      const agent = createSubAgent(spec)
      const summary = await agent.execute(spec.task)
      await agent.stop()
      return { agentName: spec.name, summary } as StrategyResult
    })
    return Promise.all(promises)
  }
}

// ReviewStrategy — 一个实现一个审查
export class ReviewStrategy implements TeamStrategy {
  name = 'review'
  description = 'Work → Review → Approve/Revise cycle'

  canHandle(task: string): boolean {
    // 匹配需要质量控制的场景
    return /审查|review|审批|quality|规范|check/i.test(task)
  }

  async execute(agents, bus, createSubAgent): Promise<StrategyResult[]> {
    // agents[0] = implementer, agents[1] = reviewer
    let maxAttempts = 3
    let attempt = 0
    
    while (attempt < maxAttempts) {
      attempt++
      const implementer = createSubAgent(agents[0])
      const result = await implementer.execute(agents[0].task)
      await implementer.stop()
      
      const reviewer = createSubAgent(agents[1])
      reviewer.config.goal = '审查并给出通过/不通过的结论'
      const review = await reviewer.execute(
        `审查以下结果:\n${result}\n\n结论格式: PASSED: ... 或 FAILED: 原因`
      )
      await reviewer.stop()
      
      if (review.startsWith('PASSED')) {
        return [{ agentName: agents[0].name, summary: result }]
      }
      
      // 不通过则修改 task 描述，重试
      agents[0].task = `根据以下审查意见修改:\n${review}\n\n原任务: ${agents[0].task}`
    }
    
    // 超过最大重试次数
    return [{ agentName: agents[0].name, summary: 'Review failed after max attempts' }]
  }
}
```

**验证**: `bunx tsc --noEmit` — zero errors

---

### Iteration 5: AgentTeamEngine + 集成到 Employee #1

`orchestration/agent-team-engine.ts`

```typescript
import { MessageBus, Protocol } from './message-bus'
import { TeamStrategy, SubAgentSpec, StrategyResult, SequentialStrategy, ParallelStrategy, ReviewStrategy } from './team-strategy'
import { SubAgentSession } from './sub-agent-session'
import type { Model } from '@earendil-works/pi-ai'
import { getDataPath } from '@process/utils/utils'

export class AgentTeamEngine {
  private strategies: Map<string, TeamStrategy> = new Map()
  private bus: MessageBus
  private protocol: Protocol
  private teamId: string

  constructor(config: { model: Model<any> }) {
    this.teamId = generateId()
    const teamDir = path.join(getDataPath(), 'employee1-teams', this.teamId)
    this.bus = new MessageBus(teamDir)
    this.protocol = new Protocol()

    // 注册内置策略
    this.registerStrategy(new SequentialStrategy())
    this.registerStrategy(new ParallelStrategy())
    this.registerStrategy(new ReviewStrategy())
  }

  registerStrategy(strategy: TeamStrategy): void {
    this.strategies.set(strategy.name, strategy)
  }

  // 主入口：执行一个复杂任务
  async executeTask(task: string): Promise<string> {
    // 1. 选择策略
    const strategy = this.selectStrategy(task)

    // 2. 创建子 Agent 规范
    const agents = this.createAgentSpecs(task, strategy)

    // 3. 执行
    const results = await strategy.execute(
      agents,
      this.bus,
      (spec) => new SubAgentSession({
        name: spec.name,
        role: spec.role,
        goal: spec.goal,
        tools: spec.tools,
        model: config.model,
        bus: this.bus,
      })
    )

    // 4. 汇总
    return this.summarizeResults(results)
  }

  private selectStrategy(task: string): TeamStrategy {
    // 遍历注册的策略，调用 canHandle
    for (const [, strategy] of this.strategies) {
      if (strategy.canHandle(task)) return strategy
    }
    // 默认 sequential
    return this.strategies.get('sequential')!
  }

  private createAgentSpecs(task: string, strategy: TeamStrategy): SubAgentSpec[] {
    // 根据策略类型，解析 task 生成子 Agent 规范
    if (strategy.name === 'sequential') {
      return [
        { name: 'analyzer', role: 'Code Analyst', goal: 'Analyze the codebase', tools: ['read', 'grep', 'find'], task, dependencies: [] },
        { name: 'implementer', role: 'Software Engineer', goal: 'Implement changes', tools: ['read', 'write', 'edit'], task, dependencies: ['analyzer'] },
        { name: 'tester', role: 'QA Engineer', goal: 'Run tests', tools: ['bash', 'read'], task, dependencies: ['implementer'] },
      ]
    }
    if (strategy.name === 'parallel') {
      return [
        { name: 'search1', role: 'Searcher', goal: 'Search codebase', tools: ['grep', 'find'], task, dependencies: [] },
        { name: 'search2', role: 'Searcher', goal: 'Search codebase', tools: ['grep', 'find'], task, dependencies: [] },
      ]
    }
    return []
  }

  private summarizeResults(results: StrategyResult[]): string {
    return results.map(r => `## ${r.agentName}\n${r.summary}`).join('\n\n')
  }
}
```

**集成到 Employee #1**:
- `agent-service.ts` 的 `prompt()` 方法检测是否应该使用团队模式
- 如果 task 被识别为复杂任务（需要多 agent），调用 `AgentTeamEngine.executeTask()`
- 否则走原来的单 Agent 模式

**验证**: `bunx tsc --noEmit` — zero errors

---

### Iteration 6: E2E 验证

- `npm run dev` 启动
- 发送一个复杂 prompt: "重构 src/auth 模块"
- Employee #1 应该:
  1. 分析任务 → 选择 SequentialStrategy
  2. 创建 3 个子 Agent
  3. 执行并返回结果
- 观察 `{getDataPath()}/employee1-teams/{teamId}/mailboxes/` 下的 JSONL 文件
