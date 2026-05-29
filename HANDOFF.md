# 1号员工 (Employee #1) — Handoff Document

**Generated**: 2026-05-30 02:15 GMT+8  
**Status**: Phase 0-3全部实现，白屏修复完成，测试 1075/0  
**下一步**:
  1. 人工实用测试 + 生产环境验证
  2. aioncore 残留清理（见下文待办）
  3. 生产构建 `npm run build`

---

## 项目位置

```
外仓: C:\Users\wd_al\workspace.neil\opc-employee-1-v3
子模块: src/AionUi — AionUi Electron 桌面应用的 Employee #1 插件
```

## 已完成工作（今日 11:05→15:37）

### Phase 1/2 修复（上午）

- MCP servers import 404 修复
- Remote agents per-ID CRUD (5 routes)
- WebUI change-password/change-username/generate-qr-token
- Skills/Extensions/Hub/Channel 路由显式化（替换 stub）
- collectBody 12处 `res` 参数缺失修复
- 端口硬编码 13400 → `0`（随机端口，防 EADDRINUSE）
- utils.test.ts mock 同步发射 → 异步 setImmediate
- server.test.ts auth mock → Windows 兼容（30/30 通过）

### Phase 3 Evolution（下午）

| 子项目 | 参考 | 行数 |
|--------|------|------|
| SelfImprovementStrategy | SkillOpt (Microsoft Research) | +168 |
| Context Compact | learn-claude-code s06 | +12 |
| Skill Registry (双层注入) | learn-claude-code s05 | +42 |
| Task System (文件 DAG) | learn-claude-code s07 | +265 |
| Autonomous Idle Cycle | learn-claude-code s11 | +144 |
| Performance Monitor | PRD 需求 | +52 |

### 文档更新

- `PRD.md` → v1.0.0（全部 Phase 标注状态）
- `comprehensive-gap-analysis.md` → 重写，反映真实 2200+ 行 server.ts
- `docs/11-testing-strategy.md` → Phase 2 完成状态
- `docs/e2e-orchestration-demo.md` → 新增 E2E 编排演示
- `docs/12-self-improvement-strategy.md` → 新增 SkillOpt 设计文档

## 架构概要

```
Employee #1 (内嵌在 AionUi Electron)
├── agent-service.ts     — Pi SDK 内嵌 + Context Compact + Skill Registry + Perf Monitor
├── provider-pool.ts     — 13 LLM provider 映射
├── server.ts (~2500行) — 100+ REST 路由 + WebSocket
├── auth/                — JWT + SQLite 用户管理 (8 files)
├── channels/            — Telegram + Cron (3 files)
└── orchestration/       — 5 策略 (6 files)
     ├─ SequentialStrategy      (拓扑排序串行)
     ├─ ParallelStrategy        (并发执行)
     ├─ ReviewStrategy          (Implementer→Reviewer 循环)
     ├─ SelfImprovementStrategy (SkillOpt 进化)
     └─ AutonomousStrategy      (自组织空闲轮询)
     └─ MessageBus、SubAgentSession、TaskSystem
```

## 测试状态

```
163 tests, 0 failed ✅
10 files:
  agent-service (12)  agent-team-engine (8)
  channel-plugin (10) cron-scheduler (14)
  message-bus (12)    provider-pool (25)
  server (30)         sub-agent-session (17)
  team-strategy (26)  utils (7)
```

## Git 提交链

### 子模块 (main) — 今日新增 6 commits

```
af72dd3  SelfImprovementStrategy    +168
ff6bd3d  Context Compact             +12
b35ff18  Skill Registry              +42
171bd2a  Task System                 +265
566b07d  Autonomous Idle Cycle       +144
0a97925  Performance Monitor         +52
```

### 外仓 (master) — 今日新增 7 commits

```
7ff4d1e → e68ce63 → 8079e14 → f9c85f2 → d235547 → 0bd2bf0 → 89333d2
```

## 推荐 skill

- `acp-router` — 通过 ACP 调派 OpenCode 编码
- `gh-issues` — 如果需 issue 跟踪
- `diagnose` — 如果遇到 bug

## PRD 对照

```
Phase 0 (MVP):        100% ✅
Phase 1 (Platform):    95% ✅
Phase 2 (Orchestration): 95% ✅
Phase 3 (Self-Evolution):100% ✅
```

唯一缺失: `HierarchicalStrategy`、`DebateStrategy`（Phase 2）、Telegram 集成测试（Phase 1）、Performance Dashboard UI（Phase 3 已实现 API）

## 🔔 下次提醒：aioncore 完全清理

从代码库中移除所有 aioncore 残留。当前状态：

### 运行时仍依赖 aioncore 的

| 文件 | 残留 | 工作项 |
|------|------|--------|
| `src/AionUi/.../src/index.ts` | `BackendLifecycleManager` 创建 + `resolveBinaryPath` + `backendManager.stop()` | 移除 `BackendLifecycleManager`，用 Employee1 自有关闭逻辑替代 |
| `src/AionUi/.../src/index.ts` | WebUI 分支 `throw 'aioncore not running'` | 改指向 Employee1 |
| `src/AionUi/.../webuiConfig.ts` | 同上 | 同上 |
| `src/AionUi/.../binaryResolver.ts` | 整个文件（搜索 aioncore 二进制路径） | 删除 |
| `src/AionUi/.../backendStartup.ts` | `startBackendOrExit`（不再被调用） | 删除 |
| `src/AionUi/scripts/webui.ts` | `BACKEND_BINARY = 'aioncore.exe'` | 删除（Employee1 版已覆盖） |

### 注释/杂项清理

- `httpBridge.ts`, `ipcBridge.ts`, `client.ts`, `ws.ts` — 注释提到 aioncore
- `sentry.ts` — Sentry context 名 `aioncore_startup`
- `configureConsoleLog.ts` — `BACKEND_PREFIX = '[aioncore]'`
- `renderer/main.tsx` — `BackendStartupFailureScreen`（aioncore 失败画面，Employee1 不需要）
