# 08 — Development Roadmap

**Version**: 0.1.0  
**Preceding**: All Design Docs → Development

---

## Timeline Overview

```
Month 1      Month 2      Month 3      Month 4+
│            │            │            │
├─ Phase 0 ─┤            │            │
│ Foundation │            │            │
├────────────┼─ Phase 1 ─┤            │
│            │ Platform   │            │
│            ├────────────┼─ Phase 2 ─┤
│            │            │ Orchest.   │
│            │            ├────────────┼─ Phase 3+4 ─
│            │            │            │ Channels +
│            │            │            │ Evolution
└────────────┴────────────┴────────────┴────────────
```

## Phase 0: Foundation (Weeks 1-2)

**MVP Definition**: User can install Employee #1, open a chat, send a message,
and get an AI response. Basic tools (read/write/edit/bash) work.

### Deliverables

| Date | Milestone | Acceptance Criteria |
|------|-----------|-------------------|
| Day 1 | Pi SDK installs | `bun add @earendil-works/pi-*` resolves, builds |
| Day 3 | Agent service starts | `Employee1AgentService` initializes in main process |
| Day 5 | Chat sends message | Renderer sends via IPC, agent responds |
| Day 7 | Tool execution works | Agent can `read` files and `write` responses |
| Day 10 | Multi-turn conversation | History persists across turns |
| Day 14 | Basic settings | Model selection, workspace path, theme |

### Risks

| Risk | Mitigation |
|------|-----------|
| Pi SDK has Node.js version incompatibility | Pin Node 22+ via AionUi's engine requirement |
| npm dependency resolve breaks | Use `bun.lock` + workspace isolation |
| IPC payload size for streaming | Use the 50 MB guard already in AionUi adapter |

## Phase 1: Platform Integration (Weeks 3-4)

**User Experience Goal**: Employee #1 feels like a native desktop assistant.
Multi-provider LLM works transparently. Sessions persist across restarts.

### Deliverables

| Feature | Priority | Owner |
|---------|----------|-------|
| Multi-provider LLM pool (Anthropic + OpenAI) | P0 | Agent Core |
| Session persistence (SQLite) | P0 | Platform |
| Streaming text in UI | P0 | Renderer |
| Configuration page (Settings) | P1 | Renderer |
| WebUI remote access | P1 | WebHost |
| System tray + background mode | P1 | Main Process |
| Error recovery (crash → restore) | P1 | Platform |

### Technical Milestones

- **Week 3**: Provider pool with failover works end-to-end
- **Week 4**: Sessions survive app restart; WebUI accessible from browser

## Phase 2: Orchestration (Weeks 5-6)

**Goal**: Employee #1 can break down complex tasks, assign sub-agents,
and orchestrate multi-step workflows.

### Deliverables

| Feature | Complexity | Dependencies |
|---------|-----------|-------------|
| MessageBus (JSONL 文件收件箱) | Low | — |
| SubAgentSession (Pi SDK 包装器) | Low | Agent Core, AgentSessionFactory |
| TeamStrategy (抽象接口 + Sequential) | Medium | SubAgentSession |
| ParallelStrategy + ReviewStrategy | Medium | TeamStrategy |
| AgentTeamEngine (入口 + 策略选择) | Low | TeamStrategy, MessageBus |
| Protocol (shutdown/approval) | Medium | MessageBus |
| E2E: "Refactor auth module" | High | Above all |

### Technical Milestones

- **Week 5**: File收件箱 + SequentialStrategy 可用, "分析→重构→测试" 端到端跑通
- **Week 6**: 多策略支持 + 协议握手 + 审批流

## Phase 3: Channels & Remote (Weeks 7-8)

**Goal**: Communicate with Employee #1 from phone via Telegram/Lark.
Cron jobs run on schedule.

### Deliverables

| Feature | Platform | Priority |
|---------|----------|----------|
| Telegram integration | Channel | P0 |
| WebSocket API | Protocol | P1 |
| WebUI mobile polish | UI | P1 |
| Cron scheduling | Automation | P1 |
| Lark integration | Channel | P2 |

## Phase 4: Self-Evolution (Weeks 9-12+)

**Goal**: Employee #1 can install skills, consolidate memory, and improve itself.

### Deliverables

| Feature | Description | Priority |
|---------|-------------|----------|
| Skill system | Install/remove tools at runtime | P0 |
| Skill creation | Agent writes its own skill files | P1 |
| MCP client | Discover external tools | P1 |
| Dream memory | Periodic session summarization | P1 |
| Experience DB | Record success/failure patterns | P2 |
| Self-config | Modify own settings via chat | P2 |
| Performance dashboard | Token/timing analytics | P2 |

## v1.0 Release Criteria

| Category | Criteria |
|----------|----------|
| **Stability** | 24h uptime without crash; session survives restart |
| **Performance** | First token < 3s; tool execution < 5s |
| **Features** | Chat, tools, multi-provider, session persistence |
| **Platform** | Windows + macOS + Linux (one each) |
| **Remote** | Telegram chat works end-to-end |
| **Orchestration** | At least 1 demo Crew (3-agent, sequential) works |
| **Tests** | > 60% code coverage on new code |

## Post-v1.0

| Theme | Ideas |
|-------|-------|
| **2nd Employee** | Second instance, different role (e.g. "monitor and alert") |
| **Multi-computer** | Employee #1 runs on workstation, Employee #2 runs on home server |
| **Code review bot** | Auto-review PRs via GitHub integration |
| **Customer support** | Auto-respond to customer emails |
| **Training mode** | Human teaches Employee #1 new skills interactively |
| **Plugin marketplace** | Community skills registry (like ClawHub for OpenClaw) |
| **Desktop pet** | Visual companion with idle animations (from AionUi pet system) |
