# 1号员工 (Employee #1) — Project Context

## 概述

**1号员工** 是一个内嵌 AI 编码助手的桌面应用。它使用 Pi SDK 作为智能引擎，
独立运行，不依赖任何外部后端服务（已完全替换 aioncore）。

基于 Electron 桌面 GUI 框架，但已深度定制——不再是 specai，而是 **1号员工**。

## Source Code Location

```
C:\Users\wd_al\workspace.neil\opc-employee-1-v3\
├── src/
│   ├── specai/          ← Electron 桌面应用根目录 (分支 fix/employee1-team-bugs)
│   │   └── packages/desktop/src/
│   │       ├── common/           # Types, adapter, config (both process & renderer)
│   │       ├── process/          # Electron main process
│   │       │   ├── services/     # Service modules (database, etc.)
│   │       │   │   └── employee1/ # Employee1 核心: agent-service, server, provider-pool, guardrails, tracing
│   │       │   │       └── routes/  # teams.ts, providers.ts, sessions.ts 等
│   │       │   │       └── orchestration/ # 5 策略引擎, MessageBus, SubAgentSession, TaskSystem
│   │       │   ├── bridge/       # IPC bridge handlers
│   │       │   └── backend/      # Backend binary management
│   │       ├── renderer/         # React UI (MultiAgentOrchestrator, ChatHistory 等)
│   │       └── index.ts          # Main entry point
│   └── pi/              ← Forked from earendil-works/pi v0.78.0 (Coding Agent SDK)
│       └── packages/
│           ├── coding-agent/src/ # AgentSession, SDK, tools
│           ├── ai/src/           # LLM providers
│           ├── agent/src/        # AgentLoop core
│           └── tui/src/          # Terminal UI (unused)
├── refer/              ← Original forks (read-only reference)
├── bug/                ← Code Review & Bug 分析报告
├── docs/               ← Architecture & technical documents (25+ 文件)
├── PRD.md              ← Product Requirements Document v3.4.0
├── HANDOFF.md          ← 交接文档
├── CLAUDE.md           ← 本文件（项目上下文）
└── hermes_test_solution/ ← 自动化测试方案 v2.0
```

## Integration Approach

Pi SDK is embedded **in-process** into 1号员工's Electron main process.
No subprocess. No RPC. Direct SDK import via `createAgentSession()`.

New `employee1` AgentKind sits alongside other agent types in the
DetectedAgent system. Replaces `aionrs` as the default fallback agent.

## Architecture

```
Renderer (React+UnoCSS) ← IPC Bridge → Main Process
                                           │
                                    Employee1AgentService
                                           │
                                    @earendil-works/pi-coding-agent
                                           │
                                    AgentSession (in-process)
                                           │
                                    LLM Providers (Pi AI)
```

## Key Files to Create/Modify

### Core Employee1 文件
- `packages/desktop/src/process/services/employee1/agent-service.ts` — Pi SDK 包装器 + 事件翻译
- `packages/desktop/src/process/services/employee1/provider-pool.ts` — LLM provider 池
- `packages/desktop/src/process/services/employee1/server.ts` — HTTP+WS 服务 (75+ routes)
- `packages/desktop/src/process/services/employee1/guardrails.ts` — 输入/输出护栏
- `packages/desktop/src/process/services/employee1/tracing.ts` — 调用链追踪
- `packages/desktop/src/process/services/employee1/routes/` — 路由模块 (teams, providers, sessions 等)
- `packages/desktop/src/process/services/employee1/orchestration/` — 5 种策略引擎 + MessageBus + TaskSystem
- `packages/desktop/src/process/bridge/employee1Bridge.ts` — IPC handlers
- `packages/desktop/src/test-util/create-employee1-harness.ts` — Test Harness (Mock LLM 标准化)
- `packages/desktop/src/renderer/pages/conversation/MultiAgentOrchestrator.tsx` — 编排面板 (450+ 行)

## Build & Run

```bash
cd C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\specai
bun install              # Install deps (including Pi SDK)
npm run build            # electron-vite build
npm run dev              # electron-vite dev
```

## Test

```bash
# 全量测试 (当前基线: 1154 passed, 0 failed)
npx vitest run

# 覆盖率 (门禁: statements:14, branches:11, functions:12, lines:15)
npx vitest run --coverage

# Eval 测试层 (10 核心场景, 需 DEEPSEEK_KEY)
npm run test:eval

# 团队 API 合约测试
npx vitest run tests/unit/employee1/server.test.ts
```

Pi SDK is published as: `@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`

## IMPORTANT RULES

1. Do NOT modify `refer/` — it's a read-only reference copy
2. All work goes in `src/specai/` and `src/pi/`
3. Never remove or disable existing specai functionality — just add employee1 alongside
4. Keep aionrs optional (don't delete its code, just allow bypassing it)
5. TypeScript strict mode, no `any` types
