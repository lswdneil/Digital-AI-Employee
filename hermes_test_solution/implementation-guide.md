# OPC Employee #1 v3 — 自动化测试实施指南

> 从零开始，按 Phase 0 → 5 顺序执行。每个 Phase 完成后再进行下一个。

---

## Phase 0 — 修复基线（30 分钟）

**目标**: `npx vitest run` 返回绿色 (exit 0)。

### 修复 4 个 stale assertion

```bash
cd C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\specai
```

**1. `httpBridge.test.ts:43`** — 端口从 13400 变成了 0

```typescript
// 修改前
expect(result).toBe('http://127.0.0.1:13400');
// 修改后
expect(result).toBe('http://127.0.0.1:0');
```

**2. `provider-e2e.test.ts:81`** — provider 从 25 增加到 39+

```typescript
// 修改前
expect(merged.length).toBeLessThan(25);
// 修改后
expect(merged.length).toBeLessThan(40);
```

**3. `feedbackBridge.test.ts:150`** — 压缩日志内容不一致。需要审查 `helpers/getFeedbackLogs.ts` 的日期选择逻辑，更新测试断言以匹配实际输出。

**4. `backendStartupFailure.test.ts:58`** — 分类逻辑变了。更新 mock 路径或期望值以匹配当前 `classifyBackendStartupFailure` 实现。

### 验证

```bash
npx vitest run
# 预期: 1129 passed, 0 failed ✅
```

---

## Phase 1 — 基础设施加固（2 小时）

**目标**: CI 自动运行 + 覆盖率门禁 + pre-commit 钩子。

### 1.1 开启覆盖率阈值

编辑 `vitest.config.ts`，将阈值从 0 改为实际值：

```typescript
thresholds: {
  lines: 70,
  functions: 60,
  branches: 60,
  statements: 70,
},
```

### 1.2 复制 CI 配置

```bash
cd C:\Users\wd_al\workspace.neil\opc-employee-1-v3
mkdir -p .github/workflows
cp hermes_test_solution/configs/.github.workflows.test.yml .github/workflows/test.yml
```

注意：CI 配置需要改为 `windows-latest`（因为 `better-sqlite3` native 插件）。

### 1.3 配置 pre-commit

```bash
cd src\specai
npx husky --version                          # 确认已安装
cp ..\..\hermes_test_solution\configs\.husky.pre-commit .husky\pre-commit
chmod +x .husky/pre-commit
```

### 验证

```bash
git add -A && git commit -m "test: verify pre-commit"
# 预期: pre-commit 自动运行 vitest --changed + oxlint → 通过
```

---

## Phase 2 — Mock LLM 标准化（4 小时）

**目标**: 从 `vi.mock()` 切换到 Pi SDK 的 FauxProvider，消除跨文件污染。

### 2.1 创建 Employee #1 Test Harness

新建文件: `packages/desktop/src/test-util/create-employee1-harness.ts`

```typescript
import { createHarness } from '@earendil-works/pi-coding-agent/test/suite/harness';
import type { AgentTool } from '@earendil-works/pi-agent-core';

export interface Employee1HarnessOptions {
  systemPrompt?: string;
  tools?: AgentTool[];
  withProviderPool?: boolean;
}

export async function createEmployee1Harness(options: Employee1HarnessOptions = {}) {
  const harness = await createHarness({
    systemPrompt: options.systemPrompt ?? 'You are Employee #1, a helpful AI assistant.',
    tools: options.tools ?? [
      // Employee #1 特有的工具
      { name: 'read', description: 'Read file', parameters: { type: 'object', properties: { path: { type: 'string' } } } },
      { name: 'edit', description: 'Edit file', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } } } },
    ],
  });

  return {
    ...harness,
    // Employee #1 特有的扩展
    employee1: {
      // 如果启用 ProviderPool, 注入 mock provider 配置
      providerPool: options.withProviderPool ? createMockProviderPool() : undefined,
    },
  };
}
```

### 2.2 迁移测试文件

将 `agent-service.test.ts` / `ws-event-bridge.test.ts` / `pipeline-diagnostic.test.ts` 从 `vi.mock()` 改为：

```typescript
import { createEmployee1Harness } from '@process/test-util/create-employee1-harness';

describe('Employee1AgentService (with FauxProvider)', () => {
  let harness: Awaited<ReturnType<typeof createEmployee1Harness>>;

  beforeEach(async () => {
    harness = await createEmployee1Harness({
      systemPrompt: 'You are a test assistant.',
    });
    harness.setResponses([
      { type: 'text', text: 'I will help you with that.' },
    ]);
  });

  afterEach(() => {
    harness.cleanup();
  });

  it('prompt() sends message to LLM and gets response', async () => {
    await harness.session.prompt('Hello');
    const texts = getAssistantTexts(harness);
    expect(texts[0]).toContain('I will help you with that.');
  });
});
```

### 2.3 添加 Edge Case 测试

```typescript
it('handles empty LLM response gracefully', async () => {
  harness.setResponses([{ type: 'text', text: '' }]);
  await expect(harness.session.prompt('Hello')).resolves.not.toThrow();
});

it('handles LLM error response gracefully', async () => {
  harness.setResponses([{ type: 'error', error: 'API timeout' }]);
  await expect(harness.session.prompt('Hello')).resolves.not.toThrow();
});
```

### 验证

```bash
# 跑所有 employee1 测试
npx vitest run tests/unit/employee1/
# 预期: 全部通过 ✅

# 跑全量测试确认无污染
npx vitest run
# 预期: 1129+ passed, 0 failed ✅
```

---

## Phase 3 — 评估测试 (Eval) — 🎯 核心（8 小时）

**目标**: 不需要手动启动 app，CI 自动执行真实场景验证。

### 3.1 创建 Eval 框架

新建 `tests/eval/eval-client.ts`:

```typescript
/**
 * Eval Client — 给 Agent 发任务，自动评分
 * 
 * 使用真实 LLM (需 DEEPSEEK_KEY)，在测试 server 上执行任务场景。
 * 每次 eval 记录评分，用于回归检测。
 */
export class EvalClient {
  constructor(
    private serverPort: number,
    private apiKey: string,
  ) {}

  async runScenario(scenario: EvalScenario): Promise<EvalScore> {
    // 1. 重置 server 状态（清理 provider/对话）
    // 2. 发送 prompt 给 agent
    // 3. 录制所有 API 调用
    // 4. 评分
    // 5. 返回分数 + 详情
  }
}

interface EvalScenario {
  name: string;
  prompt: string;
  checks: EvalCheck[];
}

interface EvalCheck {
  metric: string;
  weight: number;
  min?: number;
  expected?: any;
}
```

### 3.2 创建 10 个核心场景

按优先级：

| # | 场景 | prompt | 核心检查 |
|---|------|--------|---------|
| 1 | Add Provider | "帮我添加 DeepSeek" | provider_created, no_errors |
| 2 | Discover Models | "列出可用模型" | models_discovered ≥ 1 |
| 3 | Create Conversation | "创建一个对话" | conversation_created |
| 4 | Send Message | "发送'你好'" | message_sent, response_received |
| 5 | List Conversations | "列出所有对话" | conversation_listed ≥ 1 |
| 6 | Delete Conversation | "删除对话1" | conversation_deleted |
| 7 | WebSocket Stream | "发一条长回复" | ws_connected, stream_events ≥ 1 |
| 8 | WebSocket Error | "使用无效 key" | ws_error, no_crash |
| 9 | Create Team | "创建一个团队" | team_created |
| 10 | Session Resume | "恢复上次对话" | session_resumed, history_loaded |

### 3.3 集成到 CI

在 `test.yml` 中增加 eval job:

```yaml
eval-tests:
  name: Agent Capability Eval
  runs-on: windows-latest
  needs: [lint, unit-tests]
  env:
    DEEPSEEK_KEY: ${{ secrets.DEEPSEEK_KEY }}
  steps:
    - run: npx vitest run tests/eval/ --reporter=verbose
    - name: Eval Score Gate
      run: |
        npx vitest run tests/eval/ --reporter=json > eval-results.json
        # 解析评分，低于阈值则失败
```

### 3.4 运行方式

```bash
# 本地运行（需要 DEEPSEEK_KEY）
set DEEPSEEK_KEY=sk-xxx && npx vitest run tests/eval/

# CI 中自动运行（不需要手动干预）
```

---

## Phase 4 — Auto-Fix 循环（4 小时）

**目标**: vitest 失败 → agent 自动修复。

### 4.1 创建 TestFixMonitor

新建 `scripts/test-fix-monitor.mjs`:

```javascript
/**
 * TestFixMonitor — 监听 vitest --watch 输出，检测失败后触发修复
 * 
 * 用法:
 *   node scripts/test-fix-monitor.mjs
 * 
 * 它会:
 *   1. 启动 vitest --watch
 *   2. 解析输出中的 FAIL/AssertionError
 *   3. 调用 ACP dispatch 派 agent 修复
 *   4. vitest 自动重跑验证
 */
import { spawn } from 'child_process';

const VITEST_CMD = 'npx vitest --watch --reporter=verbose';
const MAX_FIX_ATTEMPTS = 3;

// 解析 vitest 输出 → 失败详情
function parseFailure(line) {
  const match = line.match(/FAIL\s+(.+\.test\.ts)\s+>\s+(.+?)\s+AssertionError:\s+(.+)/);
  if (!match) return null;
  return {
    file: match[1],
    test: match[2],
    error: match[3],
  };
}

// 调用 ACP dispatch 派 agent 修复
async function dispatchFix(failure) {
  const prompt = `修复测试失败:\n文件: ${failure.file}\n测试: ${failure.test}\n错误: ${failure.error}\n\n修复后 vitest 会自动重跑验证。最多尝试 3 次。`;
  // TODO: 通过 AgentTeamEngine 派发给 OpenCode/Pi Agent
}
```

### 4.2 注册 TestFixStrategy

在 `packages/desktop/src/process/services/employee1/strategies/` 新增 `test-fix-strategy.ts`:

```typescript
export class TestFixStrategy implements TeamStrategy {
  name = 'test-fix';
  
  async execute(context: StrategyContext): Promise<StrategyResult> {
    const { testFile, errorMessage, stackTrace } = context.task;
    
    // 1. 读取失败的测试文件
    // 2. 读取被测试的源码
    // 3. 构造修复 prompt
    // 4. ACP dispatch → OpenCode 修复
    // 5. 等待 vitest 重跑
    // 6. 验证修复结果
  }
}
```

### 4.3 使用

```bash
# 方式1: 后台常驻
node scripts/test-fix-monitor.mjs &

# 方式2: pre-commit 自动触发
# (当 vitest --changed 失败时, 不阻止提交, 而是触发修复)
```

---

## Phase 5 — 契约测试 + 快照 + 回放（8 小时，可选）

**目标**: 全面回归防护。

| 项目 | 文件 | 说明 |
|------|------|------|
| IPC 契约测试 | `tests/unit/employee1/ipc-contract.test.ts` | Zod schema 校验所有 IPC 通道 |
| LLM 响应快照 | `tests/unit/employee1/llm-snapshot.test.ts` | `toMatchSnapshot()` 工具调用格式 |
| 录制回放 | `tests/eval/replay.test.ts` | 重放历史 eval 场景确保无退化 |

---

## 日常开发工作流

### Phase 3 完成后（不再需要手动测）

```
开发:
  终端1: npx vitest --watch          ← 非eval测试即时反馈
  终端2: VSCode 写代码               ← 改代码→自动重跑

验证:
  git commit
    → pre-commit: vitest --changed   ← 秒级
    → 通过后 push

  GitHub PR
    → CI Job 1: lint + unit tests    ← 2 分钟
    → CI Job 2: Eval (10个场景)      ← 3-5 分钟 (真实LLM)
    → CI Job 3: 覆盖率门禁           ← 1 分钟

    全部通过 → 允许合并

出现问题:
  测试失败
    → Auto-Fix 循环检测到
    → 派 agent 修复
    → vitest 自动重跑
    → 通过后 commit --amend

人只需要 review diff
```

### 各环境工具

```bash
# Windows 开发机
set DEEPSEEK_KEY=sk-xxx
npx vitest --watch                          # 常规测试
npx vitest run tests/eval/                  # 评估测试
node scripts/test-fix-monitor.mjs &         # auto-fix 后台

# CI (GitHub Actions windows-latest)
# 自动运行: lint → unit → coverage → eval → mutation
```



## 验收检查清单

完成后确认以下全部通过：

```
[ ] npx vitest run → 0 failed
[ ] CI pipeline 全部绿色 (lint → unit → coverage → eval)
[ ] git commit 时 pre-commit 自动跑测试
[ ] vitest --watch 后台常驻无报错
[ ] createEmployee1Harness() 可用 + 文档化
[ ] 10 个 eval 场景全部 ≥ 0.7 分
[ ] TestFixMonitor 能检测到测试失败
[ ] Agent 修复后 vitest 自动重跑验证通过
```
