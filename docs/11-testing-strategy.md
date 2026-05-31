# 11 — 自动化测试方案

**版本**: 0.5.0
**日期**: 2026-05-29
**状态**: Phase 1 ✅ → Phase 1.5 ✅ → Phase 2（server + FS + WS contract）✅
**目标**: 无需人工操作，CI 可执行的完整自动化测试

---

## 1. 测试架构总览

```
┌─────────────────────────────────────────────────────────────────────────┐
│                        CI Pipeline (GitHub Actions)                     │
│                                                                         │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌───────────────────┐      │
│  │ Layer 0  │  │ Layer 1  │  │ Layer 2  │  │ Layer 3           │      │
│  │ Lint     │→│ Unit     │→│ Contract │→│ E2E (Playwright)  │      │
│  │ Type     │  │ Test     │  │ Test     │  │ + Electron        │      │
│  │ Check    │  │          │  │          │  │                   │      │
│  └──────────┘  └──────────┘  └──────────┘  └───────────────────┘      │
│       │              │              │               │                 │
│       ▼              ▼              ▼               ▼                 │
│  oxlint + tsc   vitest (node)  vitest (node)    playwright           │
│  --noEmit       mock Pi SDK   supertest/http    electron              │
│                                                                        │
│  ✅ 已就绪       ✅ 162 测试    ✅ server.test.ts ✅  │  ✅ Phase 3              │
│                 9 文件全部通过   14 contract 测试     │  (高成本)               │
└─────────────────────────────────────────────────────────────────────────┘
```

### 各层职责

| 层 | 覆盖范围 | 运行时间 | 状态 |
|----|---------|---------|------|
| L0: Lint + TypeCheck | 全部 TS/TSX 文件 | ~30s | ✅ AionUi 已有 `bun run lint` `bunx tsc --noEmit` |
| L1: Unit Test | 全部 Employee1 模块（mock Pi SDK） | ~1s | ✅ 162 测试，12 文件 |
| L2: Contract Test | server.ts REST API 响应格式一致性 | ~0.5s | ✅ **server.test.ts ✅ （Windows 通过 mock 运行）** |
| L3: E2E | Electron 窗口 + 核心对话流程 | ~2min | ⏳ 待实现（高成本，建议 Phase 3） |

---

## 2. 测试覆盖矩阵

### 全部模块覆盖

| 模块 | 源文件 | LOC | 测试文件 | 用例数 | 测试方法 | 状态 |
|------|--------|-----|---------|--------|---------|------|
| **AgentService** | `agent-service.ts` | ~450 | `agent-service.test.ts` | 12 | vi.mock Pi SDK | ✅ Phase 1 |
| **ProviderPool** | `provider-pool.ts` | ~200 | `provider-pool.test.ts` | 25 | import 生产模块 | ✅ Phase 1.5 |
| **MessageBus** | `message-bus.ts` | ~150 | `message-bus.test.ts` | 12 | import 生产模块 | ✅ Phase 1.5 |
| **TeamStrategy** | `team-strategy.ts` | ~240 | `team-strategy.test.ts` | 26 | import 生产模块 | ✅ Phase 1.5 |
| **ChannelManager** | `channel-plugin.ts` | ~100 | `channel-plugin.test.ts` | 10 | 纯逻辑 | ✅ Phase 1.5 |
| **CronScheduler** | `cron-scheduler.ts` | ~130 | `cron-scheduler.test.ts` | 14 | vi.useFakeTimers | ✅ Phase 1.5 |
| **SubAgentSession** | `sub-agent-session.ts` | ~100 | `sub-agent-session.test.ts` | 10 | vi.mock Pi SDK | ✅ Phase 1.5 |
| **AgentTeamEngine** | `agent-team-engine.ts` | ~100 | `agent-team-engine.test.ts` | 5 | 构造/注册/dispose | ✅ Phase 1.5 |
| **Server** | `server.ts（含12个route模块）` | ~3000 | `server.test.ts` | 30 | real HTTP + mock | ✅ Phase 2 |
| **合计** | 9/10 (90%) | | | **147** | <1s | |

### 未覆盖

| 模块 | 原因 | 计划 |
|------|------|------|
| `telegram.ts` | 需要 Test Telegram Bot + API key | ⏳ Phase 2 |
| `server.ts` (FS/WebSocket/File routes) | 需要更多 mock | 🔨 增量 |
| E2E Electron | 高成本 | ⏳ Phase 3 |

---

## 3. Phase 1.5 质量改进

### 3.1 Inline 副本修复

Phase 1 测试使用了 **内联副本**（把被测试逻辑复制进测试文件）。Phase 1.5 全部修复为 import 生产模块：

| 测试文件 | 修复前 | 修复后 | 关键变化 |
|---------|--------|--------|---------|
| `message-bus.test.ts` | 简化版 JSONL append/delete | 真实 MessageBus + Protocol 状态机 | 消息类型扩展 + 协议请求/批准/拒绝 |
| `team-strategy.test.ts` | 仅拓扑排序函数 | Sequential/Parallel/ReviewStrategy 完整执行流程 | 3 种策略执行 + 审查重试 + 并发 |
| `provider-pool.test.ts` | 仅映射表函数 | 映射 + ProviderPool.initialize + setModel | 存储加载 + 默认模型解析 |

### 3.2 新增模块测试

4 个全新测试文件覆盖之前零覆盖的模块：

- `channel-plugin.test.ts` — ChannelManager 注册/路由/生命周期
- `cron-scheduler.test.ts` — CRUD/定时器/fakeTimers
- `sub-agent-session.test.ts` — 执行/结果投递/stop/dispose
- `agent-team-engine.test.ts` — 构造/注册/dispose（executeTask 需 Linux CI）

---

## 4. Phase 2：Contract 测试 + server.test.ts

### 4.1 Server Contract 测试

`server.test.ts` 已实现 14 个 Contract 测试，覆盖：

| 端点 | 验证 |
|------|------|
| GET /api/agents | 200 + success + data array |
| GET /api/providers | 200 + success |
| GET /api/conversations | 200 + success + data array |
| POST /api/conversations | 创建成功 + 返回 id |
| GET /api/conversations/active-count | 200 + success |
| GET /api/assistants | 200 + success |
| GET /api/auth/status | 200 + success |
| GET /api/settings/client | 200 + success |
| POST /api/employee1/team/execute | 200 + success |
| POST /api/providers | 添加成功 + 200 |
| 404 路由 | 404 + success: false + error |
| 响应格式一致性 | 全部端点包含 success 字段 |

**实现思路**：
- mock `@earendil-works/pi-coding-agent`（ESM 问题规避）
- mock `Employee1AgentService`（server.ts 的构造函数参数）
- mock `getDataPath`（文件路径隔离）
- 启动真实 `http.Server` 在 127.0.0.1 监听
- 使用 Node `http.request` 发送真实 HTTP 请求进行断言

### 4.2 遗留项

| 内容 | 前置条件 | 工作量 | 优先级 |
|------|---------|--------|-------|
| Contract 测试：server.ts 响应格式匹配 ipcBridge.ts 类型部分完成 | — | 0.5d | 🟢 |
| FS 端点测试（/api/fs/read/write/dir） | 需要临时文件管理 | 0.5d | 🟡 |
| WebSocket 端点测试 | 需要 ws 客户端连接 | 0.5d | 🟡 |
| `telegram.test.ts` 真实集成测试 | Test Telegram Bot + API key | 1d | 🟢 |

---

## 5. 技术决策

### 5.1 ACP 作用域

`acpx` 的 sessions 是 **cwd 作用域**的——从哪个目录创建 session，就只能从哪个目录使用。需要在项目目录下创建和运行 acpx 命令：

```bash
cd "C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi"
acpx opencode sessions new --name oc-e1-t1
acpx opencode -s oc-e1-t1 -f prompt.txt
```

OpenClaw 的 `sessions_spawn` ACP runtime 使用默认 workspace cwd，无法重定向到项目目录。当前临时解决：通过 `acpx` CLI 从项目目录手动运行。长期可考虑在 OpenClaw ACP 配置中支持 `cwd` 参数。

### 5.2 Mock constructor 模式

vitest 中 mock constructor 类不能用 `vi.fn(() => ({...}))`（箭头函数不是 constructor），必须用 `vi.fn(function() { return {...}; })`。

---

## 6. CI 配置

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
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: src/AionUi
    steps:
      - uses: actions/checkout@v4
        with:
          submodules: recursive
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile --ignore-scripts
      - run: bun vitest run tests/unit/employee1/   # ← 131 tests, <1s
```

---

## 7. 运行方式

```bash
# 全部 Employee1 测试
.\node_modules\.bin\vitest.exe run tests/unit/employee1/

# 指定文件
.\node_modules\.bin\vitest.exe run tests/unit/employee1/server.test.ts

# 覆盖率报告
.\node_modules\.bin\vitest.exe run tests/unit/employee1/ --coverage
```

**Windows 注意**: 不要用 `bun vitest`，用 `.\node_modules\.bin\vitest.exe` 直接运行。Linux/Mac 可以直接用 `bun vitest`。

---

## 8. 完整指标

| 指标 | Phase 1 | Phase 1.5 | Phase 2 | 最终目标 |
|------|---------|-----------|---------|---------|
| **测试文件** | 4 | 8 | 9 | ~12 |
| **测试用例** | 38 | 117 | 131 | ~150 |
| **覆盖模块** | 4/10 (40%) | 9/10 (90%) | 9/10 (90%) | 10/10 |
| **CI 运行时间** | <1s | <1s | ~1.5s | <5 min |
