# 07 — Integration Plan

**Version**: 0.1.0  
**Preceding**: All Design Docs → Roadmap

---

## Phase 0: Foundation (Week 1-2)

**Goal**: Pi SDK embedded in AionUi, basic chat working end-to-end.

### Steps

| # | Task | Files to Modify | Verification |
|---|------|----------------|-------------|
| 0.1 | Add Pi SDK as dependency | `AionUi/package.json` | `bun add @earendil-works/pi-coding-agent @earendil-works/pi-ai` |
| 0.2 | Create Employee1AgentService | `packages/desktop/src/process/services/employee1/agent-service.ts` | Service initializes without error |
| 0.3 | Add `'employee1'` to DetectedAgentKind | `src/common/types/agent/detectedAgent.ts` | TypeScript compiles |
| 0.4 | Create IPC bridge for agent | `src/process/bridge/employee1Bridge.ts` | Bridge registers IPC handlers |
| 0.5 | Wire agent events to renderer | `src/common/adapter/ipcBridge.ts` (extend) | Events forward to UI |
| 0.6 | Update fallback chain | `src/renderer/pages/guid/hooks/useGuidAgentSelection.ts` | Default agent = 'employee1' |
| 0.7 | Add agent logo | `src/renderer/utils/model/agentLogo.ts` | Employee #1 logo displays |
| 0.8 | Test: basic prompt → response | Manual test | "Hello" → AI responds |

### Risk: Pi SDK version compatibility

- Pi v0.76.0 published to npm as `@earendil-works/pi-coding-agent`
- Check dependency overlap: both use `esbuild`, `react`, `vite`
- AionUi uses `electron-vite`, Pi uses `tsgo` — no runtime conflict

---

## Phase 1: Platform Integration (Week 3-4)

**Goal**: Full chat experience, multi-provider, persistence, remote access.

### Steps

| # | Task | Details |
|---|------|---------|
| 1.1 | Multi-provider LLM pool | Implement `Employee1ProviderPool` with key rotation |
| 1.2 | Session persistence | Wire Pi `SessionManager` to AionUi SQLite DB |
| 1.3 | Streaming UI | Existing AionUi message components + agent event stream |
| 1.4 | WebUI remote access | Add agent API endpoints to `web-host` |
| 1.5 | System tray + background | AionUi tray already exists, just wire to agent |
| 1.6 | Configuration UI | Add "Employee #1 Settings" page to settings panel |
| 1.7 | Error handling | Provider failover, session recovery, crash resilience |

---

## Phase 2: Orchestration (Week 5-6)

> **Design doc**: `docs/09-orchestration-design.md`

**Goal**: Modular Agent Team Engine — 策略化编排，文件收件箱通信。

### Steps

| # | Task | Details |
|---|------|---------|
| 2.1 | **MessageBus** | `src/orchestration/message-bus.ts` — JSONL 文件收件箱 + Protocol |
| 2.2 | **SubAgentSession** | `src/orchestration/sub-agent-session.ts` — Pi SDK AgentSession 包装 |
| 2.3 | **TeamStrategy interface** + SequentialStrategy | `src/orchestration/team-strategy.ts` — 抽象策略 + 顺序执行 |
| 2.4 | **ParallelStrategy + ReviewStrategy** | 并行执行 + 审查循环策略 |
| 2.5 | **AgentTeamEngine** | `src/orchestration/agent-team-engine.ts` — 外部入口 + 策略选择 |
| 2.6 | **E2E test**: "Refactor auth module" | 3-agent crew (analyze → implement → test) |

---

## Phase 3: Channels & Remote (Week 7-8)

**Goal**: Communicate with Employee #1 from phone.

### Steps

| # | Task | Details |
|---|------|---------|
| 3.1 | Telegram channel plugin | Adopt nanobot channel patterns |
| 3.2 | WebSocket channel | Stream agent events to custom clients |
| 3.3 | WebUI polish | Mobile-responsive layout |
| 3.4 | Authentication | Password-based WebUI login (AionUi already has this) |
| 3.5 | Cron integration | Employee #1 can create/manage cron jobs |

---

## Phase 4: Self-Evolution (Week 9-12)

**Goal**: Employee #1 can improve itself.

### Steps

| # | Task | Details |
|---|------|---------|
| 4.1 | Skill system | `src/evolution/skill-registry.ts` — install/remove/tools |
| 4.2 | Skill creation via chat | Agent creates `.ts` skills via `write` tool |
| 4.3 | MCP client | Discover external tools automatically |
| 4.4 | Dream memory consolidation | Periodic summarization of sessions |
| 4.5 | Experience database | Record + retrieve patterns |
| 4.6 | Self-configuration | `/self` tool for reading/writing own config |

---

## Dependency Graph

```
Phase 0 ───────────────────────────────┐
  ├─ 0.1 Pi SDK install               │
  ├─ 0.2 Agent service                │
  ├─ 0.3 Agent kind def               │
  ├─ 0.4 IPC bridge                   │
  ├─ 0.5 Event wiring                 │
  ├─ 0.6 Fallback chain               │
  └─ 0.7 Logo                         │
                                       ▼
Phase 1 ───────────────────────────────┐
  ├─ 1.1 Provider pool                │ depends on 0.2
  ├─ 1.2 DB persistence               │ depends on 0.2
  ├─ 1.3 Streaming UI                 │ depends on 0.5
  ├─ 1.4 WebUI API                    │ depends on 0.2
  ├─ 1.5 System tray                  │ independent
  ├─ 1.6 Settings UI                  │ depends on 0.3
  └─ 1.7 Error handling               │ depends on 1.1-1.2
                                       ▼
Phase 2 ───────────────────────────────┐
  ├─ 2.1 CrewEngine                   │ depends on 0.2
  ├─ 2.2 SubAgentPool                 │ depends on 2.1
  ├─ 2.3 ContextRouter                │ depends on 2.1
  ├─ 2.4 FlowEngine                   │ depends on 2.1
  ├─ 2.5 ApprovalGate                 │ depends on 0.5
  └─ 2.6 E2E test                     │ depends on 2.1-2.5
                                       ▼
Phase 3 ───────────────────────────────┐
  ├─ 3.1 Telegram channel             │ depends on 0.2
  ├─ 3.2 WebSocket channel            │ depends on 0.2
  ├─ 3.3 WebUI mobile                 │ depends on 1.4
  ├─ 3.4 Auth                         │ depends on 1.4
  └─ 3.5 Cron integration             │ depends on 0.2
                                       ▼
Phase 4 ───────────────────────────────┐
  ├─ 4.1 Skill system                 │ depends on 0.2
  ├─ 4.2 Self-creation                │ depends on 4.1
  ├─ 4.3 MCP client                   │ depends on 0.2
  ├─ 4.4 Dream memory                 │ depends on 1.2
  ├─ 4.5 Experience DB                │ depends on 1.2
  └─ 4.6 Self-config                  │ depends on 4.1
```

## Module Structure (Final)

```
packages/desktop/src/
├── common/
│   ├── adapter/
│   │   ├── ipcBridge.ts          [modified: add e1: handlers]
│   │   └── registry.ts           [keep as-is]
│   ├── types/
│   │   ├── agent/
│   │   │   ├── detectedAgent.ts  [modified: add 'employee1']
│   │   │   └── agentModes.ts     [modified: add employee1 modes]
│   │   └── ...
│   └── config/
│       └── configKeys.ts         [modified: add employee1.config]
├── process/
│   ├── bridge/
│   │   └── employee1Bridge.ts    [NEW]
│   ├── services/
│   │   └── employee1/
│   │       ├── agent-service.ts  [NEW]
│   │       ├── provider-pool.ts  [NEW: Phase 1]
│   │       └── memory-service.ts [NEW: Phase 4]
│   ├── orchestration/
│   │   ├── crew-engine.ts        [NEW: Phase 2]
│   │   ├── sub-agent-pool.ts     [NEW: Phase 2]
│   │   ├── flow-engine.ts        [NEW: Phase 2]
│   │   ├── context-router.ts     [NEW: Phase 2]
│   │   └── approval-gate.ts      [NEW: Phase 2]
│   └── evolution/
│       ├── skill-registry.ts     [NEW: Phase 4]
│       ├── memory-consolidation.ts [NEW: Phase 4]
│       ├── mcp-client.ts         [NEW: Phase 4]
│       ├── performance-monitor.ts [NEW: Phase 4]
│       └── experience-db.ts      [NEW: Phase 4]
└── renderer/
    ├── components/
    │   └── agent/
    │       └── AgentSetupCard.tsx [modified]
    ├── utils/
    │   └── model/
    │       ├── agentLogo.ts      [modified]
    │       └── agentTypes.ts     [modified]
    └── pages/
        ├── guid/
        │   └── hooks/
        │       └── useGuidAgentSelection.ts [modified]
        └── settings/
            └── pages/
                └── Employee1Settings.tsx    [NEW: Phase 1]
```
