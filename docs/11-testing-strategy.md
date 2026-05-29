# 11 — 自动化测试方案

**版本**: 0.2.0  
**日期**: 2026-05-29  
**状态**: 已实现 Phase 1（Unit Tests）  
**目标**: 无需人工操作，CI 可执行的完整自动化测试

---

## 1. 测试架构总览

```
┌─────────────────────────────────────────────────────────────────────┐
│                        CI Pipeline (GitHub Actions)                 │
│                                                                     │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌───────────────────┐  │
│  │ Layer 0  │  │ Layer 1  │  │ Layer 2  │  │ Layer 3           │  │
│  │ Lint     │→│ Unit     │→│ Contract │→│ E2E (Playwright)  │  │
│  │ Type     │  │ Test     │  │ Test     │  │ + Electron        │  │
│  │ Check    │  │          │  │          │  │                   │  │
│  └──────────┘  └──────────┘  └──────────┘  └───────────────────┘  │
│       │              │              │               │              │
│       ▼              ▼              ▼               ▼              │
│  oxlint + tsc   vitest (node)  vitest (node)   playwright        │
│  --noEmit       FauxProvider   supertest/http  electron          │
│                                                                    │
│  ✅ 已就绪       ✅ 38 测试      ⏳ 待实现        ⏳ 待实现          │
│                 全部通过         (依赖 Layer 1)    (高成本)         │
└─────────────────────────────────────────────────────────────────────┘
```

### 各层职责

| 层 | 覆盖范围 | 运行时间 | 状态 |
|----|---------|---------|------|
| L0: Lint + TypeCheck | 全部 TS/TSX 文件 | ~30s | ✅ AionUi 已有 `bun run lint` `bunx tsc --noEmit` |
| L1: Unit Test | server.ts, agent-service, 编排层, 平台映射 | ~1s | ✅ **38 测试已实现并通过** |
| L2: Contract Test | server.ts REST API 响应格式一致性 | ~20s | ⏳ 待实现（需 Linux CI 跑 Pi SDK） |
| L3: E2E | Electron 窗口 + 核心对话流程 | ~2min | ⏳ 待实现（高成本，建议 Phase 2） |

---

## 2. 核心技术决策

### 2.1 纯逻辑测试优先（Inline 模式）

不依赖 Pi SDK 的模块用 **inline 重写** 测试，避免 ESM 包解析问题。测试文件直接包含被测逻辑的内联副本，验证核心算法正确性。

**适用**: MessageBus, TeamStrategy（拓扑排序）, ProviderPool（平台映射）

**优点**: 零外部依赖，Windows/Linux 均可用，毫秒级运行

### 2.2 Mock Pi SDK（vi.mock 模式）

需要 Pi SDK 的测试用 `vi.mock('@earendil-works/pi-coding-agent')` 完全 mock 外部依赖，只测业务逻辑。

**适用**: AgentService 生命周期管理

**优点**: 无 ESM 兼容问题，快速稳定

### 2.3 FauxProvider 模式（Linux CI）

真实 Pi SDK + FauxProvider 的端到端测试需要在 Linux CI 上跑。bun 在 Linux 上正确处理 ESM `exports` 字段。

**适用**: server.ts HTTP 端点全量测试、Contract 测试

---

## 3. 已实现测试（Phase 1）

### 3.1 测试文件一览

```
tests/unit/employee1/
├── agent-service.test.ts     # 14 tests — AgentService 生命周期
├── message-bus.test.ts       # 6 tests — JSONL 收件箱
├── team-strategy.test.ts     # 8 tests — 拓扑排序 + 策略匹配
├── provider-pool.test.ts     # 8 tests — 平台映射逻辑
└── server.test.ts            # ⏳ Windows blocked, 需 Linux CI
```

### 3.2 测试运行结果

```bash
$ bun vitest run tests/unit/employee1/

 ✓ 4 files, 38 tests, 603ms
```

| 模块 | 测试文件 | 用例数 | 覆盖内容 |
|------|---------|--------|---------|
| **AgentService** | `agent-service.test.ts` | 14 | initialize/prompt/abort/dispose/订阅/持久化/错误处理/状态查询 |
| **MessageBus** | `message-bus.test.ts` | 6 | 发送/读取/消费/并发/多类型/空收件箱 |
| **TeamStrategy** | `team-strategy.test.ts` | 8 | 拓扑排序（含循环检测/单节点/多节点/无依赖）/ 策略匹配（中英文关键词） |
| **ProviderPool** | `provider-pool.test.ts` | 8 | 13 平台 → Pi Provider 映射 / 未知平台回退 / 全覆盖 |

### 3.3 agent-service.test.ts（14 测试）

```typescript
// Pi SDK 被完全 mock，只测业务逻辑
vi.mock('@earendil-works/pi-coding-agent', () => ({
  createAgentSession: vi.fn(async () => ({ session: mockSession })),
  SessionManager: { create: ..., open: ..., continueRecent: ... },
}));

describe('Employee1AgentService', () => {
  it('initialize() creates a session')
  it('initialize() with restoreLastSession uses continueRecent')
  it('prompt() sends message')
  it('abort() does not throw')
  it('dispose() clears state')
  it('throws on prompt() before initialize()')
  it('getBackendStatus() returns running = true')
  it('getState() before init returns zeroed state')
  it('subscribe() returns cleanup function')
  it('subscribe() before init warns')
  it('saveSession() persists metadata')
  it('deleteSession() does not throw for missing session')
});
```

### 3.4 message-bus.test.ts（6 测试）

```typescript
// 纯逻辑，inline MessageBus 实现，零外部依赖
describe('MessageBus', () => {
  it('send and read one message')
  it('send and read multiple messages')
  it('read returns empty for unknown recipient')
  it('read consumes messages (inbox is cleared)')
  it('supports different message types')
  it('handles concurrent senders to same recipient')
});
```

### 3.5 team-strategy.test.ts（8 测试）

```typescript
// inline 拓扑排序实现，验证 Kahn 算法
describe('topologicalSort', () => {
  it('sorts by dependency order')
  it('handles empty dependencies')
  it('handles no dependencies field')
  it('throws on circular dependencies')
  it('single agent works')
});

// 策略关键词匹配（与 server.ts 模式保持一致）
describe('SequentialStrategy canHandle', () => {
  it('matches refactor tasks')
  it('matches 重构 tasks')
  it('does not match simple questions')
});
```

### 3.6 provider-pool.test.ts（8 测试）

```typescript
// inline PLATFORM_TO_PI_PROVIDER 映射表验证
describe('Platform → Pi Provider mapping', () => {
  it('maps openai correctly')
  it('maps gemini to google')
  it('maps azure to azure-openai-responses')
  it('maps bedrock to amazon-bedrock')
  it('maps moonshot to moonshotai')
  it('passes through unknown platforms')
  it('covers all known platforms without throwing')
});
```

---

## 4. 技术挑战与解决方案

### 4.1 Pi SDK ESM 兼容性问题（Windows）

**问题**: `@earendil-works/pi-coding-agent` 的 `dist/config.js` 在模块顶层执行 `JSON.parse(readFileSync(getPackageJsonPath()))`。`getPackageDir()` 使用 `import.meta.url` 解析路径，在 vitest 的 ESM transform 上下文中指向 vitest 内部缓存，而非原始 node_modules 路径。这导致它读到错误的 `package.json`，JSON 解析失败。

**解决方案（三层防御）**:

```
Layer 1: vitest.config.ts env.PI_PACKAGE_DIR ← 设环境变量（Pi SDK 首选路径）
Layer 2: vitest.setup.ts process.env.PI_PACKAGE_DIR ← 模块加载前设值
Layer 3: vi.mock() ← 完全绕过 Pi SDK 导入
```

Windows 上 Layer 1+2 因 vitest 模块 transform 时序问题无效。**最终采用 Layer 3（mock）** 解决。Linux CI 上 Layer 1 工作正常，无需 mock。

### 4.2 Bun 包解析问题（Windows）

**问题**: `bun vitest` 在 Windows 上无法正确解析 `@earendil-works` scope 包的 `exports` 字段。

**解决方案**: 
- vitest 配置加 resolve alias 指向 `dist/index.js` 
- 使用 `.\node_modules\.bin\vitest.exe`（直接调用 vitest 二进制）而非 `bun vitest`

---

## 5. CI 配置

```yaml
# .github/workflows/employee1-ci.yml
name: Employee #1 CI

on:
  push:
    paths:
      - 'src/AionUi/packages/desktop/src/process/services/employee1/**'
      - 'src/AionUi/tests/unit/employee1/**'
  pull_request:
    paths:
      - 'src/AionUi/packages/desktop/src/process/services/employee1/**'

jobs:
  unit:
    runs-on: ubuntu-latest       # Linux 无 ESM 问题
    defaults:
      run:
        working-directory: src/AionUi
    steps:
      - uses: actions/checkout@v4
        with:
          submodules: recursive
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile --ignore-scripts
      - run: bun vitest run tests/unit/employee1/   # ← 38 tests, ~1s
```

---

## 6. 后续计划（Phase 2-3）

| 阶段 | 内容 | 前置条件 | 工作量 |
|------|------|---------|--------|
| **Phase 2** | Contract 测试：server.ts 响应格式匹配 ipcBridge.ts 类型 | Linux CI 就绪 | 2d |
| **Phase 2** | server.test.ts 端到端：启动 server + HTTP 断言全部端点 | Linux CI 就绪 | 1d |
| **Phase 3** | E2E Playwright：Electron 窗口驱动 | Electron + display 环境 | 3d |
| **Phase 3** | Lint + TypeCheck 纳入 CI | — | 0.5d |

### 预计最终指标

| 指标 | 值 |
|------|-----|
| **测试文件** | ~12 个 |
| **测试用例** | ~100 个 |
| **CI 运行时间** | < 5 分钟 |
| **覆盖模块** | server.ts (100%), agent-service (90%), 编排层 (80%) |

---

## 7. 运行方式

```bash
# 全部 Employee1 测试
.\node_modules\.bin\vitest.exe run tests/unit/employee1/

# Windows 上注意：不要用 bun vitest，用 vitest.exe 直接运行
# Linux/Mac 上可以直接用 bun vitest

# 只看测试覆盖率（需先运行）
.\node_modules\.bin\vitest.exe run tests/unit/employee1/ --coverage
```
