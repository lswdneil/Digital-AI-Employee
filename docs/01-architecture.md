# 01 — System Architecture

**Version**: 1.0.0  
**Last Updated**: 2026-05-31  
**Access**: PRD.md → Architecture

> **R1 Refactoring Complete**: server.ts split into 12 route modules (3380→1171 lines)

---

## 1. Architecture Overview

Employee #1 uses a **layered hexagonal architecture** with 4 concentric layers.
The outermost layer (Platform) communicates through the IPC bridge to the innermost
layers (Agent Core, Orchestration, Evolution), all running in the Electron main process.

```
┌══════════════════════════════════════════════════════════╗
║                   EXTERNAL WORLD                         ║
║  ┌─────────┐  ┌──────────┐  ┌────────┐  ┌────────────┐  ║
║  │ User in │  │ Browser  │  │ Phone  │  │ External   │  ║
║  │ Desktop │  │ (WebUI)  │  │ (Chat) │  │ APIs/SDK   │  ║
║  └────┬────┘  └────┬─────┘  └────┬───┘  └─────┬──────┘  ║
╚═══════╪════════════╪═════════════╪═════════════╪═════════╝
        │            │             │             │
   ┌────▼────────────▼─────────────▼─────────────▼──────┐
   │                 PLATFORM LAYER                     │
   │  ┌─────────────────────────────────────────────┐  │
   │  │ Electron Renderer (React + UnoCSS)           │  │
   │  │  ├─ Conversation UI                          │  │
   │  │  ├─ Settings Panel                           │  │
   │  │  ├─ Team/Agent Selector                      │  │
   │  │  ├─ Cron Panel                               │  │
   │  │  └─ System Tray + Pet UI                     │  │
   │  └──────────────────┬──────────────────────────┘  │
   │                     │ contextBridge                 │
   │  ┌──────────────────▼──────────────────────────┐  │
   │  │ Electron Main Process                       │  │
   │  │  ├─ Employee #1 Server (12 route modules) │  │
   │  │  │  agents/auth/conversations/assistants  │  │
   │  │  │  providers/mcp/cron/remote-agents      │  │
   │  │  │  system/services/stubs                 │  │
   │  │  ├─ WebSocket Server (real-time events)    │  │
   │  │  ├─ Channel Plugins (Telegram/Lark/...)     │  │
   │  │  ├─ Static File Server (web-host)           │  │
   │  │  ├─ SQLite Database (better-sqlite3)        │  │
   │  │  ├─ Cron Scheduler                          │  │
   │  │  ├─ OfficeCLI (Word/PPT/Excel engine)       │  │
   │  │  └─ CLI Agent Detector (PATH scan)          │  │
   │  └──────────────┬──────────────────────────────┘  │
   └─────────────────│──────────────────────────────────┘
                     │ in-process function calls
   ┌─────────────────▼──────────────────────────────────┐
   │                 AGENT CORE (Pi SDK)                 │
   │  ┌─────────────────────────────────────────────┐   │
   │  │ AgentSession                                │   │
   │  │  ├─ State: messages, model, tools, settings │   │
   │  │  ├─ Agent (loop: reason→tool→result→repeat) │   │
   │  │  └─ Event emissions (agent_start/end, etc.) │   │
   │  ├── AgentLoop (runAgentLoop / agentLoop)       │   │
   │  ├── ToolRegistry                               │   │
   │  │   ├─ Built-in: read/write/edit/bash/grep/…  │   │
   │  │   └─ Custom: MCP tools, channel tools        │   │
   │  ├── LLM Provider Pool                          │   │
   │  │   ├─ AnthropicProvider                       │   │
   │  │   ├─ OpenAIProvider                          │   │
   │  │   ├─ GoogleProvider                          │   │
   │  │   ├─ BedrockProvider                         │   │
   │  │   └─ MistralProvider                         │   │
   │  └── ModelRegistry (auto key rotation)          │   │
   └─────────────────┬──────────────────────────────────┘
                     │ EventStream
   ┌─────────────────▼──────────────────────────────────┐
   │             ORCHESTRATION LAYER                    │
   │  ┌─────────────────────────────────────────────┐   │
   │  │ CrewEngine                                  │   │
   │  │  ├─ Crew (team of named agent roles)        │   │
   │  │  ├─ Agent (role + system prompt + tools)    │   │
   │  │  └─ Task (description + expected output)    │   │
   │  ├── FlowEngine (@start/@listen/@router)        │   │
   │  ├── SubAgentPool (shared LLM + sessions)       │   │
   │  ├── ContextRouter (inter-agent data flow)      │   │
   │  └── ApprovalGate (human-in-the-loop)           │   │
   └─────────────────┬──────────────────────────────────┘
                     │ events + skill system
   ┌─────────────────▼──────────────────────────────────┐
   │              EVOLUTION LAYER                       │
   │  ┌─────────────────────────────────────────────┐   │
   │  │ SkillRegistry (load/unload .md/.ts skills)  │   │
   │  │ MemoryConsolidation (Dream cycle)            │   │
   │  │ MCPClient (stdio/HTTP/SSE transport)        │   │
   │  │ ExperienceDB (success/failure patterns)      │   │
   │  │ PerformanceMonitor (token/timing dashboard)  │   │
   │  └─────────────────────────────────────────────┘   │
   └─────────────────────────────────────────────────────┘
```

## 2. Layer Responsibilities

### Platform Layer

| Component | Responsibility | Source | Key Files |
|-----------|---------------|--------|-----------|
| Electron Renderer | User interface rendering | AionUi | `packages/desktop/src/renderer/` |
| Main Process | Process lifecycle, IPC, DB | AionUi | `packages/desktop/src/index.ts` |
| Adapter Bridge | Bidirectional IPC (renderer↔main) | AionUi | `packages/desktop/src/common/adapter/` |
| WebSocket Server | Remote access from browser | AionUi | `packages/web-host/src/` |
| Channel Plugins | Telegram/Lark/DingTalk etc. | AionUi | `packages/desktop/src/renderer/services/channel` (note: nanobot channels as reference) |
| Database | SQLite for sessions, config, memory | AionUi | `packages/desktop/src/process/services/database/` |
| Cron | Scheduled task execution | AionUi | `packages/desktop/src/renderer/pages/cron/` |

### Agent Core Layer

| Component | Responsibility | Source | Key Files |
|-----------|---------------|--------|-----------|
| AgentSession | Session state + lifecycle | Pi | `packages/coding-agent/src/core/agent-session.ts` |
| AgentLoop | Reason→tool→result iteration | Pi | `packages/agent/src/agent-loop.ts` (19 KB, core loop) + `packages/coding-agent/src/core/agent-session.ts` (wrapper) |
| Tool System | File/Shell/Search operations | Pi | `packages/coding-agent/src/core/tools/` |
| LLM Providers | Unified multi-provider API | Pi | `packages/ai/src/providers/` |
| ModelRegistry | Model discovery + auth storage | Pi | `packages/coding-agent/src/core/model-registry.ts` |
| EventBus | Event emission and subscription | Pi | `packages/coding-agent/src/core/event-bus.ts` |
| Extension Events | 29 event types | Pi | `packages/coding-agent/src/core/extensions/` |

### Orchestration Layer

> **Design doc**: `docs/09-orchestration-design.md`

基于 **策略化 Agent Team Engine**，采用 learn-claude-code 的**文件收件箱**模式。
Pi SDK 创建多个 AgentSession 作为子 Agent，通过 JSONL 文件通信。

| Component | Responsibility | Source | Key Files |
|-----------|---------------|--------|-----------|
| AgentTeamEngine | 策略选择 + 执行入口 | Custom | `src/orchestration/agent-team-engine.ts` |
| TeamStrategy | 抽象策略接口 + 5 种实现 | Custom (learn-claude-code patterns) | `src/orchestration/team-strategy.ts` |
| MessageBus | JSONL 文件收件箱 | Custom (learn-claude-code patterns) | `src/orchestration/message-bus.ts` |
| Protocol | shutdown/approval 协议 | Custom (learn-claude-code patterns) | `src/orchestration/message-bus.ts` |
| SubAgentSession | Pi SDK AgentSession 包装器 | Custom | `src/orchestration/sub-agent-session.ts` |
| SubAgentPool | 子 Agent 生命周期管理 | Custom | `src/orchestration/sub-agent-pool.ts` |

### Evolution Layer

| Component | Responsibility | Source | Key Files |
|-----------|---------------|--------|-----------|
| SkillRegistry | Runtime skill load/unload | Custom | `src/evolution/skill-registry.ts` |
| MemoryConsolidation | Dream-style periodic summarization | Custom (nanobot memory patterns) | `src/evolution/memory-consolidation.ts` |
| MCPClient | External tool discovery | Pi MCP patterns | `src/evolution/mcp-client.ts` |
| PerformanceMonitor | Token/timing analytics | Custom | `src/evolution/performance-monitor.ts` |
| ExperienceDB | Success/failure pattern database | Custom | `src/evolution/experience-db.ts` |

## 3. Data Flow Patterns

### 3.1 Interactive Chat (Simple)

```
User types message
  → Renderer sends via IPC (adapter/bridge)
  → Main Process receives
    → AgentSession.prompt(message)
      → AgentLoop runs:
        → convertToLlm(messages)
        → streamSimple(model, llmContext)
        → Events: turn_start → message_start → message_update → message_end → tool_call → tool_result → turn_end
        → AgentSession stores messages
    → Response events streamed back via IPC
  → Renderer displays streaming response
```

### 3.2 Multi-Agent Task (Complex)

```
User: "Refactor auth module"
  → Agent Core analyzes: "This needs 3 sub-tasks"
  → Orchestration kicks in:
    → CrewEngine creates Crew:
      - dependency_analyzer: role=analyzer, tools=[find,grep]
      - implementer: role=developer, tools=[read,write,edit]
      - reviewer: role=reviewer, tools=[read,bash]
    → FlowEngine orchestrates (sequential):
      @start → analyze
      @listen(analyze) → implement
      @listen(implement) → review
    → Each sub-agent uses SubAgentPool:
      - Same LLM model, different system prompt + toolset
      - ContextRouter passes results between agents
    → All sub-agents complete → Orchestration aggregates
  → Agent Core produces final summary
  → Displayed to user
```

### 3.3 Remote Access

```
Phone → Telegram message
  → Channel Plugin receives
  → Routes to Agent Core
  → Agent processes and responds
  → Channel Plugin sends response back
  → All synced to Desktop via WebSocket bridge
```

## 4. Process Model

```
┌──────────────────────────────┐
│     Electron Main Process    │
│                              │
│  ┌────────────────────────┐  │
│  │ Employee #1 Container  │  │
│  │                        │  │
│  │  AgentSession (Pi)     │  │
│  │  CrewEngine             │  │
│  │  FlowEngine             │  │
│  │  SubAgentPool           │  │
│  │  Database (SQLite)      │  │
│  │  Channel Manager        │  │
│  └────────────────────────┘  │
│                              │
│  ┌────────────────────────┐  │
│  │ WebHost (HTTP/WS)      │  │
│  │  - static files         │  │
│  │  - WebSocket broadcast  │  │
│  │  - reverse proxy to     │  │
│  │    Agent Core via IPC   │  │
│  └────────────────────────┘  │
└──────────────────────────────┘
         │              │
         ▼              ▼
   Electron         Browser /
   Renderer         Phone (WebUI)
                    Telegram / Lark / ...
```

**Key Decision**: Everything runs in a single process (Electron main). No sub-processes
for the core agent. This eliminates IPC overhead for agent operations and enables
direct memory sharing. External ACP agents (Claude Code, Codex) remain as sub-processes
when needed for specialized tasks.

## 5. Technology Stack Details

| Area | Choice | Alternative | Rationale |
|------|--------|-------------|-----------|
| Desktop Shell | Electron 33 | Tauri | AionUi already uses Electron, migration cost too high |
| Agent SDK | @earendil-works/pi-coding-agent | Custom build | Published on npm, battle-tested, open source |
| LLM Interface | @earendil-works/pi-ai | litellm | Same publisher as agent SDK, unified interface |
| UI | React 18 + UnoCSS | Vue/Svelte | AionUi existing stack |
| Database | better-sqlite3 (SQLite) | PostgreSQL | Zero-config, embedded, file-based |
| Build | Bun + electron-vite | npm/pnpm | Speed, monorepo native |
| State Mgmt | React hooks + SWR | Redux/Zustand | AionUi existing stack |
| i18n | Custom (AionUi) | react-i18next | Existing infrastructure |
| CI/CD | GitHub Actions | — | Standard, free for OSS |

## 6. Error Handling Strategy

| Scenario | Behavior |
|----------|----------|
| LLM provider timeout | Auto-failover to next provider in pool |
| Tool execution error | Report error to agent, let it retry or adjust |
| IPC bridge failure | Re-establish connection, restore state from DB |
| Database lock | WAL mode prevents reads blocking writes |
| Renderer crash | Auto-recovery: reload window from main process |
| Network disconnect | Queue messages, retry on reconnect |
| Agent session corruption | Auto-compact → repair → resume |
