# SelfImprovementStrategy — Employee #1 自我进化策略

**版本**: 0.1.0  
**日期**: 2026-05-29  
**状态**: Proposal  
**参考**: [SkillOpt](https://microsoft.github.io/SkillOpt/) — Microsoft Research 的 Agent 技能优化框架

---

## 1. 设计目标

在 AgentTeamEngine 中新增一种策略，让 Employee #1 能够 **从自己的执行历史中学习**——分析失败的任务、生成技能改进 patch、验证后应用到技能文档中。

**类比 SkillOpt:**

| SkillOpt | SelfImprovementStrategy |
|----------|------------------------|
| Skill Document (Markdown) | Assistant 的 `context` 字段 |
| Rollout (Target 执行任务) | 已完成的 conversation messages |
| Reflect (Optimizer 分析轨迹) | Employee #1 自己作为 Optimizer 分析失败 |
| Edit Patches | 结构化 skill 修改建议 |
| Gate (验证集评估) | 单元测试 / Contract 测试 |
| Slow Update | 跨 session 纵向对比 |
| Meta Skill | 全局改进策略记忆 |

---

## 2. 架构

```
SelfImprovementStrategy.execute(completedTask, skillDoc)
  │
  ├─ 1. Rollout Analysis
  │    提取完成任务的消息轨迹、工具调用、最终结果
  │
  ├─ 2. Reflect (Optimizer)
  │    Employee #1 分析失败步骤 → 生成结构化 edit patches
  │    { type: 'add'|'modify'|'delete', target: string, content: string }
  │
  ├─ 3. Select (learning_rate)
  │    Top-K 排序，K = configurable (默认 3)
  │
  ├─ 4. Update
  │    应用 patches 到 skillDoc
  │
  └─ 5. Gate
      运行相关测试验证 → 通过则接受，否则回滚
```

---

## 3. 文件结构

```
orchestration/
├── agent-team-engine.ts       ← 修改：注册 SelfImprovementStrategy
├── team-strategy.ts           ← 新增：SelfImprovementStrategy 类
├── message-bus.ts             ← 不变
└── sub-agent-session.ts       ← 不变
```

---

## 4. SelfImprovementStrategy 接口

```typescript
// 在 team-strategy.ts 中新增

interface SkillPatch {
  type: 'add' | 'modify' | 'delete'
  target: string        // skill 文档中的章节/指令
  content: string       // 新增/修改的内容
  rationale: string     // 为什么做这个修改
  confidence: number    // 0-1，优化器的信心分数
}

interface SkillDocument {
  id: string
  name: string
  context: string       // Markdown 格式的技能文档内容
  version: number
  updatedAt: number
}

export class SelfImprovementStrategy implements TeamStrategy {
  readonly name = 'self-improvement'
  readonly description = 'Analyze task failures, generate skill patches, gate-validate'

  // 可配置参数
  private learningRate = 3        // 每轮最大 patch 数
  private minConfidence = 0.5     // 最小信心阈值
  private maxRetries = 2          // 最大 Gate 重试次数

  canHandle(task: string): boolean {
    // 只有显式调用，不自动匹配
    return task.startsWith('__self_improve__')
  }

  async execute(agents, bus, createSubAgent): Promise<StrategyResult[]> {
    // agents[0] = 待改进的 task/session 数据
    // agents[1] = (可选) 用作 Optimizer 的 agent 规格

    // 1. Rollout Analysis: 提取任务记录
    // 2. Reflect: 生成 patches
    // 3. Select: 按 confidence 排序，取 top-K
    // 4. Update: 应用 patches 到 skill doc
    // 5. Gate: 运行测试验证
  }
}
```

---

## 5. Reflect 阶段 — Optimizer Prompt 模板

```
你是一个技能优化器。分析以下 Agent 任务的执行记录，
找出可以改进的地方，生成结构化的技能修改建议。

## 当前技能文档
{skillDoc}

## 任务记录
{messages/trajectory}

## 失败分析
{分析哪些步骤失败，为什么}

## 输出格式
为每个改进建议输出一个 JSON patch：
{
  "type": "add|modify|delete",
  "target": "技能文档中的章节名",
  "content": "修改内容",
  "rationale": "为什么需要这个修改",
  "confidence": 0.0-1.0
}
```

---

## 6. 集成到 AgentTeamEngine

```typescript
// agent-team-engine.ts 修改点

constructor(config) {
  // ... 已有策略注册
  this.registerStrategy(new SequentialStrategy())
  this.registerStrategy(new ParallelStrategy())
  this.registerStrategy(new ReviewStrategy())
  // 新增：
  this.registerStrategy(new SelfImprovementStrategy({
    learningRate: 3,
    minConfidence: 0.5,
  }))
}

// AgentTeamEngine 新增方法：
async improveSkill(taskHistory: AgentMessage[], skillDoc: SkillDocument): Promise<SkillDocument> {
  const task = `__self_improve__\n${JSON.stringify({ history: taskHistory, skill: skillDoc })}`
  const result = await this.executeTask(task)
  // 从 result 中提取更新后的 skill doc
  return parseUpdatedSkill(result)
}
```

---

## 7. 验证方式

```bash
# 单元测试
npx vitest run tests/unit/employee1/team-strategy.test.ts

# 新增测试文件
tests/unit/employee1/self-improvement.test.ts

# Contract 测试
npx vitest run tests/unit/employee1/server.test.ts

# 全量
npx vitest run tests/unit/employee1/
```

---

## 8. 依赖

- 复用现有 `MessageBus` — patch 存储和传递
- 复用现有 `SubAgentSession` — Optimizer 用 Pi SDK 执行 Reflect
- 复用现有 `ReviewStrategy` — Gate 验证模式
- 新增 `SkillDocument` 类型定义
