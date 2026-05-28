# 09 — Orchestration Engine Design (Agent Team Strategy)

**Version**: 0.2.0  
**Status**: Draft  
**Supersedes**: `docs/04-orchestration.md` (v0.1.0 — CrewAI-inspired)

---

## 1. Why This Design

### 1.1 背景

最初的 04-orchestration.md 基于 **CrewAI patterns → TypeScript reimplementation** 的思路设计。经过对三个参考项目的深入分析，我们改变了方向：

| 来源 | 我们学到什么 |
|------|------------|
| **CrewAI** | 声明式编排的思想框架（Agent + Task + Crew） |
| **learn-claude-code (s15-s16)** | 文件收件箱 + daemon 线程 + 协议握手的实战模式 |
| **Pi SDK** | 我们已有 `createAgentSession` 可以创建任意数量的子 Agent |

### 1.2 核心决策

> **Employee #1 的编排引擎基于 learn-claude-code 的实战模式，使用 Pi SDK 的 AgentSession 作为子 Agent 载体，文件收件箱作为通信机制。**

理由：

| 为什么不直接用 CrewAI 的声明式模型 | 为什么不用我的原始方案（函数调用） |
|--------------------------------|-------------------------------|
| TypeScript 里没有 Python Pydantic 的对等物 | 无持久化，crash 全丢 |
| Agent 定义字段太多（role/goal/backstory/...）对简单场景太重 | 无真并行（同线程串行） |
| CrewAI 的通信是单向的（task→task），不支持双向消息 | 无多轮活跃子 Agent |
| A2A 协议目前不需要跨进程通信 | 无协议握手，全凭函数签名 |
| CrewAI 的 checkpoint 机制太重，JSON 文件更简单 | 无可观察性，debug 困难 |

---

## 2. 架构总览

```
┌──────────────────────────────────────────────────────┐
│              AgentTeamEngine                          │
│                                                      │
│  ┌─────────────┐   ┌────────────────────────────┐   │
│  │  Lead Agent  │   │    Strategy Selector       │   │
│  │ (Pi Session) │   │  (任务分析 → 策略匹配)      │   │
│  └──────┬───────┘   └───────────┬────────────────┘   │
│         │                       │                     │
│         ▼                       ▼                     │
│  ┌────────────────────────────────────────────────┐  │
│  │            TeamStrategy (抽象基类)               │  │
│  │  ┌──────────┐ ┌──────────┐ ┌────────────────┐  │  │
│  │  │Sequential│ │ Parallel │ │ Hierarchical   │  │  │
│  │  │ Strategy │ │ Strategy │ │ Strategy       │  │  │
│  │  └──────────┘ └──────────┘ └────────────────┘  │  │
│  │  ┌──────────┐ ┌──────────┐ ┌────────────────┐  │  │
│  │  │ Review   │ │ Debate   │ │ Custom         │  │  │
│  │  │ Strategy │ │ Strategy │ │ Strategy       │  │  │
│  │  └──────────┘ └──────────┘ └────────────────┘  │  │
│  └─────────────────────┬──────────────────────────┘  │
│                        │                              │
│                        ▼                              │
│  ┌────────────────────────────────────────────────┐  │
│  │  SubAgentSession       SubAgentSessionPool      │  │
│  │  ┌──────────────┐     ┌──────────────────┐     │  │
│  │  │ AgentSession │     │ • create()       │     │  │
│  │  │ • prompt()   │     │ • acquire()      │     │  │
│  │  │ • messages[] │     │ • release()      │     │  │
│  │  │ • dispose()  │     │ • pool.size      │     │  │
│  │  └──────────────┘     └──────────────────┘     │  │
│  └────────────────────┬───────────────────────────┘  │
│                       │                               │
│                       ▼                               │
│  ┌────────────────────────────────────────────────┐  │
│  │  MessageBus (文件收件箱 / JSONL)                 │  │
│  │  ┌──────────────────┐ ┌──────────────────┐     │  │
│  │  │ Inbox (.jsonl)   │ │ Protocol         │     │  │
│  │  │ • send(to, msg)  │ │ • shutdown_*     │     │  │
│  │  │ • read(name)     │ │ • approval_*     │     │  │
│  │  │ • list()         │ │ • info_request   │     │  │
│  │  └──────────────────┘ └──────────────────┘     │  │
│  └────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────┘
```

---

## 3. 模块设计

### 3.1 TeamStrategy — 抽象策略基类

所有策略实现同一接口，Engine 不关心具体策略是什么：

```typescript
// src/orchestration/team-strategy.ts

interface SubAgentSpec {
  name: string
  role: string            // System prompt
  goal: string
  tools: string[]          // Tool names: 'read', 'write', 'bash', 'grep'...
  task: string             // The task to execute
  dependencies?: string[]  // Wait for these agents to finish first
}

interface StrategyResult {
  agentName: string
  summary: string
  artifacts?: string[]     // Files created/modified
}

interface TeamStrategy {
  readonly name: string
  readonly description: string
  
  // Returns true if this strategy is suitable for the given task
  canHandle(task: string): boolean
  
  // Execute the strategy with given sub-agents
  execute(
    agents: SubAgentSpec[],
    bus: MessageBus
  ): Promise<StrategyResult[]>
}
```

### 3.2 内置策略

```typescript
// 1. SequentialStrategy — 任务按顺序执行
//    Agent A → Agent B (等待 A 的输出) → Agent C (等待 B 的输出)
class SequentialStrategy implements TeamStrategy {
  name = 'sequential'
  description = '任务按顺序执行，每个 Agent 等待前一个完成'
  
  async execute(agents: SubAgentSpec[], bus: MessageBus) {
    const results: StrategyResult[] = []
    for (const agent of agents) {
      const result = await this.runAgent(agent, bus)
      results.push(result)
    }
    return results
  }
}

// 2. ParallelStrategy — 任务并行执行
//    Agent A ──┐
//    Agent B ──┤→ 同时启动
//    Agent C ──┘
class ParallelStrategy implements TeamStrategy {
  name = 'parallel'
  description = '任务并行执行，所有 Agent 同时启动'
  
  async execute(agents: SubAgentSpec[], bus: MessageBus) {
    return Promise.all(agents.map(a => this.runAgent(a, bus)))
  }
}

// 3. HierarchicalStrategy — Manager 分配任务
//    Manager Agent (LLM 调用) → 分析任务 → 动态分配子任务
//    ├─ Agent A
//    ├─ Agent B
//    └─ Agent C
class HierarchicalStrategy implements TeamStrategy {
  name = 'hierarchical'
  description = 'Manager Agent 分析任务后动态分配子任务'
}

// 4. ReviewStrategy — 工作 + 审查
//    Agent A (实现) → Agent B (审查)
//    如果 B 不通过 → A 修改 → B 再审
class ReviewStrategy implements TeamStrategy {
  name = 'review'
  description = '一个 Agent 执行，另一个审查，不通过则循环'
}

// 5. DebateStrategy — 多个 Agent 提出方案，选择最佳
//    Agent A 提案 ──┐
//    Agent B 提案 ──┤→ Lead 选择最佳
//    Agent C 提案 ──┘
class DebateStrategy implements TeamStrategy {
  name = 'debate'
  description = '多个 Agent 各自提出方案，Lead 选择最佳'
}
```

### 3.3 MessageBus — 文件收件箱

```typescript
// src/orchestration/message-bus.ts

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

class MessageBus {
  private mailDir: string  // ~/.employee1/mailboxes/
  
  constructor(teamWorkDir: string) {
    this.mailDir = path.join(teamWorkDir, 'mailboxes')
  }

  // 发送消息 = 往对方文件 append 一行 JSON
  async send(msg: Omit<Message, 'id' | 'ts'>): Promise<void>

  // 读取收件箱 = 读文件 + 删除（消费式）
  async read(name: string): Promise<Message[]>

  // 收件箱路径
  private inboxPath(name: string): string  // {mailDir}/{name}.jsonl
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

class Protocol {
  private pending: Map<string, ProtocolState>

  // shutdown: Lead → 子 Agent
  async requestShutdown(agentName: string): Promise<void>
  async handleShutdownRequest(msg: Message): Promise<void>

  // approval: 子 Agent → Lead → 用户
  async requestApproval(agentName: string, action: string): Promise<boolean>
  async handleApprovalRequest(msg: Message): Promise<void>
}
```

### 3.4 SubAgentSession — 子 Agent 载体

```typescript
// src/orchestration/sub-agent-session.ts

class SubAgentSession {
  private session: AgentSession
  private name: string
  private bus: MessageBus
  
  constructor(config: {
    name: string
    role: string
    goal: string
    tools: string[]
    model: Model<any>
    bus: MessageBus
  })

  // 执行一个任务
  async execute(task: string, context?: string): Promise<string>

  // 运行主循环（多轮模式）
  async run(): Promise<void>

  // 清理
  dispose(): void
}
```

### 3.5 AgentTeamEngine — 对外入口

```typescript
// src/orchestration/agent-team-engine.ts

class AgentTeamEngine {
  private strategies: Map<string, TeamStrategy>
  private bus: MessageBus
  private pool: SubAgentSessionPool

  constructor(config: {
    workDir: string
    model: Model<any>
    providerPool: ProviderPool
  })

  // 注册策略
  registerStrategy(strategy: TeamStrategy): void

  // 主入口：分析任务 → 选择策略 → 创建 Crew → 执行 → 汇总
  async executeTask(task: string): Promise<string>

  // 自动选择策略
  private selectStrategy(task: string): TeamStrategy
}
```

---

## 4. 生命周期

```
用户: "重构 auth 模块"

               ↓
Step 1: Lead Agent 分析任务
        → "这需要分析依赖 → 修改代码 → 写测试"
        → 调用 AgentTeamEngine.executeTask("重构 auth 模块")

               ↓
Step 2: Strategy Selector
        → SequentialStrategy.canHandle("重构") → true
        → 因为"重构"有明确的先后依赖：先分析才能修改，先修改才能测试

               ↓
Step 3: 创建 SubAgents
        → SubAgent("分析员", tools=[read,grep], deps=[])
        → SubAgent("实现员", tools=[read,write,edit], deps=["分析员"])
        → SubAgent("测试员", tools=[bash,read], deps=["实现员"])

               ↓
Step 4: SequentialStrategy.execute()
        → 分析员: AgentSession.prompt("分析依赖") → BUS.send("分析员","lead",结论)
        → 实现员: 读 lead 收件箱 → 拿到分析结论 → AgentSession.prompt("重构代码")
        → 测试员: 读 lead 收件箱 → 拿到新代码 → AgentSession.prompt("运行测试")

               ↓
Step 5: 汇总结果
        → Lead 收集所有 agents 的结论
        → 返回给用户
```

---

## 5. 策略选择规则

Engine 内置的策略选择逻辑（可被 `registerStrategy` 覆盖）：

| 任务特征 | 推荐策略 |
|---------|---------|
| 有明显先后依赖（重构、文档编写） | SequentialStrategy |
| 互相独立的子任务（多文件分析、多源数据收集） | ParallelStrategy |
| 任务大而模糊，需要分解（"搭一个后端"） | HierarchicalStrategy |
| 结果需要质量控制（代码生成、关键配置） | ReviewStrategy |
| 关键决策需要多角度分析（架构选型、技术方案） | DebateStrategy |

Lead Agent 也可以自主选择——在 analysis phase 里由 LLM 决定用哪个策略，或者由用户手动指定。

---

## 6. 文件结构

```
packages/desktop/src/process/services/employee1/
  ├── orchestration/
  │   ├── agent-team-engine.ts      ← 外部入口：executeTask()
  │   ├── team-strategy.ts          ← TeamStrategy 接口 + 内置实现
  │   ├── message-bus.ts            ← 文件收件箱 + Protocol
  │   ├── sub-agent-session.ts      ← 子 Agent 载体（Pi SDK 包装）
  │   ├── sub-agent-pool.ts         ← 子 Agent 生命周期管理
  │   └── README.md                 ← 开发和扩展指南
  ├── server.ts                     ← HTTP API（不变）
  ├── agent-service.ts              ← Lead Agent（增强）
  └── provider-pool.ts              ← LLM 提供商池（不变）
```

---

## 7. 扩展性

### 添加新策略

```typescript
class MyCustomStrategy implements TeamStrategy {
  name = 'my-custom'
  description = '...'
  canHandle(task: string): boolean { /* 匹配规则 */ }
  async execute(agents, bus) { /* 自定义逻辑 */ }
}

// 注册到 Engine
engine.registerStrategy(new MyCustomStrategy())
```

### 添加新协议

```typescript
type MessageType = 'message' | 'result' | 'shutdown_request' 
  | 'shutdown_response' | 'approval_request' | 'approval_response'
  | 'info_request' | 'my_new_protocol'  // 新增类型

class Protocol {
  handleMyNewProtocol(msg: Message): void { /* 自定义处理 */ }
}
```

---

## 8. 为什么不是...

### 使用工作队列（RabbitMQ/Redis）

太重量级。Employee #1 是桌面应用，不是分布式系统。JSONL 文件足够。

### 使用进程隔离（child_process）

太复杂。子 Agent 共享内存就够，不需要进程级隔离。Pi SDK 的 `dispose()` 可以正确清理资源。

### 实现完整 DAG 依赖图

第一版不需要。Sequential + Parallel 两种依赖模式覆盖 90% 场景。复杂 DAG 后续可加。

---

*Version History: v0.1.0 (2026-05-14) — Initial CrewAI-inspired design → v0.2.0 (2026-05-28) — Rewritten based on learn-claude-code patterns + modular strategy system*
