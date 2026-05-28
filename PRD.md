# OPC Employee #1 — Product Requirements Document

**Version**: 0.1.0 (Draft)  
**Last Updated**: 2026-05-28  
**Status**: Pre-Development Planning

---

## 1. Product Vision

> **Employee #1 is the first and most important hire of a One-Person Company (OPC).**
> It is not a tool you use — it is a colleague who works alongside you.
> It understands your business, manages your systems, writes your code,
> communicates with your customers, and grows with you over time.

Employee #1 is a **self-contained, autonomous AI agent system** that combines:

- **A disposable, full-featured coding agent** (Pi Agent Harness) as its core brain
- **A desktop GUI platform** (AionUi) as its body and senses
- **Multi-agent orchestration** (CrewAI patterns) as its ability to organize work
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

### 2.2 Desktop Platform

| Capability | Source | Description |
|-----------|--------|-------------|
| Cross-platform GUI | AionUi Electron | macOS, Windows, Linux — native feel |
| Rich chat interface | AionUi React | Markdown, code highlighting, file preview |
| IPC bridge | AionUi adapter | Bidirectional main↔renderer communication |
| System tray | AionUi tray | Always-on presence, quick access |
| Desktop pet | AionUi pet | Visual companion (future) |
| Multi-window | AionUi | Side-by-side conversations, floating panels |

### 2.3 Multi-Agent Orchestration

> **Design reference**: `docs/09-orchestration-design.md` (v0.2.0)

Employee #1 使用 **策略化 Agent Team Engine**，基于 learn-claude-code 的文件收件箱 + daemon 线程模式，使用 Pi SDK 的 AgentSession 作为子 Agent 载体。

**核心设计**：
- **TeamStrategy** 抽象接口 — 每种编排模式是一个独立策略（sequential/parallel/hierarchical/review/debate）
- **MessageBus** — JSONL 文件收件箱，子 Agent 间通过文件通信
- **Protocol** — 结构化协议（shutdown/approval/info-request）
- **SubAgentSession** — Pi SDK AgentSession 包装器
- **AgentTeamEngine** — 对外入口，自动分析任务并选择策略

| Capability | Description |
|-----------|-------------|
| Dynamic Crew creation | Engine 分析任务 → 选择策略 → 创建 SubAgent 团队 |
| Strategy system | 5 种内置策略，可注册自定义策略 |
| MessageBus | JSONL 文件收件箱，持久、可观察、crash 不丢 |
| Protocol | 请求-响应模式：shutdown、approval、info-request |
| SubAgent lifecycle | create → execute → report → dispose，支持多轮 |
| Human-in-the-loop | Approval protocol，敏感操作需用户确认 |

### 2.4 Remote Access & Channels

| Capability | Source | Description |
|-----------|--------|-------------|
| WebUI | AionUi web-host | Browser-based management from any device |
| Telegram bot | AionUi channels | Chat with Employee #1 from phone |
| Lark/Feishu | AionUi channels | Enterprise messaging integration |
| DingTalk | AionUi channels | Chinese enterprise integration |
| WebSocket API | AionUi websocket | Custom programmatic access |
| Cron scheduling | AionUi cron | 24/7 automated tasks |

### 2.5 Self-Evolution

| Capability | Description |
|-----------|-------------|
| Skill system | Install/update/remove skills at runtime |
| Memory consolidation | Dream-style periodic summarization |
| Tool discovery | Scan MCP servers for new tools |
| Config self-modification | Update own config via `/self` tool |
| Experience logging | Record successes/failures for future reference |
| Performance analysis | Track token usage, latency, error rates |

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
│  │  ├─ IPC Bridge (adapter/registry)                   │   │
│  │  ├─ SQLite Database (session/memory/config)         │   │
│  │  ├─ WebUI + Channels (remote access)                │   │
│  │  └─ Cron Scheduler                                  │   │
│  └──────────────────┬──────────────────────────────────┘   │
│                     │ IPC + WebSocket                       │
│  ┌──────────────────▼──────────────────────────────────┐   │
│  │  2. Agent Core (Pi SDK Embedded)                    │   │
│  │  ├─ AgentSession (state + messages)                 │   │
│  │  ├─ AgentLoop (reason → tool → result iteration)    │   │
│  │  ├─ Tool System (read/write/edit/bash/grep/find/ls) │   │
│  │  ├─ LLM Provider Pool (multi-API key rotation)      │   │
│  │  ├─ Extension Events (29 event types)           │   │
│  │  └─ RPC Protocol (JSONL for external control)       │   │
│  └──────────────────┬──────────────────────────────────┘   │
│                     │ EventStream + AgentMessages            │
│  ┌──────────────────▼──────────────────────────────────┐   │
│  │  3. Orchestration Layer (CrewAI Patterns → TS)     │   │
│  │  ├─ Crew Engine (role definition + task assignment) │   │
│  │  ├─ Flow Engine (state machine workflow)            │   │
│  │  ├─ Sub-agent Pool (shared LLM, different roles)    │   │
│  │  ├─ Context Router (inter-agent data flow)          │   │
│  │  └─ Human Approval Gate                             │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  4. Evolution Layer (Self-Improvement)              │   │
│  │  ├─ Skill Registry (load/unload at runtime)         │   │
│  │  ├─ Memory Consolidation (Dream cycle)              │   │
│  │  ├─ MCP Client (discover external tools)            │   │
│  │  ├─ Performance Monitor (token/timing analytics)    │   │
│  │  └─ Experience Database (success/failure patterns)  │   │
│  └─────────────────────────────────────────────────────┘   │
└────────────────────────────────────────────────────────────┘
```

### 3.1 Communication Channels

| Between | Protocol | Implementation |
|---------|----------|---------------|
| Renderer ↔ Main | IPC (Electron) | AionUi adapter/registry + contextBridge |
| Main ↔ Agent Core | Direct function call | Pi SDK's `createAgentSession()` in-process |
| Agent Core ↔ Orchestration | EventStream | Pi AgentEvent stream → Crew dispatch |
| Agent Core ↔ Sub-agents | Shared session pool | Multiple AgentSession sharing LLM |
| Desktop ↔ WebUI | WebSocket | AionUi ws bridge + http reverse-proxy |
| Desktop ↔ Remote | Telegram/Lark/et al. | AionUi channel plugins |
| External ↔ Desktop | RPC JSONL | Pi RPC mode over stdio or TCP |

### 3.2 Data Flow (Example: "Refactor this module")

```
User types message → Renderer
  → IPC Bridge → Main Process
    → Agent Core (Pi): analyze task
      → Orchestration: decompose into sub-tasks
        → Sub-agent 1 (analyzer): find + grep dependencies
        → Sub-agent 2 (implementer): read + write + edit
        → Sub-agent 3 (tester): bash unit tests
      → Results collected → Orchestration aggregates
    → Agent Core: final response
  → IPC Bridge → Renderer displays result
```

---

## 4. Feature Breakdown

### Phase 0 — Foundation (MVP)

| Feature | Priority | Dependencies |
|---------|----------|-------------|
| Pi SDK embedded in Electron main process | P0 | Pi published on npm |
| Basic chat UI (send → agent respond → display) | P0 | Electron shell |
| File system tools (read/write/edit/bash) | P0 | Pi SDK |
| Single-provider LLM (Anthropic or OpenAI) | P0 | Pi SDK |
| Session persistence (SQLite) | P0 | AionUi database module |
| IPC bridge for agent↔UI communication | P0 | AionUi adapter |

### Phase 1 — Platform Integration

| Feature | Priority | Dependencies |
|---------|----------|-------------|
| Multi-provider LLM pool with key rotation | P1 | Pi SDK |
| Markdown rendering + code highlighting | P1 | AionUi renderer |
| WebUI remote access | P1 | AionUi web-host |
| Telegram/Lark/DingTalk channels | P1 | AionUi channels |
| System tray + background operation | P1 | AionUi tray |
| Configuration management (settings UI) | P1 | AionUi config service |

### Phase 2 — Multi-Agent Orchestration

| Feature | Priority | Dependencies |
|---------|----------|-------------|
| Crew engine (role/task definition) | P2 | Orchestration layer |
| Flow engine (state machine workflows) | P2 | Orchestration layer |
| Sub-agent pool (shared LLM) | P2 | Agent Core |
| Context routing between sub-agents | P2 | Orchestration layer |
| Human approval gates | P2 | Orchestration layer |
| Cron scheduling integration | P2 | AionUi cron |

### Phase 3 — Self-Evolution

| Feature | Priority | Dependencies |
|---------|----------|-------------|
| Skill system (runtime load/unload) | P3 | Evolution layer |
| Memory consolidation (Dream cycle) | P3 | Agent Core + DB |
| MCP client for external tool discovery | P3 | MCP module |
| Performance monitoring dashboard | P3 | Platform UI |
| Self-configuration via chat | P3 | Agent Core + skills |
| Experience database | P3 | Evolution layer |

---

## 5. Technology Stack

| Layer | Technology | Justification |
|-------|-----------|---------------|
| **Desktop Shell** | Electron 33+ | Cross-platform, mature ecosystem |
| **UI Framework** | React 18 + UnoCSS | AionUi existing stack, atomic CSS |
| **Build Tool** | electron-vite + Bun | Fast builds, monorepo support |
| **Agent Core** | @earendil-works/pi-coding-agent (SDK) | Full coding agent, multi-provider, extensible |
| **LLM Providers** | Pi AI (Anthropic/OpenAI/Google/Bedrock/Mistral) | Unified interface, auto key rotation |
| **Database** | SQLite (better-sqlite3) | Zero-config, embedded, reliable |
| **Orchestration** | Custom TS (CrewAI patterns) | Lightweight, no Python dependency |
| **Remote Access** | Node.js HTTP/WS server | AionUi web-host, no extra infra |
| **Channels** | AionUi channel plugins | 16 platforms out of the box |
| **i18n** | AionUi i18n system | 10+ languages |

---

## 6. Success Metrics

| Metric | Target | Why |
|--------|--------|-----|
| Time to first interaction | < 30 seconds from install | Zero friction onboarding |
| Task completion rate | > 85% (coding tasks) | Reliable enough for daily use |
| Session continuity | No data loss on crash | SQLite WAL mode |
| Agent response latency | < 3s first token | Feels responsive |
| Multi-provider failover | < 5s automatic switch | Never blocked by provider outage |
| Tool execution accuracy | > 95% correct file operations | Safe enough for production code |
| Remote access latency | < 1s network delay | Real-time feel from phone |

---

## 7. Open Questions

| Question | Current Thinking |
|----------|-----------------|
| Should orchestration layer be a separate process? | No — in-process shared session pool is simpler and faster. Use sub-process only for third-party agents. |
| Should we keep AionUi's aionrs backend? | No — it can be disabled. Employee #1 uses Pi as its native agent. |
| Should we support ACP agents as orchestration targets? | Yes — treat them as external sub-agents with ACP protocol bridge. |
| Should Employee #2+ be separate processes or same process? | Separate processes for fault isolation, but share the same orchestrator. |
| What about LLM cost tracking? | Built-in token counting + provider-level cost tracking in Phase 1. |

---

## 8. Related Documents

| Document | Path |
|----------|------|
| System Architecture | `docs/01-architecture.md` |
| Agent Core Design | `docs/02-agent-core.md` |
| Platform Layer Design | `docs/03-platform-layer.md` |
| Orchestration Design | `docs/04-orchestration.md` |
| Self-Evolution Design | `docs/05-self-evolution.md` |
| Remote Access Design | `docs/06-remote-access.md` |
| Integration Plan | `docs/07-integration-plan.md` |
| Development Roadmap | `docs/08-roadmap.md` |
