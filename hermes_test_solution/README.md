# OPC Employee #1 v3 — 自动化测试体系方案

> **版本**: 2.0 (行业标准五层测试 + 自动修复闭环)
> **生成日期**: 2026-06-09
> **项目路径**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3`
> **技术栈**: Electron + React + TypeScript + Vitest + Playwright + Pi SDK

---

## 你的痛点

```
当前流程:
  改代码 → 人工启动app → 手动操作UI → 发现bug → 截图 → 反馈给agent → 等待修复 → 人工重新验证
                                                                                ↑
                                                                       人在环里，每一步都在等
```

**行业标准目标**:

```
改代码+写测试 → git commit → 自动跑(5层) → 失败 → agent自动修复 → 通过才合入
                                            ↑
                                    人不介入循环体
```

---

## 行业五层测试体系

这是 Cursor、Copilot、Claude Code Desktop 等 AI Agent 桌面应用普遍采用的分层架构。

```
                     ┌─────────────────────────────────┐
                     │  第五层: 录制回放/回归测试       │  ← 长期
                     │  (用户交互录制 + CI重放检测退化)  │
                     ├─────────────────────────────────┤
                     │  第四层: 评估测试 (Eval)         │  ← 中期 — 解决"启动app手动测"
                     │  (真实LLM + 真实任务, 自动评分)   │
                     ├─────────────────────────────────┤
                     │  第三层: LLM契约/快照测试        │  ← 中期
                     │  (响应格式回归 + IPC 通道契约)    │
                     ├─────────────────────────────────┤
                     │  第二层: Mock LLM 测试           │  ← 短期 — 解决"测试隔离"
                     │  (FauxProvider + createHarness)  │
                     ├─────────────────────────────────┤
                     │  第一层: 传统软件测试             │  ← 现有 — 修复 "stale assertion"
                     │  (单元+组件+集成+E2E, 1124测试)   │
                     └─────────────────────────────────┘
                     
                     ╔══════════════════════════════════╗
                     ║  元层: Auto-Fix 循环              ║
                     ║  (测试失败 → agent自动修复代码)    ║
                     ╚══════════════════════════════════╝
```

---

## 当前诊断（精确数据）

### 1. 测试规模

| 指标 | 数据 |
|------|------|
| 总测试数 | 1124 passed, **4 failed**, 8 skipped |
| 测试文件 | ~126 个 |
| 工具链 | Vitest + Playwright + @testing-library/react |
| 覆盖率阈值 | 当前均为 0（未启用） |
| CI 自动运行 | ❌ 无 |
| Pre-commit 钩子 | ❌ 无 |

### 2. 4 个失败（全部是 stale assertion — 代码变了但测试没更新）

| 文件 | 错误 | 根因 | 修复 |
|------|------|------|------|
| `httpBridge.test.ts` | 期望端口 13400，实际 0 | 端口逻辑变了 | 更新期望值 |
| `feedbackBridge.test.ts` | 压缩日志中缺"today backend" | 数据格式变了 | 更新断言 |
| `backendStartupFailure.test.ts` | 返回 `backend_startup_failed` 而不是 `incomplete_installation` | 分类逻辑变了 | 更新 mock 或期望 |
| `provider-e2e.test.ts` | provider 39 > 25 | 新增了 provider | 更新阈值 |

**共性问题**: 不是代码坏了，是测试写死了旧的值，代码演进后测试忘了更新。

### 3. 跨文件污染

`agent-service.test.ts` / `ws-event-bridge.test.ts` / `pipeline-diagnostic.test.ts` **单独跑全过**，但在完整套件中失败。根因是共享的 Vitest 全局 mock 被其他测试文件污染。这是 Vitest 项目通病，需要在第二层解决。

---

## Layer 1: 传统软件测试（基础设施加固）

**目标**: 让现有 1124 个测试稳定、可自动运行、有门槛保护。

### 1.1 修复 4 个 stale assertion（30 分钟）

```typescript
// httpBridge.test.ts:43
expect(result).toBe('http://127.0.0.1:0');  // 更新硬编码值

// provider-e2e.test.ts:81
expect(merged.length).toBeLessThan(40);      // 从 25 → 40
```

### 1.2 修复跨文件污染

在 `vitest.setup.ts` 中加入全局状态清理:

```typescript
afterEach(() => {
  // 清理所有可能泄漏的全局状态
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
```

### 1.3 开启覆盖率阈值

```typescript
thresholds: {
  lines: 70,
  functions: 60,
  branches: 60,
  statements: 70,
}
```

### 1.4 CI 自动运行（GitHub Actions）

集成 `vitest run` + 覆盖率报告 + 失败通知。

### 1.5 Pre-commit 钩子

`vitest run --changed` — 只跑变更文件的测试。跳过已知失败的豁免列表。

---

## Layer 2: Mock LLM 测试（行业标准做法）

**目标**: 用可控的"假 LLM"替代 `vi.mock()` 手动模拟，保证测试隔离。

### 问题

Employee #1 现有的 15 个测试文件用 `vi.mock()` 模拟 `@earendil-works/pi-coding-agent`:

```typescript
vi.mock('@earendil-works/pi-coding-agent', () => ({
  createAgentSession: vi.fn(() => mockSession),
}));
```

这样做的问题：
- 每个测试文件各自写 mock，不一致
- Mock 泄漏到其他文件（跨文件污染的根因）
- 不能模拟 LLM 流式响应、错误等边界条件

### 解决方案：复用 Pi SDK 的 FauxProvider

Pi SDK 已经在 `packages/coding-agent/test/suite/harness.ts` 提供：

```typescript
import { createHarness } from '@earendil-works/pi-coding-agent/test/suite/harness';

const harness = await createHarness({
  systemPrompt: 'You are a test assistant.',
  tools: [myTool],
});

// 控制 LLM 返回什么
harness.setResponses([
  { type: 'text', text: 'Hello!' },
  { type: 'tool_use', name: 'read', input: { path: '/tmp/test.txt' } },
]);

// 执行并验证
await harness.session.prompt('帮我看看这个文件');
expect(harness.eventsOfType('tool_call')).toHaveLength(1);
```

### 实施计划

1. 新建 `packages/desktop/src/test-util/create-employee1-harness.ts`
   — 封装 `createHarness()`，注入 Employee #1 特有的配置、工具、provider 池

2. 迁移 `agent-service.test.ts` / `ws-event-bridge.test.ts` / `pipeline-diagnostic.test.ts`
   — 从 `vi.mock()` 改为 `createEmployee1Harness()`

3. 新增 Edge Case 测试:
   - LLM 返回空内容
   - LLM 返回错误
   - LLM 流式中断
   - LLM 超时
   - 并发 prompt

---

## Layer 3: LLM 契约/快照测试

**目标**: 捕获 LLM 响应格式的回归，避免 API 升级后静默崩溃。

### 3.1 IPC 通道契约

Employee #1 的 main↔renderer 通过 IPC 通信，两端类型不一致是常见 bug。

```typescript
// 定义所有 IPC 通道的请求/响应 schema
const IPC_CONTRACTS = {
  'e1:session:create': {
    request: z.object({ model: z.string(), systemPrompt: z.string() }),
    response: z.object({ sessionId: z.string(), status: z.enum(['ok', 'error']) }),
  },
  'e1:session:sendMessage': {
    request: z.object({ sessionId: z.string(), message: z.string() }),
    response: z.object({ reply: z.string(), toolCalls: z.array(z.any()) }),
  },
};
```

### 3.2 LLM 响应快照

```typescript
test('tool_call response format is stable', () => {
  const mockResponse = {
    content: '',
    toolCalls: [{
      id: 'call_123',
      type: 'function',
      function: { name: 'execute_command', arguments: '{}' },
    }],
  };
  expect(parseToolCalls(mockResponse)).toMatchSnapshot();
});
```

### 3.3 Server API 合约（已部分实现）

`server.test.ts` 已有 41 个合约测试覆盖 API。需要补充：
- 错误路径（无效参数、未认证、超时）
- 边界情况（空 body、超长输入、并发请求）

---

## Layer 4: 评估测试 (Eval Tests)

**这是解决你痛点最核心的一层。**

### 原理

不是测函数返回值，而是给 Agent **一个真实任务**，用真实 LLM 执行，然后**自动评分**看它干得好不好。

```
Cursor 的做法: 100+ 编程任务 → 自动评估修改是否正确
Copilot 的做法: 录制真实交互 → 重放 → 比对输出是否退化
```

### 对你来说

你已经有两个 eval 脚本：
- `tests/employee1-full-test.ts` — 启动 server → 测 API → 测 WebSocket → 调真实 LLM
- `tests/e2e-verify.mjs` — 同上但更轻量

它们的问题是：
1. 需要手动运行（`DEEPSEEK_KEY=sk-xxx npx tsx ...`）
2. 没有自动评分（只 report pass/fail）
3. 没有集成到 CI

### 改进方案

```typescript
// tests/eval/agent-capabilities.eval.ts
import { startEmployee1Server } from '@process/services/employee1/server';

describe('Agent Capability Eval Suite', () => {
  let server: { port: number };
  let client: EvalClient;

  beforeAll(async () => {
    server = await startEmployee1Server({} as any, undefined);
    client = new EvalClient(server.port, process.env.DEEPSEEK_KEY!);
  });

  // 场景1: 创建 provider + 发现模型
  test('can add DeepSeek provider and discover models', async () => {
    const score = await client.runScenario({
      prompt: '帮我添加 DeepSeek 并列出可用模型',
      checks: [
        { metric: 'provider_created', weight: 0.3 },
        { metric: 'models_discovered', weight: 0.3, min: 1 },
        { metric: 'no_errors', weight: 0.4 },
      ],
    });
    expect(score).toBeGreaterThanOrEqual(0.7);
  });

  // 场景2: 对话历史 CRUD
  test('can create, list, and delete conversations', async () => {
    const score = await client.runScenario({
      prompt: '创建一个对话，发一条消息，然后删除它',
      checks: [
        { metric: 'conversation_created', weight: 0.2 },
        { metric: 'message_sent', weight: 0.3 },
        { metric: 'conversation_deleted', weight: 0.3 },
        { metric: 'no_errors', weight: 0.2 },
      ],
    });
    expect(score).toBeGreaterThanOrEqual(0.8);
  });
});
```

### Eval 场景优先级

| 优先级 | 场景 | 价值 |
|--------|------|------|
| P0 | Provider CRUD + 模型发现 | 每次改 provider 逻辑后验证 |
| P0 | 对话创建/发消息/删除 | 每次改对话模块后验证 |
| P1 | WebSocket 流式响应 | 验证事件驱动架构 |
| P1 | 多 Agent 编排 | 验证团队/策略引擎 |
| P2 | 技能加载/卸载 | 验证技能系统 |
| P2 | MCP 工具发现 | 验证工具系统 |

### 评分标准

```
≥ 0.9 → 完美通过 (自动合入)
≥ 0.7 → 可接受 (人工审查)
< 0.7 → 失败 (触发 auto-fix 循环)
```

---

## Layer 5: 录制回放 / 回归测试

**目标**: 防止"修了一个 bug 坏了另一个功能"。

### 做法

```typescript
// 录制: 每次成功 eval 运行, 保存 request/response 对
client.on('scenario_complete', ({ scenario, result }) => {
  saveScenario({
    name: scenario.name,
    prompt: scenario.prompt,
    apiSequence: result.apiCalls,     // 脱敏后的 API 调用序列
    expectedChecks: scenario.checks,
    timestamp: Date.now(),
  });
});

// 回放: CI 中重放所有录制场景
test('replay: all recorded scenarios still pass', async () => {
  const scenarios = loadRecordedScenarios();
  for (const s of scenarios) {
    const score = await client.runScenario(s);
    expect(score).toBeGreaterThanOrEqual(s.originalScore * 0.9);
  }
});
```

### 实现时机

Eval 层稳定运行 1-2 周后，积累足够场景再开此层。**初期不需要。**

---

## 元层: Auto-Fix 闭环

**这才是根治你痛点的核心机制** — 测试失败时 agent 自动修复，人不参与。

### 架构

```
                    ┌──────────────────────┐
                    │  vitest --watch (后台) │
                    └──────┬───────────────┘
                           │ 测试失败事件
                           ▼
                    ┌──────────────────────┐
                    │  TestFixMonitor       │  ← 新脚本, ~50 行
                    │  (监听 vitest 输出)    │
                    └──────┬───────────────┘
                           │ 失败详情 → fix prompt
                           ▼
                    ┌──────────────────────┐
                    │  AgentTeamEngine      │  ← 已有
                    │  (TestFixStrategy)    │
                    └──────┬───────────────┘
                           │ ACP dispatch
                           ▼
                    ┌──────────────────────┐
                    │  OpenCode / Claude    │  ← 已有
                    │  分析失败 → 修复代码   │
                    └──────┬───────────────┘
                           │ git add + git commit
                           ▼
                    ┌──────────────────────┐
                    │  vitest 自动重跑      │
                    │  (watch 模式检测变更)  │
                    └──────┬───────────────┘
                           │
              ┌────────────┴────────────┐
              ▼                         ▼
       测试通过 ✅              仍失败 → 再循环 (最多3次)
       闭环完成                         失败则通知人
```

### 已存在的组件（不需要重写）

| 组件 | 状态 | 拿来用 |
|------|------|--------|
| MultiAgentOrchestrator | ✅ 已实现 | 协调 fix 流程 |
| Git worktree isolation | ✅ 已实现 | 修复在隔离分支 |
| ACP dispatch | ✅ 已实现 | 派 OpenCode 修代码 |
| QualityGuardian | ✅ 已实现 | 验证修复质量 |
| `npx vitest --watch` | ✅ 已安装 | 文件变更自动重跑 |

### 需要新写的 (~100 行)

1. **`scripts/test-fix-monitor.mjs`** — 监听 vitest output，检测失败，构造 fix prompt
2. **`TestFixStrategy`** — 注册到 AgentTeamEngine，把测试报错转为修复任务

### 修复 prompt 格式

```
╔═══════════════════════════════════════════════╗
║  测试文件: tests/unit/employee1/server.test.ts ║
║  失败测试: POST /api/assistants creates       ║
║  错误: expected 500 to be 201                 ║
║  堆栈: server.test.ts:123:25                  ║
║  ─────────────────────────────────────         ║
║  源码上下文: routes/assistants.ts:45-52       ║
║                                               ║
║  请分析原因并修复代码。修复后 vitest 会自动    ║
║  重跑确认。最多尝试 3 次。                     ║
╚═══════════════════════════════════════════════╝
```

---

## 实施路线图

| 阶段 | 内容 | 工作量 | 效果 |
|------|------|--------|------|
| **Phase 0** | 修复 4 个 stale assertion | 30 分钟 | 基线全绿 |
| **Phase 1** | 开启覆盖率阈值 + CI 自动运行 + pre-commit | 2 小时 | 门禁就位 |
| **Phase 2** | 修复跨文件污染 + 引入 FauxProvider | 4 小时 | 测试稳定、可隔离 |
| **Phase 3** | 实现评估测试 (Eval) 5-10 个场景 | 8 小时 | **从此不用手动启动app验证** |
| **Phase 4** | 搭建 Auto-Fix 闭环 | 4 小时 | 测试失败→agent自动修 |
| **Phase 5** | 契约测试 + 快照 + 录制回放 | 8 小时 | 全面回归防护 |

### 各阶段的收益曲线

```
收益 (减少人工测试时间)
  ↑
  |                                    ● Phase 4 (auto-fix 循环)
  |                                ● Phase 3 (eval 层)
  |                          ● Phase 2 (mock LLM)
  |                    ● Phase 1 (门禁)
  |              ● Phase 0 (修基线)
  ●── 当前
  └──────────────────────────────────────────→ 时间
     今天       本周        下周        2周后
```

---

## 对比你当前 vs 行业标准

| 维度 | 你当前 (Employee #1) | 行业标准 (Cursor/Copilot/Claude) | 差距 |
|------|---------------------|--------------------------------|------|
| 单元测试 | ✅ 1124 个 | ✅ 类似规模 | 无 |
| Mock LLM | ⚠️ vi.mock() 手动做 | ✅ FauxProvider / FakeLLM | 短期 |
| CI 自动运行 | ❌ 无 | ✅ GitHub Actions / Jenkins | 短期 |
| Eval 测试 | ⚠️ 有脚本但手动运行 | ✅ CI 自动跑 100+ 场景 | 中期核心 |
| 录制回放 | ❌ 无 | ✅ 用户交互录制 + 重放 | 长期 |
| Auto-Fix | ❌ 无 | ❌ 极少有 (Cursor 部分) | **先发优势** |

**Auto-Fix 循环是行业尚未标准化的差异化能力** — 你的 MultiAgentOrchestrator + ACP dispatch 架构已经为它铺好了路。

---

## 相关文档

| 文档 | 路径 | 说明 |
|------|------|------|
| 实施指南 | `implementation-guide.md` | 从 Phase 0 到 Phase 5 的分步操作 |
| 配置模板 | `configs/` | pre-commit / CI / Stryker / 覆盖率 |
| Pi SDK 测试 harness | `src/pi/packages/coding-agent/test/suite/harness.ts` | FauxProvider 核心 |
| 现有评估脚本 | `tests/employee1-full-test.ts` | 可改造为 Eval 框架 |
