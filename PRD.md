# 1号员工 (Employee #1) — Product Requirements Document

**Version**: 3.5.0  
**Last Updated**: 2026-06-12  
**Status**: Phase 0-5 Complete ✅, Multi-Agent Orchestration System ✅, First-Run Setup Wizard ✅ (Planned) | 全量测试 1154 passed / 0 failed ✅

---

## 1. Product Vision

> **1号员工 is the first and most important hire of a One-Person Company (OPC).**
> It is not a tool you use — it is a colleague who works alongside you.
> It understands your business, manages your systems, writes your code,
> communicates with your customers, and grows with you over time.

1号员工 is a **self-contained, autonomous AI agent system** that combines:

- **A disposable, full-featured coding agent** (Pi Agent Harness) as its core brain
- **A desktop GUI platform** (SPEC.AI, formerly specai) as its body and senses
- **Multi-agent orchestration** (5 strategies) as its ability to organize work
- **Self-evolution** — the ability to learn, adapt, and improve itself
- **Office document generation** (OfficeCLI integration) as its productivity engine
- **Agent collaboration** (Handoff + Agent-as-Tool) — agents can delegate tasks to each other

It is the foundation upon which Employee #2, #3, and #100 will be built.

---

## 2. Core Capabilities

### 2.1 Autonomous Agent Loop

| Capability | Source | Description |
|-----------|--------|-------------|
| LLM-powered reasoning | Pi AI | Multi-provider (Anthropic, OpenAI, Google, Bedrock, Mistral, 13 total) |
| Tool calling | Pi SDK | read/write/edit/bash/grep/find/ls — full coding agent |
| Session management | Pi SDK + 1号员工 | fork/resume/compact/messages — conversation persistence, session list UI (`SessionsManager.tsx`), POST /api/sessions/:id/resume |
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
| Auto-detection | Claude, Codex, OpenClaw, Nanobot, Hermes, OpenCode, DeepSeek |
| Availability status | `available: true/false` per agent |
| Auto-refresh | SWR revalidateOnFocus + `POST /api/agents/refresh` |
| Visual feedback | Installed agents shown as active, missing as grayed out |

### 2.8 Agent Collaboration (NEW in v3.0)

Inspired by OpenAI Agents SDK's handoff and Agent-as-Tool patterns. Enables
21 built-in assistants to delegate tasks to each other dynamically.

#### Handoff (Agent 转交)

```
User: "帮我写一份 Word 报告，里面包含 Excel 图表"
  → word-creator 助手
      → 发现自己不会做图表
      → handoff to excel-creator
          → excel-creator 生成图表数据
      → word-creator 接收结果 → 完成报告
```

| Capability | Description |
|-----------|-------------|
| `handoff_to_agent` tool | AI 可调用此工具将子任务转交给其他助手 |
| Cross-assistant context | 转交时携带对话历史和任务上下文 |
| Result relay | 被转交的助手执行完毕后返回结果给发起者 |
| Auto-discovery | AI 通过 `get_available_assistants` 知道谁有什么能力 |

#### Agent as Tool

Agent 本身可被注册为 Tool，其他 Agent 可直接调用：

| Capability | Description |
|-----------|-------------|
| Agent as Tool registry | 每个 assistant 自动注册为一个 tool |
| Declarative capability | tool 的 description 来自 assistant 的描述 |
| Zero-config | 21 个内置助手自动可用，无需手动配置 |

#### Guardrails (护栏)

| Capability | Description |
|-----------|-------------|
| Input guardrails | prompt 执行前做安全检查（敏感信息/话题边界） |
| Output guardrails | 回复输出前做格式/内容校验 |
| Pre/post hooks | `agent-service.ts` 的 `prompt()` 方法支持 hook 链 |

#### Tracing (追踪)

| Capability | Description |
|-----------|-------------|
| Call chain trace | 记录每次 prompt/tool/handoff 的完整调用链路 |
| Latency breakdown | 每个环节耗时统计 |
| Token usage | 每次 LLM 调用的 token 消耗 |
| Error context | 异常时的完整上下文快照 |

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
│                                                              │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  5. Collaboration Layer (NEW in v3.0)              │   │
│  │  ├─ Handoff System (agent-to-agent delegation)     │   │
│  │  ├─ Agent-as-Tool Registry                         │   │
│  │  ├─ Guardrails (input/output hooks)                │   │
│  │  └─ Tracing (call chain + latency + tokens)        │   │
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
| Strategy system (7 strategies) | P2 | ✅ 7 built-in strategies |
| Flow engine (sequential/parallel/review) | P2 | ✅ |
| Sub-agent pool (shared LLM) | P2 | ✅ `SubAgentSession` |
| Context routing between sub-agents | P2 | ✅ `MessageBus` |
| Human approval gates | P2 | ✅ `Protocol` state machine |
| Cron scheduling integration | P2 | ✅ `CronScheduler` |
| Task DAG persistence | P2 | ✅ `TaskSystem` (file-persisted) |
| Autonomous idle cycle | P2 | ✅ `SubAgentSession.runAutonomous()` |
| HierarchicalStrategy | P2 | ✅ Implemented |
| DebateStrategy | P2 | ✅ Implemented |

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

### Phase 4 — Agent Collaboration (v3.0) — 100% ✅

| Feature | Priority | Complexity | Status |
|---------|----------|-----------|--------|
| Handoff tool (`handoff_to_agent`) | P1 | 中 | ✅ Custom Pi SDK tool |
| Agent-as-Tool registry | P1 | 低 | ✅ 21 assistants auto-register |
| Cross-assistant context relay | P1 | 中 | ✅ Recent conversation context included in handoff |
| Agent capability discovery | P1 | 低 | ✅ `getHandoffTargets()` + system prompt |
| Input guardrails | P2 | 中 | ✅ Sensitive info, prohibited topics, length limits |
| Output guardrails | P2 | 中 | ✅ Response length validation |
| Tracing (call chain) | P2 | 中 | ✅ Span tree with timing + tokens |
| Tracing UI (DevTools panel) | P3 | 高 | ✅ `/devtools` — trace browser + guardrail toggles |

### Phase 5 — Dynamic Model Provider (v3.3) — 100% ✅

| Feature | Priority | Complexity | Status | Key File |
|---------|----------|-----------|--------|----------|
| Provider Registry (data-driven) | P1 | 低 | ✅ | `routes/provider-registry.ts` — 15+ provider definitions with base URLs, auth types, no-key flag |
| Dynamic Model Discovery (`GET /v1/models`) | P1 | 中 | ✅ | `routes/model-discovery.ts` — OpenAI-compatible /v1/models fetcher with 5min cache |
| Auto-detect provider from base URL | P1 | 低 | ✅ | `routes/detect-provider.ts` — URL pattern matching + port-based detection (11434=Ollama, 1234=LM Studio) |
| No-key provider support (Ollama/LM Studio) | P1 | 低 | ✅ | `provider-registry.ts` `PROVIDERS_WITHOUT_API_KEYS` → `AddPlatformModal.tsx` hides API key field, shows "No Key" badge |
| API endpoint refactoring | P1 | 中 | ✅ | `routes/providers.ts` — GET /list, POST /detect, POST /fetch-models all wired to registry |
| Frontend adaptation | P2 | 中 | ✅ | `AddPlatformModal.tsx` + `useModeModeList.ts` — dynamic list from backend, no-key UI, fallback model display |
| Fallback model lists | P2 | 低 | ✅ | `routes/default-models.ts` — 60+ curated models across 15 providers + local Ollama/LM Studio suggestions |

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
| Branding | UI text rebranded specai → SPEC.AI |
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
| UI brand references | specai (100+) | SPEC.AI |

### ✨ v3.0 — Agent Collaboration (2026-05-31)

Inspired by OpenAI Agents SDK. New capabilities:

| Feature | Description |
|---------|-------------|
| Handoff (`handoff_to_agent`) | AI delegates sub-tasks to another assistant |
| Agent-as-Tool | 21 assistants auto-register as tools |
| Capability discovery | AI knows what each assistant can do |
| Input guardrails | Pre-prompt safety checks |
| Output guardrails | Post-response validation |
| Tracing | Call chain, latency breakdown, token usage |

---

## 5b. Multi-Agent Orchestration System (v3.4 NEW)

### Architecture

```
User → ClarifyStrategy (反问澄清)
         → Orchestrator (拆解 + 指派)
              → Git Worktree (每个 agent 独立目录/分支)
              → ACP Dispatch (下发任务到 CLI agent)
              → Auto-poll (轮询结果)
              → QualityGuardian (质量审核)
                   → Pass: Commit → Merge → 清理
                   → Fail: 返回 feedback → agent 修复
```

### API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/employee1/clarify` | POST | 反问澄清 — 迭代提问直到 CLARITY_ACHIEVED |
| `/api/employee1/orchestrate` | POST | 编排 — 创建 ACP conv + git worktree + auto-dispatch |
| `/api/employee1/orchestrate/commit` | POST | 提交 worktree 改动 |
| `/api/employee1/orchestrate/merge` | POST | 合并 worktree 分支回 main |
| `/api/employee1/quality-check` | POST | 质量审核 — 评分 + issues + feedback |

### Key Components

| Component | Lines | Description |
|-----------|-------|-------------|
| `routes/git-worktree.ts` | 210+ | Git Worktree 生命周期：创建/提交/合并/清理 |
| `MultiAgentOrchestrator.tsx` | 450+ | 编排面板：Agent 选择、策略选择、任务输入、Git 路径 |
| ClarifyStrategy | 170+ | 内嵌于 server.ts + 前端，反问澄清对话 |
| QualityGuardian | 140+ | AI 审核 agent 输出，评审循环 |
| Auto-poll | — | 每 5s 自动检查 agent 结果 |
| Batch Ops | — | Commit All / Merge All |

### Supported CLI Agents

- OpenCode ✅ — 编码实现
- OpenClaw ✅ — 脚手架搭建
- Hermes ✅ — 架构审查
- Claude, Codex, Nanobot, DeepSeek, Pi, Oh My Pi — 可检测可用

## 6. First-Run Experience (NEW in v3.5)

### 6.1 Problem

New users who install 1号员工 for the first time are dropped directly into the `/guid` page (main chat interface) after login, with no guidance on configuring AI Provider, selecting a default assistant, or understanding core capabilities. This results in high initial confusion, app abandonment, and support burden.

### 6.2 Solution: First-Run Setup Wizard

A **multi-step guided onboarding flow** that automatically launches after first login and guides the user through essential configuration. The wizard is:

- **Mandatory on first run** — covers all core setup steps before reaching the main UI
- **Resumable** — progress is saved per-step, survives refresh/navigation
- **Re-openable** — accessible later from Settings → System → Setup Wizard
- **Step-based** — 4 steps: Welcome → AI Provider → Preferences → Tour

### 6.3 User Flow

```
App Launch → Auth → Check onboardingCompleted
  ├── false → Redirect to /setup
  │              ├── Step 1: Welcome (brand intro, feature overview)
  │              ├── Step 2: AI Provider (Base URL, API Key, test connection, model selection)
  │              ├── Step 3: Preferences (language, theme, default assistant)
  │              ├── Step 4: Tour (feature highlights, quick tips)
  │              └── Save & Complete → Navigate to /guid
  └── true  → Navigate to /guid
```

### 6.4 Steps Detail

| Step | Title | Fields | Validation |
|------|-------|--------|------------|
| 1 | Welcome | Brand logo, feature intro cards (3), "Get Started" button | None (informational) |
| 2 | AI Provider | Base URL, API Key (password + show/hide), Test Connection button, Model selector | Base URL not empty, API Key not empty, connection test passes |
| 3 | Preferences | Language (8 options grid), Theme (3 options: system/light/dark), Default Assistant (dropdown) | At least one option selected per field |
| 4 | Tour | 4 feature highlight cards (Chat/Team/Cron/Settings), tip banner, "Start Using" button | None (informational) |

### 6.5 Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| **Dedicated route** (`/setup`) vs modal overlay | Cleaner URL state, survives refresh, no z-index/overlay conflicts |
| **Step-based** vs single form | Lower cognitive load per step, natural progress tracking, easier to extend |
| **Desktop auto-auth** triggers wizard immediately | No login page friction on desktop; wizard is the first thing users see |
| **WebUI login** → wizard after auth | Consistent experience across all deployment modes |
| **Resume support** via `onboardingStep` | Prevents frustration from mid-setup navigation/refresh |
| **Provider auto-detect** on Base URL input | Reduces manual config for popular providers (OpenAI, Ollama, LM Studio, etc.) |

### 6.6 Technical Implementation

| File | Change |
|------|--------|
| `src/renderer/pages/setup/SetupWizard.tsx` | NEW — Wizard page container + step orchestration |
| `src/renderer/pages/setup/WelcomeStep.tsx` | NEW — Step 1: welcome + brand intro |
| `src/renderer/pages/setup/ProviderStep.tsx` | NEW — Step 2: AI provider configuration |
| `src/renderer/pages/setup/PreferencesStep.tsx` | NEW — Step 3: language/theme/assistant |
| `src/renderer/pages/setup/TourStep.tsx` | NEW — Step 4: feature tour |
| `src/renderer/pages/setup/hooks/useSetupWizard.ts` | NEW — Step state management + persist |
| `Router.tsx` | MODIFY — Add `/setup` route + onboarding guard |
| `configKeys.ts` | MODIFY — Add `onboardingCompleted`, `onboardingStep` keys |
| i18n locales (8 files) | MODIFY — Add setup wizard translation strings |

Full technical details: [`docs/first-run-setup-wizard.md`](docs/first-run-setup-wizard.md)

### 6.7 Success Metrics

| Metric | Target |
|--------|--------|
| First-run completion rate | > 90% |
| Time to complete | < 90 seconds average |
| Provider setup success | > 95% connection test pass rate |
| Support ticket reduction | > 30% fewer "how to configure" tickets |

---

## 7. Technology Stack

| Layer | Technology |
|-------|-----------|
| **Desktop Shell** | Electron 37+ |
| **UI Framework** | React 18 + UnoCSS |
| **Build Tool** | electron-vite + Bun |
| **Agent Core** | @earendil-works/pi-coding-agent (SDK) |
| **LLM Providers** | Pi AI (13 providers, 15+ through dynamic discovery) |
| **Provider Registry** | Data-driven (`routes/provider-registry.ts`) |
| **Model Discovery** | Dynamic `/v1/models` fetch with fallback lists (`routes/model-discovery.ts`, `routes/default-models.ts`) |
| **Provider Auto-Detect** | URL pattern + port matching (`routes/detect-provider.ts`) |
| **Database** | SQLite (better-sqlite3) + JSONL |
| **Orchestration** | Custom TS (5 strategies) |
| **Office Engine** | OfficeCLI (.NET binary, bundled) |
| **Remote Access** | Node.js HTTP/WS server |
| **Channels** | SPEC.AI channel plugins |
| **i18n** | SPEC.AI i18n (8 languages) |

---

## 8. Success Metrics

| Metric | Target | Current |
|--------|--------|---------|
| Time to first interaction | < 30 seconds from install | ✅ Sub-second startup |
| Task completion rate | > 85% (coding tasks) | ⏳ Requires production data |
| Session continuity | No data loss on crash | ✅ SQLite WAL + JSONL |
| Agent response latency | < 3s first token | ⏳ Measured via stats API |
| Multi-provider failover | < 5s automatic switch | ✅ ProviderPool runtime switch |
| Tool execution accuracy | > 95% correct file operations | ⏳ Requires production data |
| Remote access latency | < 1s network delay | ✅ Localhost WebSocket |
| Unit test pass rate | 100% | ✅ **1154/0** — 全量测试通过，覆盖率门禁已启用 (14/11/12/15) |
| Code coverage | > 14% (baseline) | ✅ 覆盖率门禁已启用: statements:14, branches:11, functions:12, lines:15 (逐步提升中) |
| Provider setup time | < 30s with auto-detect | ✅ URL auto-detect + dynamic model fetch + fallback lists → one-click add |
| Eval test pass rate | Core scenarios | ✅ 10 核心场景 (`tests/eval/`), 独立 vitest project, 自动评分模型 |

---

## 9. Related Documents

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
| **specai Comparison** | **`docs/10-aionui-comparison.md`** | **v1.0.0 — comprehensive diff** |
| **Testing Strategy** | **`docs/11-testing-strategy.md`** | **1075 tests, CI workflow** |
| **Self-Improvement Strategy** | **`docs/12-self-improvement-strategy.md`** | **SkillOpt-based evolution** |
| **E2E Orchestration Demo** | **`docs/e2e-orchestration-demo.md`** | **3-agent crew in action** |
