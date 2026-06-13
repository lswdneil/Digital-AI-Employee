# E2E 编排演示：3-Agent Crew 重构 Auth Module

**日期**: 2026-05-29
**状态**: 脚本就绪 ⏳（需 Linux CI / API Key 执行）

---

## 1. 目标

验证 Employee #1 的 **AgentTeamEngine** 能端到端运行一个 3-agent crew 编排任务：

```
┌─────────────┐     ┌──────────────┐     ┌──────────┐
│  analyzer   │ ──► │ implementer  │ ──► │  tester  │
│ 代码分析师  │     │ 软件工程师   │     │ QA 工程师│
│ read/grep   │     │ write/edit   │     │ read/bash│
└─────────────┘     └──────────────┘     └──────────┘
```

任务：**"Refactor the auth module to use JWT tokens instead of sessions"**

---

## 2. 编排架构流

```
executeTask("Refactor auth...")
    │
    ├─ selectStrategy("Refactor...")
    │   └─ SequentialStrategy.canHandle() → true (匹配 /refactor/i)
    │
    ├─ createAgentSpecs("Refactor...", sequential)
    │   └─ 3 agents with dependency chain:
    │       analyzer (no deps)
    │       implementer [dep: analyzer]
    │       tester [dep: implementer]
    │
    ├─ SequentialStrategy.execute(agents, bus, createSubAgent)
    │   ├─ topologicalSort → [analyzer, implementer, tester]
    │   │
    │   ├─ createSubAgent(analyzer)
    │   │   → SubAgentSession(name: 'analyzer', tools: [read,grep,find,ls])
    │   │   → session.execute(task) → prompt → MessageBus.send(result)
    │   │   → collectResult() → 等待结果
    │   │
    │   ├─ createSubAgent(implementer)
    │   │   → SubAgentSession(name: 'implementer', tools: [read,write,edit,bash])
    │   │   → session.execute(task + depResults) → MessageBus.send(result)
    │   │   → collectResult()
    │   │
    │   └─ createSubAgent(tester)
    │       → SubAgentSession(name: 'tester', tools: [read,bash])
    │       → session.execute(task + depResults)
    │       → collectResult()
    │
    └─ summarizeResults(results)
        └─ markdown: "## analyzer\n...\n\n## implementer\n...\n\n## tester\n..."
```

---

## 3. 技术要点

| 组件 | 作用 | 实现文件 |
|------|------|---------|
| **AgentTeamEngine** | 编排入口，策略选择 | `orchestration/agent-team-engine.ts` |
| **SubAgentSession** | 每个子 agent 的 Pi SDK 包装 | `orchestration/sub-agent-session.ts` |
| **MessageBus** | agent 间文件收件箱通信 | `orchestration/message-bus.ts` |
| **SequentialStrategy** | 拓扑排序串行执行 | `orchestration/team-strategy.ts` |

每个子 agent 会：
1. 创建独立的 Pi AgentSession（对应 {model, tools}）
2. 执行 prompt（带上上游依赖的 dependencyResults）
3. 提取 assistant 最终回复
4. 通过 MessageBus 发送 `{type: 'result', to: 'orchestrator'}`

---

## 4. 执行方式

### Linux CI（推荐）
```bash
cd src/specai
bun vitest run tests/unit/employee1/e2e-orchestration.test.ts
```
需要设置 `OPENAI_API_KEY` 环境变量（GitHub Secrets 中已配置）

### Windows（跳过）
自动跳过（Pi SDK vitest ESM 兼容性问题）。
5/6 测试会被 `describe.runIf(piAvailable)` 跳过。

### CI 手动触发
```bash
# GitHub → Actions → Employee #1 CI → Run workflow
# Input: runE2E = true
```

---

## 5. 验收标准

| # | 标准 | 验证方法 |
|---|------|---------|
| 1 | AgentTeamEngine 使用真实模型构造成功 | `new AgentTeamEngine({ model })` 不抛异常 |
| 2 | 3-agent 编排产生非空结果 | result.length > 50, 包含 3 个 agent section |
| 3 | 结果格式为 markdown | 包含 `## analyzer`, `## implementer`, `## tester` 标题 |
| 4 | SequentialStrategy 被选择 | refactor 任务 → sequential |
| 5 | ParallelStrategy 可被选择 | scan 任务 → parallel |
| 6 | ReviewStrategy 可被选择 | review 任务 → review |
| 7 | 全部 agent session 在完成后 dispose | engine.dispose() 不抛出 |

---

## 6. 预期输出示例

```
## analyzer
[Analysis] The auth module currently uses session-based authentication with
server-side session storage. The code is located in `src/auth/session.ts` and
`src/auth/middleware.ts`. Key findings:
- Session tokens are stored in Redis (production) / memory (dev)
- Token expiry is 24 hours with no refresh mechanism
- Session validation occurs in middleware.ts:authenticate()

## implementer
[Implementation] Refactored the auth module:
1. Created `src/auth/jwt.ts` - JWT token generation with RS256 signing
2. Updated `src/auth/middleware.ts` - Replaced session validation with JWT verify
3. Updated `src/auth/session.ts` - Added JWT claims mapping
4. Key changes: stateless auth, no Redis dependency, configurable TTL

## tester
[Verification] Testing the JWT refactoring:
- Unit tests pass for token generation and validation
- Token expiry and refresh flows tested
- Middleware correctly extracts user from valid tokens
- Invalid/expired tokens return 401 as expected
```

---

## 7. 注意事项

- **耗时**: 每 agent ~10-30s prompt，总计 ~1-2 分钟
- **Token 消耗**: 约 5000-15000 tokens/agent × 3 = 15000-45000 tokens
- **模型**: 当前使用 `gpt-4o`，可用 `getModel('anthropic', 'claude-sonnet-4-20250514')` 替换
- **无副作用**: 每个 session 完成后 dispose，MessageBus 目录进入系统 temp

## 8. 相关文件

| 文件 | 用途 |
|------|------|
| `tests/unit/employee1/e2e-orchestration.test.ts` | E2E 测试脚本 |
| `.github/workflows/employee1-ci.yml` | CI 配置 |
| `orchestration/agent-team-engine.ts` | 编排引擎 |
| `orchestration/team-strategy.ts` | 策略实现 |
| `orchestration/sub-agent-session.ts` | 子 agent 包装 |
| `orchestration/message-bus.ts` | agent 通信 |
