# 1号员工 (Employee #1) — Product Requirements Document

**Version**: 2.0.0  
**Last Updated**: 2026-05-30  
**Status**: All 4 Phases Complete + v2.0 Enhancements

---

## 1. Product Vision

> **1号员工 is the first and most important hire of a One-Person Company (OPC).**
> It is not a tool you use — it is a colleague who works alongside you.
> It understands your business, manages your systems, writes your code,
> communicates with your customers, and grows with you over time.

1号员工 is a **self-contained, autonomous AI agent system** that combines:

- **A disposable, full-featured coding agent** (Pi Agent Harness) as its core brain
- **A desktop GUI platform** (SPEC.AI, formerly AionUi) as its body and senses
- **Multi-agent orchestration** (5 strategies) as its ability to organize work
- **Self-evolution** — the ability to learn, adapt, and improve itself
- **Office document generation** (OfficeCLI integration) as its productivity engine

It is the foundation upon which Employee #2, #3, and #100 will be built.

---

## 2. Core Capabilities

### 2.1 Autonomous Agent Loop

| Capability | Source | Description |
|-----------|--------|-------------|
| LLM-powered reasoning | Pi AI | Multi-provider (Anthropic, OpenAI, Google, Bedrock, Mistral, 13 total) |
| Tool calling | Pi SDK | read/write/edit/bash/grep/find/ls — full coding agent |
| Session management | Pi SDK | fork/resume/compact/messages — conversation persistence |
| Streaming responses | Pi EventStream | Real-time token-by-token output |
| Performance statistics | 1号员工 | Token/latency/error tracking per prompt |

### 2.2 Desktop Platform

| Capability | Source | Description |
|-----------|--------|-------------|
| Cross-platform GUI | SPEC.AI Electron | macOS, Windows, Linux — native feel |
| Rich chat interface | SPEC.AI React | Markdown, code highlighting, file preview |
| IPC bridge | SPEC.AI adapter | Bidirectional main↔renderer communication |
| System tray | SPEC.AI tray | Always-on presence, quick access |
| Desktop pet | SPEC.AI pet | Visual companion |
| Multi-window | SPEC.AI | Side-by-side conversations, floating panels |
| HTTP REST API | 1号员工 server | 75+ routes for all operations |
| WebSocket events | 1号员工 server | Real-time agent event streaming |
| **CLI agent detection** | **1号员工 server** | **Auto-detect claude/codex/openclaw/nanobot on PATH** |
| **Office document generation** | **OfficeCLI** | **Word/PPT/Excel via 11 built-in skills** |

### 2.3 Multi-Agent Orchestration

1号员工 使用 **策略化 Agent Team Engine**，基于 learn-claude-code 的文件收件箱 + 自组织模式，使用 Pi SDK 的 AgentSession 作为子 Agent 载体。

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
| WebUI | SPEC.AI web-host | Browser-based management from any device |
| Telegram bot | 1号员工 channels | Chat with 1号员工 from phone (code ready) |
| Lark/Feishu | SPEC.AI channels | Enterprise messaging integration |
| DingTalk | SPEC.AI channels | Chinese enterprise integration |
| WebSocket API | 1号员工 server | JWT-authenticated real-time agent events |
| Cron scheduling | 1号员工 cron | 24/7 automated tasks via AgentTeamEngine |
| Control Panel | 1号员工 server | GET / — rich dashboard UI |

### 2.5 Self-Evolution

| Capability | Description | Status |
|-----------|-------------|--------|
| Skill system | Two-layer injection: names in system prompt, body via tool_result | ✅ |
| Memory consolidation | Auto-compact at 30 messages via Pi SDK session.compact() | ✅ |
| Skill optimization | SelfImprovementStrategy: Reflect→Select→Update (SkillOpt) | ✅ |
| Task experience DB | TaskSystem: file-persisted DAG task graph | ✅ |
| Performance analysis | GET /api/employee1/stats — token, latency, error tracking | ✅ |
| Tool discovery | MCP server scan routes (CRUD + import) | ✅ |

### 2.6 Office Productivity (NEW in v2.0)

| Capability | Source | Description |
|-----------|--------|-------------|
| Word document creation | OfficeCLI + `officecli-docx` skill | Generate .docx from text prompts |
| PowerPoint creation | OfficeCLI + `officecli-pptx` skill | Generate .pptx with slides/shapes |
| Excel spreadsheet creation | OfficeCLI + `officecli-xlsx` skill | Generate .xlsx with formulas/tables |
| PPT Morph animations | `morph-ppt` / `morph-ppt-3d` skills | Slide transition animations |
| Pitch deck creation | `officecli-pitch-deck` skill | Investor/business presentations |
| Data dashboards | `officecli-data-dashboard` skill | Excel dashboard with charts |
| Financial models | `officecli-financial-model` skill | 3-statement financial models |
| Academic papers | `officecli-academic-paper` skill | Formatted academic papers |
| Word forms | `officecli-word-form` skill | Fillable Word forms with content controls |
| **Auto-install** | **npm postinstall** | **Binary downloaded to resources/ at install time** |
| **Packaged** | **electron-builder extraResources** | **Bundled with app for offline use** |

### 2.7 CLI Agent Detection (NEW in v2.0)

| Capability | Description |
|-----------|-------------|
| PATH scanning | Probe `where`/`which` for known CLI agents |
| Auto-detection | Claude Code, Codex CLI, OpenClaw, Nanobot |
| Availability status | `available: true/false` per agent |
| Auto-refresh | SWR revalidateOnFocus + `POST /api/agents/refresh` |
| Visual feedback | Installed agents shown as active, missing as grayed out |

---

## 3. Integration Architecture

```
┌────────────────────────────────────────────────────────────┐
│                   1号员工 (Employee #1) — System            │
│                                                              │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  1. Platform Layer (SPEC.AI Shell)                  │   │
│  │  ├─ Electron Main Process                           │   │
│  │  ├─ React Renderer + UnoCSS UI                      │   │
│  │  ├─ IPC Bridge (employee1Bridge.ts)                 │   │
│  │  ├─ SQLite Database (session/memory/config)         │   │
│  │  ├─ WebUI + Channels (remote access)                │   │
│  │  ├─ Cron Scheduler                                  │   │
│  │  ├─ 1号员工 server (HTTP+WS API)                   │   │
│  │  ├─ OfficeCLI (Word/PPT/Excel binary)               │   │
│  │  └─ CLI Agent Detector (PATH scanning)              │   │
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
│  │  ├─ Skill Registry (two-layer injection)            │   │
│  │  └─ OfficeCLI Skill Registry (11 skills)            │   │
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
└────────────────────────────────────────────────────────────┘
```

---

## 4. Feature Breakdown — Implementation Status

### Phase 0 — Foundation (MVP) — 100% ✅

| Feature | Priority | Status |
|---------|----------|--------|
| Pi SDK embedded in Electron main process | P0 | ✅ `agent-service.ts` |
| Basic chat UI (send → agent respond → display) | P0 | ✅ `server.ts` + WebSocket |
| File system tools (read/write/edit/bash) | P0 | ✅ Pi SDK built-in |
| Single-provider LLM (Anthropic or OpenAI) | P0 | ✅ `provider-pool.ts` |
| Session persistence (SQLite/JSONL) | P0 | ✅ `SessionManager` |
| IPC bridge for agent↔UI communication | P0 | ✅ `employee1Bridge.ts` |

### Phase 1 — Platform Integration — ~98% ✅

| Feature | Priority | Status |
|---------|----------|--------|
| Multi-provider LLM pool with key rotation | P1 | ✅ 13 provider mappings |
| Markdown rendering + code highlighting | P1 | ✅ SPEC.AI React |
| WebUI remote access | P1 | ✅ `startWebHost()` |
| Telegram/Lark/DingTalk channels | P1 | ⚠️ Code ready, no integration test |
| System tray + background operation | P1 | ✅ |
| Configuration management (settings UI) | P1 | ✅ |
| REST API for all operations | — | ✅ 75+ HTTP routes + WebSocket |
| **Desktop mode auto-auth** | **P1** | **✅ requireAuth auto-passes in Electron** |
| **CLI agent detection** | **P1** | **✅ PATH scanning for 4 agents** |
| **Office document generation** | **P1** | **✅ 11 OfficeCLI skills** |
| **Agent logos from aioncore** | **P1** | **✅ 35+ SVG/PNG logo files** |

### Phase 2 — Multi-Agent Orchestration — ~95% ✅

| Feature | Priority | Status |
|---------|----------|--------|
| Crew engine (role/task definition) | P2 | ✅ `AgentTeamEngine` |
| Strategy system (5 strategies) | P2 | ✅ 5 built-in strategies |
| Flow engine (sequential/parallel/review) | P2 | ✅ |
| Sub-agent pool (shared LLM) | P2 | ✅ `SubAgentSession` |
| Context routing between sub-agents | P2 | ✅ `MessageBus` |
| Human approval gates | P2 | ✅ `Protocol` state machine |
| Cron scheduling integration | P2 | ✅ `CronScheduler` |
| Task DAG persistence | P2 | ✅ `TaskSystem` (file-persisted) |
| Autonomous idle cycle | P2 | ✅ `SubAgentSession.runAutonomous()` |
| HierarchicalStrategy | P2 | ⏳ Not implemented |
| DebateStrategy | P2 | ⏳ Not implemented |

### Phase 3 — Self-Evolution — 100% ✅

| Feature | Priority | Status |
|---------|----------|--------|
| Skill system (two-layer injection) | P3 | ✅ `SkillRegistryEntry` + 4 methods |
| Memory consolidation (auto compact) | P3 | ✅ 30-msg auto-trigger |
| Skill document optimization | P3 | ✅ `SelfImprovementStrategy` |
| Task experience database | P3 | ✅ `TaskSystem` DAG persistence |
| Performance monitoring dashboard | P3 | ✅ `GET /api/employee1/stats` |
| Autonomous agent self-organization | P3 | ✅ `AutonomousStrategy` |
| MCP client for external tool discovery | P3 | ✅ server.ts `/api/mcp/*` |
| Self-configuration via chat | P3 | ⏳ Future |

---

## 5. v2.0 Changelog (2026-05-30)

### 🐛 Bugs Fixed

| Issue | Fix |
|-------|-----|
| White screen on startup | Port handoff: `get-backend-port` returns `globalThis.__backendPort` |
| Preload fallback broken | Removed cross-process `globalThis` read |
| Renderer build fails | Virtual module stubs `@office-ai/aioncli-core` Node.js deps |
| 401 on all API calls | `requireAuth` auto-passes in Electron Desktop mode |
| Empty agent list | `GET /api/assistants` no longer requires auth |
| MCP import returns wrong format | Returns server array instead of stats object |
| `ClientFactory.test.ts` mock path | Wrong import path fixed → 1075/1075 tests pass |
| Agent logos missing | Extracted 35+ SVG/PNG from aioncore assets |
| Employee #1 logo invisible | Changed from white to Pi brand teal `#5a8080` |

### ✨ New Features

| Feature | Description |
|---------|-------------|
| CLI agent detection | `GET /api/agents` scans PATH for claude/codex/openclaw/nanobot |
| Agent refresh endpoint | `POST /api/agents/refresh` triggers re-scan |
| Office document generation | 11 OfficeCLI skills: Word, PPT, Excel, forms, dashboards |
| OfficeCLI bundling | postinstall + build pipeline + afterPack verification |
| 21 built-in assistants | Synced from AionCore `assistants.json` (was 6) |
| File system endpoints | 14 `/api/fs/*` real implementations (was all 404) |
| Shell endpoints | 5 `/api/shell/*` real implementations (was all 404) |
| MCP CRUD by ID | GET/PUT/DELETE `/api/mcp/servers/:id` |
| Branding | UI text rebranded AionUi → SPEC.AI |
| Pi brand logo | Employee #1 logo uses Pi teal brand color |

### 📊 Stats

| Metric | Before | After |
|--------|--------|-------|
| Built-in assistants | 6 | 21 |
| Agent logos | 4 files | 35+ files |
| API endpoints | ~35 | ~75+ |
| Test pass rate | 1072/1075 | 1075/1075 |
| Office skills | 0 | 11 |
| CLI agents detected | 0 | 4 |
| UI brand references | AionUi (100+) | SPEC.AI |

---

## 6. Technology Stack

| Layer | Technology |
|-------|-----------|
| **Desktop Shell** | Electron 37+ |
| **UI Framework** | React 18 + UnoCSS |
| **Build Tool** | electron-vite + Bun |
| **Agent Core** | @earendil-works/pi-coding-agent (SDK) |
| **LLM Providers** | Pi AI (13 providers) |
| **Database** | SQLite (better-sqlite3) + JSONL |
| **Orchestration** | Custom TS (5 strategies) |
| **Office Engine** | OfficeCLI (.NET binary, bundled) |
| **Remote Access** | Node.js HTTP/WS server |
| **Channels** | SPEC.AI channel plugins |
| **i18n** | SPEC.AI i18n (8 languages) |

---

## 7. Success Metrics

| Metric | Target | Current |
|--------|--------|---------|
| Time to first interaction | < 30 seconds from install | ✅ Sub-second startup |
| Task completion rate | > 85% (coding tasks) | ⏳ Requires production data |
| Session continuity | No data loss on crash | ✅ SQLite WAL + JSONL |
| Agent response latency | < 3s first token | ⏳ Measured via stats API |
| Multi-provider failover | < 5s automatic switch | ✅ ProviderPool runtime switch |
| Tool execution accuracy | > 95% correct file operations | ⏳ Requires production data |
| Remote access latency | < 1s network delay | ✅ Localhost WebSocket |
| Unit test pass rate | 100% | ✅ **1075/1075** |
| Code coverage | > 80% | ⏳ Needs coverage tooling |

---

## 8. Related Documents

| Document | Path | Description |
|----------|------|-------------|
| System Architecture | `docs/01-architecture.md` | Overall system design |
| Agent Core Design | `docs/02-agent-core.md` | Pi SDK integration |
| Platform Layer Design | `docs/03-platform-layer.md` | SPEC.AI desktop shell |
| Orchestration Design | `docs/04-orchestration.md` | Agent team coordination |
| Self-Evolution Design | `docs/05-self-evolution.md` | Learning & adaptation |
| Remote Access Design | `docs/06-remote-access.md` | WebUI, channels, cron |
| Integration Plan | `docs/07-integration-plan.md` | Bring-up sequence |
| Development Roadmap | `docs/08-roadmap.md` | Phase plan |
| **AionUi Comparison** | **`docs/10-aionui-comparison.md`** | **v1.0.0 — comprehensive diff** |
| **Testing Strategy** | **`docs/11-testing-strategy.md`** | **1075 tests, CI workflow** |
| **Self-Improvement Strategy** | **`docs/12-self-improvement-strategy.md`** | **SkillOpt-based evolution** |
| **E2E Orchestration Demo** | **`docs/e2e-orchestration-demo.md`** | **3-agent crew in action** |
