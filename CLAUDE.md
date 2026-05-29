# 1号员工 (Employee #1) — Project Context

## 概述

**1号员工** 是一个内嵌 AI 编码助手的桌面应用。它使用 Pi SDK 作为智能引擎，
独立运行，不依赖任何外部后端服务（已完全替换 aioncore）。

基于 Electron 桌面 GUI 框架，但已深度定制——不再是 AionUi，而是 **1号员工**。

## Source Code Location

```
C:\Users\wd_al\workspace.neil\opc-employee-1-v3\
├── src/
│   ├── AionUi/          ← Electron 桌面应用根目录（原 fork 自 iOfficeAI/AionUi，现为 1号员工）
│   │   └── packages/desktop/src/
│   │       ├── common/           # Types, adapter, config (both process & renderer)
│   │       ├── process/          # Electron main process
│   │       │   ├── services/     # Service modules (database, etc.)
│   │       │   ├── bridge/       # IPC bridge handlers
│   │       │   └── backend/      # Backend binary management
│   │       ├── renderer/         # React UI
│   │       └── index.ts          # Main entry point
│   └── pi/              ← Forked from earendil-works/pi (Coding Agent SDK)
│       └── packages/
│           ├── coding-agent/src/ # AgentSession, SDK, tools
│           ├── ai/src/           # LLM providers
│           ├── agent/src/        # AgentLoop core
│           └── tui/src/          # Terminal UI (unused)
├── refer/              ← Original forks (read-only reference)
├── PRD.md              ← Product Requirements Document
└── docs/               ← Architecture & technical documents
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

### Create (NEW)
- `packages/desktop/src/process/services/employee1/agent-service.ts` — Pi SDK wrapper
- `packages/desktop/src/process/services/employee1/provider-pool.ts` — LLM provider pool
- `packages/desktop/src/process/bridge/employee1Bridge.ts` — IPC handlers

### Modify (EXISTING)
- `packages/desktop/src/common/types/agent/detectedAgent.ts` — Add `'employee1'` kind
- `packages/desktop/src/common/types/agent/agentModes.ts` — Add employee1 modes
- `packages/desktop/src/common/adapter/ipcBridge.ts` — Add e1: IPC channels
- `packages/desktop/src/process/backend/binaryResolver.ts` — Make aioncore optional
- `packages/desktop/src/renderer/utils/model/agentLogo.ts` — Add employee1 logo
- `packages/desktop/src/renderer/utils/model/agentTypes.ts` — Add employee1 type
- `packages/desktop/src/renderer/pages/guid/hooks/useGuidAgentSelection.ts` — Change fallback
- `packages/desktop/src/renderer/components/agent/AgentSetupCard.tsx` — List employee1 always

## Build & Run

```bash
cd C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi
bun install              # Install deps (including Pi SDK)
npm run build            # electron-vite build
npm run dev              # electron-vite dev
```

Pi SDK is published as: `@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`

## IMPORTANT RULES

1. Do NOT modify `refer/` — it's a read-only reference copy
2. All work goes in `src/AionUi/` and `src/pi/`
3. Never remove or disable existing AionUi functionality — just add employee1 alongside
4. Keep aionrs optional (don't delete its code, just allow bypassing it)
5. TypeScript strict mode, no `any` types
