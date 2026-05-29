# OPC Employee #1 — Product Requirements Document

**Version**: 1.0.0 (Implementation Complete)  
**Last Updated**: 2026-05-29  
**Status**: All 4 Phases Implemented

---

## 1. Product Vision

> **Employee #1 is the first and most important hire of a One-Person Company (OPC).**
> It is not a tool you use — it is a colleague who works alongside you.
> It understands your business, manages your systems, writes your code,
> communicates with your customers, and grows with you over time.

Employee #1 is a **self-contained, autonomous AI agent system** that combines:

- **A disposable, full-featured coding agent** (Pi Agent Harness) as its core brain
- **A desktop GUI platform** (AionUi) as its body and senses
- **Multi-agent orchestration** (5 strategies) as its ability to organize work
- **Self-evolution** — the ability to learn, adapt, and improve itself

It is the foundation upon which Employee #2, #3, and #100 will be built.

---

## 2. Core Capabilities

### 2.1 Autonomous Agent Loop

| Capability | Source | Description |
|-----------|--------|-------------|
| LLM-powered reasoning | Pi AI | Multi-provider (Anthropic, OpenAI, Google, Bedrock, Mistral) |
| Tool calling | Pi SDK | read/write/edit/bash/grep/find/ls — full coding agent |
| Session management | Pi SDK | fork/resume/compact/messages — conversation persistence |
| Streaming responses | Pi EventStream | Real-time token-by-token output |
| Performance statistics | Employee #1 | Token/latency/error tracking per prompt |

### 2.2 Desktop Platform

| Capability | Source | Description |
|-----------|--------|-------------|
| Cross-platform GUI | AionUi Electron | macOS, Windows, Linux — native feel |
| Rich chat interface | AionUi React | Markdown, code highlighting, file preview |
| IPC bridge | AionUi adapter | Bidirectional main↔renderer communication |
| System tray | AionUi tray | Always-on presence, quick access |
| Desktop pet | AionUi pet | Visual companion (future) |
| Multi-window | AionUi | Side-by-side conversations, floating panels |
| HTTP REST API | Employee #1 server | 100+ routes for all operations |
| WebSocket events | Employee #1 server | Real-time agent event streaming |

### 2.3 Multi-Agent Orchestration

Employee #1 使用 **策略化 Agent Team Engine**，基于 learn-claude-code 的文件收件箱 + 自组织模式，使用 Pi SDK 的 AgentSession 作为子 Agent 载体。

**核心组件**：
- **TeamStrategy** 抽象接口 — 每种编排模式是一个独立策略（5种已实现）
- **MessageBus** — UUID JSON 文件收件箱，子 Agent 间通过文件通信
- **Protocol** — 结构化协议（shutdown/approval/info-request）
- **SubAgentSession** — Pi SDK AgentSession 包装器（支持 idle polling）
- **AgentTeamEngine** — 对外入口，自动分析任务并选择策略
- **TaskSystem** — 文件持久化 DAG 任务图（learn-claude-code s07 模式）

| Capability | Description |
|-----------|-------------|
| Dynamic Crew creation | Engine 分析任务 → 选择策略 → 创建 SubAgent 团队 |
| Strategy system | 5 种内置策略，可注册自定义策略 |
| MessageBus | UUID JSON 文件收件箱，持久、可观察、crash 不丢 |
| Protocol | 请求-响应模式：shutdown、approval、info-request |
| SubAgent lifecycle | create → execute → report → dispose，支持 idling polling |
| Human-in-the-loop | Approval protocol，敏感操作需用户确认 |
| Task DAG | 文件持久化的依赖图，完成自动 unblock |

**5 种内置策略**：

| Strategy | 行数 | 说明 |
|----------|------|------|
| `SequentialStrategy` | 86 | Kahn 拓扑排序串行执行（重构/迁移类任务） |
| `ParallelStrategy` | 36 | Promise.allSettled 并发执行（搜索/审计类任务） |
| `ReviewStrategy` | 64 | Implementer→Reviewer 循环，最多 3 轮重试（审查类任务） |
| `SelfImprovementStrategy` | 168 | Reflect→Select→Update 自我进化（SkillOpt 算法模式） |
| `AutonomousStrategy` | 46 | 自组织空闲轮询，自动认领任务（learn-claude-code s11） |

### 2.4 Remote Access & Channels

| Capability | Source | Description |
|-----------|--------|-------------|
| WebUI | AionUi web-host | Browser-based management from any device |
| Telegram bot | Employee #1 channels | Chat with Employee #1 from phone (code ready) |
| Lark/Feishu | AionUi channels | Enterprise messaging integration |
| DingTalk | AionUi channels | Chinese enterprise integration |
| WebSocket API | Employee #1 server | JWT-authenticated real-time agent events |
| Cron scheduling | Employee #1 cron | 24/7 automated tasks via AgentTeamEngine |
| Control Panel | Employee #1 server | GET / — rich dashboard UI |

### 2.5 Self-Evolution

| Capability | Description | Status |
|-----------|-------------|--------|
| Skill system | Two-layer injection: names in system prompt, body via tool_result | ✅ |
| Memory consolidation | Auto-compact at 30 messages via Pi SDK session.compact() | ✅ |
| Skill optimization | SelfImprovementStrategy: Reflect→Select→Update (SkillOpt) | ✅ |
| Task experience DB | TaskSystem: file-persisted DAG task graph | ✅ |
| Performance analysis | GET /api/employee1/stats — token, latency, error tracking | ✅ |
| Tool discovery | MCP server scan routes (CRUD + import) | ✅ |

---

## 3. Integration Architecture

```
┌────────────────────────────────────────────────────────────┐
│                   Employee #1 — System                      │
│                                                              │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  1. Platform Layer (AionUi Shell)                   │   │
│  │  ├─ Electron Main Process                           │   │
│  │  ├─ React Renderer + UnoCSS UI                      │   │
│  │  ├─ IPC Bridge (employee1Bridge.ts)                 │   │
│  │  ├─ SQLite Database (session/memory/config)         │   │
│  │  ├─ WebUI + Channels (remote access)                │   │
│  │  ├─ Cron Scheduler                                  │   │
│  │  └─ Employee #1 server (fallback HTTP shim)         │   │
│  └──────────────────┬──────────────────────────────────┘   │
│                     │ IPC + WebSocket                       │
│  ┌──────────────────▼──────────────────────────────────┐   │
│  │  2. Agent Core (Pi SDK Embedded)                    │   │
│  │  ├─ AgentSession (state + messages)                 │   │
│  │  ├─ AgentLoop (reason → tool → result iteration)    │   │
│  │  ├─ Tool System (read/write/edit/bash/grep/find/ls) │   │
│  │  ├─ LLM Provider Pool (13 provider mappings)        │   │
│  │  ├─ Extension Events (29 event types)               │   │
│  │  ├─ Context Compact (auto at 30 messages)            │   │
│  │  └─ Skill Registry (two-layer injection)            │   │
│  └──────────────────┬──────────────────────────────────┘   │
│                     │ EventStream + AgentMessages            │
│  ┌──────────────────▼──────────────────────────────────┐   │
│  │  3. Orchestration Layer (5 Strategies)              │   │
│  │  ├─ SequentialStrategy (Kahn topological sort)      │   │
│  │  ├─ ParallelStrategy (Promise.allSettled)           │   │
│  │  ├─ ReviewStrategy (Implementer→Reviewer loop)      │   │
│  │  ├─ SelfImprovementStrategy (SkillOpt pattern)      │   │
│  │  ├─ AutonomousStrategy (idle polling)               │   │
│  │  ├─ MessageBus (file-based inter-agent comms)       │   │
│  │  └─ TaskSystem (file-persisted DAG task graph)      │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  4. Evolution Layer (Self-Improvement)              │   │
│  │  ├─ Skill Registry (load/unload at runtime)         │   │
│  │  ├─ Memory Consolidation (auto compact)             │   │
│  │  ├─ SelfImprovementStrategy (SkillOpt)              │   │
│  │  ├─ TaskSystem (experience DB)                      │   │
│  │  ├─ Performance Monitor (stats API)                 │   │
│  │  └─ MCP Client (external tool discovery)            │   │
│  └─────────────────────────────────────────────────────┘   │
└────────────────────────────────────────────────────────────┘
```

### 3.1 Communication Channels

| Between | Protocol | Implementation |
|---------|----------|---------------|
| Renderer ↔ Main | IPC (Electron) | AionUi adapter/registry + contextBridge |
| Main ↔ Agent Core | Direct function call | Pi SDK's `createAgentSession()` in-process |
| Agent Core ↔ Orchestration | EventStream | Pi AgentEvent stream → Crew dispatch |
| Agent Core ↔ Sub-agents | Shared session pool | Single SubAgentSession (avoids 35-55s/agent init) |
| Desktop ↔ WebUI | WebSocket | Employee #1 /ws with JWT auth |
| Desktop ↔ Remote | Telegram/etc. | AionUi channel plugins |
| External ↔ Desktop | RPC JSONL | Pi RPC mode over stdio or TCP |

### 3.2 Data Flow (Example: "Refactor this module")

```
User types message → Renderer
  → IPC Bridge → Main Process
    → Agent Core (Pi): analyze task
      → Orchestration: select strategy → create sub-agents
        → SequentialStrategy:
          → Sub-agent 1 (analyzer): find + grep dependencies
          → Sub-agent 2 (implementer): read + write + edit
          → Sub-agent 3 (tester): bash unit tests
      → Results collected → Orchestration aggregates
    → Agent Core: final response
  → IPC Bridge → Renderer displays result
```

---

## 4. Feature Breakdown — Implementation Status

### Phase 0 — Foundation (MVP) — 100% ✅

| Feature | Priority | Dependencies | Status |
|---------|----------|-------------|--------|
| Pi SDK embedded in Electron main process | P0 | Pi published on npm | ✅ `agent-service.ts` |
| Basic chat UI (send → agent respond → display) | P0 | Electron shell | ✅ `server.ts` + WebSocket |
| File system tools (read/write/edit/bash) | P0 | Pi SDK | ✅ Built-in |
| Single-provider LLM (Anthropic or OpenAI) | P0 | Pi SDK | ✅ `provider-pool.ts` |
| Session persistence (SQLite/JSONL) | P0 | AionUi database module | ✅ `SessionManager` |
| IPC bridge for agent↔UI communication | P0 | AionUi adapter | ✅ `employee1Bridge.ts` |

### Phase 1 — Platform Integration — ~95% ✅

| Feature | Priority | Dependencies | Status |
|---------|----------|-------------|--------|
| Multi-provider LLM pool with key rotation | P1 | Pi SDK | ✅ `provider-pool.ts` (13 mappings) |
| Markdown rendering + code highlighting | P1 | AionUi renderer | ✅ AionUi React |
| WebUI remote access | P1 | AionUi web-host | ✅ `startWebHost()` |
| Telegram/Lark/DingTalk channels | P1 | AionUi channels | ⚠️ Code ready, no integration test |
| System tray + background operation | P1 | AionUi tray | ✅ |
| Configuration management (settings UI) | P1 | AionUi config service | ✅ `ProcessConfig` |
| REST API for all operations | — | — | ✅ 100+ HTTP routes + WebSocket |

### Phase 2 — Multi-Agent Orchestration — ~95% ✅

| Feature | Priority | Dependencies | Status |
|---------|----------|-------------|--------|
| Crew engine (role/task definition) | P2 | Orchestration layer | ✅ `AgentTeamEngine` |
| Strategy system (5 strategies) | P2 | Orchestration layer | ✅ See Section 2.3 |
| Flow engine (sequential/parallel/review) | P2 | Orchestration layer | ✅ |
| Sub-agent pool (shared LLM) | P2 | Agent Core | ✅ `SubAgentSession` |
| Context routing between sub-agents | P2 | Orchestration layer | ✅ `MessageBus` |
| Human approval gates | P2 | Orchestration layer | ✅ `Protocol` state machine |
| Cron scheduling integration | P2 | AionUi cron | ✅ `CronScheduler` |
| Task DAG persistence | P2 | — | ✅ `TaskSystem` (file-persisted) |
| Autonomous idle cycle | P2 | — | ✅ `SubAgentSession.runAutonomous()` |
| HierarchicalStrategy | P2 | — | ⏳ Not implemented |
| DebateStrategy | P2 | — | ⏳ Not implemented |

### Phase 3 — Self-Evolution — 100% ✅

| Feature | Priority | Source | Status |
|---------|----------|--------|--------|
| Skill system (two-layer injection) | P3 | learned from learn-claude-code s05 | ✅ `SkillRegistryEntry` + 4 methods |
| Memory consolidation (auto compact) | P3 | learned from learn-claude-code s06 | ✅ 30-msg auto-trigger |
| Skill document optimization | P3 | adapted from Microsoft SkillOpt | ✅ `SelfImprovementStrategy` |
| Task experience database | P3 | learned from learn-claude-code s07 | ✅ `TaskSystem` DAG persistence |
| Performance monitoring dashboard | P3 | PRD spec | ✅ `GET /api/employee1/stats` |
| Autonomous agent self-organization | P3 | learned from learn-claude-code s11 | ✅ `AutonomousStrategy` |
| MCP client for external tool discovery | P3 | PRD spec | ✅ server.ts `/api/mcp/*` |
| Self-configuration via chat | P3 | — | ⏳ Future |

---

## 5. Technology Stack

| Layer | Technology | Justification |
|-------|-----------|---------------|
| **Desktop Shell** | Electron 33+ | Cross-platform, mature ecosystem |
| **UI Framework** | React 18 + UnoCSS | AionUi existing stack, atomic CSS |
| **Build Tool** | electron-vite + Bun | Fast builds, monorepo support |
| **Agent Core** | @earendil-works/pi-coding-agent (SDK) | Full coding agent, multi-provider, extensible |
| **LLM Providers** | Pi AI (13 providers) | Unified interface, auto key rotation |
| **Database** | SQLite (better-sqlite3) + JSONL | Zero-config, embedded, reliable |
| **Orchestration** | Custom TS (5 strategies) | Lightweight, no Python dependency |
| **Remote Access** | Node.js HTTP/WS server + AionUi web-host | No extra infra |
| **Channels** | AionUi channel plugins | 16 platforms out of the box |
| **i18n** | AionUi i18n system | 10+ languages |

---

## 6. Success Metrics

| Metric | Target | Current |
|--------|--------|---------|
| Time to first interaction | < 30 seconds from install | ✅ Sub-second startup |
| Task completion rate | > 85% (coding tasks) | ⏳ Requires production data |
| Session continuity | No data loss on crash | ✅ SQLite WAL + JSONL |
| Agent response latency | < 3s first token | ⏳ Measured via stats API |
| Multi-provider failover | < 5s automatic switch | ✅ ProviderPool runtime switch |
| Tool execution accuracy | > 95% correct file operations | ⏳ Requires production data |
| Remote access latency | < 1s network delay | ✅ Localhost WebSocket |
| Unit test pass rate | 100% | ✅ **163/163** |
| Code coverage | > 80% | ⏳ Needs coverage tooling |

---

## 7. Open Questions (Resolved)

| Question | Decision | Outcome |
|----------|----------|---------|
| Should orchestration layer be a separate process? | No — in-process | ✅ Shared SubAgentSession (avoids 35-55s/agent init) |
| Should we keep AionUi's aionrs backend? | No — it can be disabled | ✅ Employee #1 starts as fallback |
| Should we support ACP agents as orchestration targets? | Yes | ✅ Custom agent routes support ACP type |
| Should Employee #2+ be separate processes? | Yes | ⏳ Phase 3+ |
| LLM cost tracking? | Built-in | ✅ Performance Monitor estimates tokens |

---

## 8. Related Documents

| Document | Path | Description |
|----------|------|-------------|
| System Architecture | `docs/01-architecture.md` | Overall system design |
| Agent Core Design | `docs/02-agent-core.md` | Pi SDK integration |
| Platform Layer Design | `docs/03-platform-layer.md` | AionUi desktop shell |
| Orchestration Design | `docs/04-orchestration.md` | Agent team coordination |
| Self-Evolution Design | `docs/05-self-evolution.md` | Learning & adaptation |
| Remote Access Design | `docs/06-remote-access.md` | WebUI, channels, cron |
| Integration Plan | `docs/07-integration-plan.md` | Bring-up sequence |
| Development Roadmap | `docs/08-roadmap.md` | Phase plan |
| **Self-Improvement Strategy** | **`docs/12-self-improvement-strategy.md`** | **SkillOpt-based evolution (NEW)** |
| **Testing Strategy** | **`docs/11-testing-strategy.md`** | **161 tests, CI workflow (Phase 2)** |
| **E2E Orchestration Demo** | **`docs/e2e-orchestration-demo.md`** | **3-agent crew in action (NEW)** |
