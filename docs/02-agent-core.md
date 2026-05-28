# 02 — Agent Core Design (Pi SDK Embedding)

**Version**: 0.1.0  
**Preceding**: Architecture → Platform Layer  
**Reference Project**: `refer/pi/` (earendil-works/pi)

---

## 1. Design Principle

> Employee #1 uses Pi Agent Harness not as a subprocess, but as an **in-process SDK**.
> This eliminates IPC overhead, allows shared memory, and enables direct
> orchestration of tools and sessions.

## 2. Core Integration

### 2.1 Import Path

```typescript
// The entire Pi SDK is available from a single package
import {
  createAgentSession,
  AgentSession,
  AgentSessionRuntime,
  type AgentSessionConfig,
} from "@earendil-works/pi-coding-agent"

// LLM providers and models
import { getModel, streamSimple, type Model } from "@earendil-works/pi-ai"
```

### 2.2 Session Lifecycle

```
createAgentSession(options)
  │
  ├─ AgentSession (the primary interface)
  │   ├─ prompt(message) → streams events
  │   ├─ steer(message) → interrupt mid-run
  │   ├─ followUp(message) → queue after completion
  │   ├─ abort() → stop current operation
  │   ├─ compact() → shrink session context
  │   ├─ messages → current conversation history
  │   ├─ subscribe(event → void) → listen to events
  │   └─ dispose() → cleanup
  │
  └─ Extended via AgentSessionRuntime
      ├─ newSession() → fresh session
      ├─ switchSession(path) → change session file
      ├─ fork(entryId) → branch from message
      └─ dispose() → full cleanup
```

### 2.3 Integration into Electron Main Process

```typescript
// packages/desktop/src/process/services/employee1/agent-service.ts
import { createAgentSession, AgentSession } from "@earendil-works/pi-coding-agent"
import { getModel } from "@earendil-works/pi-ai"

export class Employee1AgentService {
  private session: AgentSession | null = null
  private subscriberCleanup: (() => void) | null = null

  async initialize(options: {
    model?: Model<any>
    tools?: string[]
    customTools?: ToolDefinition[]
    cwd?: string
    sessionDir?: string
  }) {
    const result = await createAgentSession({
      model: options.model ?? getModel("anthropic", "claude-sonnet-4-20250514"),
      tools: options.tools ?? ["read", "bash", "edit", "write"],
      customTools: options.customTools,
      cwd: options.cwd ?? process.cwd(),
      sessionManager: SessionManager.persisted(options.sessionDir),
    })
    this.session = result.session
    this.setupEventForwarding()
    return result
  }

  private setupEventForwarding() {
    this.subscriberCleanup = this.session!.subscribe((event) => {
      // Forward to IPC bridge → renderer
      bridge.emit("agent:event", event)
    })
  }

  async prompt(message: string, images?: ImageContent[]) {
    if (!this.session) throw new Error("Agent not initialized")
    await this.session.prompt(message, { images })
  }

  // ... other methods
}
```

## 3. Key Pi SDK Classes Used

| Class | Size | Purpose | Key Methods |
|-------|------|---------|-------------|
| `AgentSession` | 103 KB | Primary session interface | `prompt()`, `steer()`, `abort()`, `compact()`, `subscribe()` |
| `AgentSessionRuntime` | 14 KB | Session lifecycle manager | `newSession()`, `switchSession()`, `fork()`, `dispose()` |
| `Agent` (from agent-core) | 17 KB | Core agent loop | Constructor with config, state management |
| `ModelRegistry` | 33 KB | Model discovery + auth | `find()`, `hasConfiguredAuth()`, `getApiKeyAndHeaders()` |
| `SettingsManager` | 34 KB | Config management | `getDefaultProvider()`, `getDefaultModel()`, `getProviderRetrySettings()` |
| `SessionManager` | 44 KB | Session persistence | `buildSessionContext()`, `appendMessage()`, `getBranch()` |
| `ExtensionRunner` | integrated | Extension hooks | `emit()`, `hasHandlers()`, `getRegisteredCommands()` |
| `EventBus` | 0.8 KB | Event pub-sub | `publish()`, `subscribe()` |

### 3.1 Agent Loop (from `@earendil-works/pi-agent-core`)

```typescript
import { agentLoop, agentLoopContinue } from "@earendil-works/pi-agent-core"
```

The agent loop is the core reasoning cycle:

```
agentLoop(messages, context, config, signal, streamFn)
  → EventStream<AgentEvent, AgentMessage[]>

Events emitted:
  agent_start → turn_start → message_start → message_update
  → message_end → tool_execution_start → tool_execution_update
  → tool_execution_end → turn_end → (repeat if tool calls)
  → agent_end
```

Employee #1 wraps this loop inside `AgentSession.prompt()`, subscribing to events
and forwarding them through the IPC bridge for UI rendering.

## 4. Tool System

### 4.1 Built-in Tools

| Tool | Function | Requires |
|------|----------|----------|
| `read` | Read file contents (range-aware) | File system access |
| `write` | Write/Create files | File system access |
| `edit` | Search-and-replace edits | File system access |
| `bash` | Execute shell commands | Shell + sandbox |
| `grep` | Pattern search in files | File system access |
| `find` | File/directory listing | File system access |
| `ls` | List directory contents | File system access |

### 4.2 Employee #1 Custom Tools

Employee #1 registers additional tools beyond Pi's built-in set:

| Custom Tool | Function | Backend |
|-------------|----------|---------|
| `self_manage` | Read/write own config | Config DB |
| `skill_manage` | Install/remove skills | Skill Registry |
| `memory_query` | Query consolidated memory | Memory DB |
| `channel_send` | Send message to Telegram/Lark | Channel plugins |
| `mcp_discover` | Discover MCP server tools | MCP Client |
| `cron_schedule` | Create/modify cron jobs | Cron Scheduler |
| `web_search` | Search the web | Pi search + custom providers |

### 4.3 Tool Registration

```typescript
const employee1Tools = [
  defineTool({
    name: "self_manage",
    description: "Read or modify Employee #1's configuration",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["read", "update"] },
        key: { type: "string" },
        value: { type: "string" },
      },
    },
    execute: async (id, args) => {
      const config = await configService.get(args.key)
      if (args.action === "update") {
        await configService.set(args.key, JSON.parse(args.value))
        return { content: [{ type: "text", text: "Config updated" }] }
      }
      return { content: [{ type: "text", text: JSON.stringify(config) }] }
    },
  }),
  // ... more tools
]

const { session } = await createAgentSession({
  customTools: employee1Tools,
  // Tools available to the agent:
  tools: ["read", "bash", "edit", "write", "self_manage", "skill_manage"],
})
```

## 5. Multi-Provider LLM Pool

Employee #1 extends Pi's ModelRegistry with API key rotation:

```typescript
class Employee1ProviderPool {
  private registry: ModelRegistry
  private apiKeys: Map<string, string[]>

  constructor(config: ProviderConfig) {
    this.apiKeys = new Map(Object.entries(config.apiKeys))
    // e.g. {
    //   anthropic: ["sk-ant-...", "sk-ant-..."],
    //   openai: ["sk-proj-...", "sk-proj-..."],
    // }
  }

  getNextApiKey(provider: string): string | null {
    const keys = this.apiKeys.get(provider)
    if (!keys || keys.length === 0) return null
    // Round-robin rotation
    const key = keys[this.currentIndex(provider)]
    this.incrementIndex(provider)
    return key
  }

  async streamWithFailover(model: Model<any>, context: Context) {
    const maxRetries = 3
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const apiKey = this.getNextApiKey(model.provider)
        return await streamSimple(model, context, { apiKey })
      } catch (err) {
        if (attempt === maxRetries - 1) throw err
        // Try next provider
        model = this.findFallbackModel(model)
      }
    }
  }
}
```

## 6. Event Forwarding Architecture

```
              ┌───────────────┐
              │  Agent Core   │
              │  (Pi SDK)     │
              └──────┬────────┘
                     │ AgentEvent stream
                     │ (subscribe callback)
              ┌──────▼────────┐
              │ Event Router  │
              └──┬─────────┬──┘
                 │         │
        ┌────────▼──┐  ┌──▼────────┐
        │ IPC Bridge │  │ Orchestr. │
        │ → Renderer │  │ → Crew    │
        └────────────┘  └───────────┘
```

Event types forwarded to UI:

| Event | UI Rendering |
|-------|-------------|
| `message_start` | New AI message bubble |
| `message_update` | Streaming text update |
| `message_end` | Final message snapshot |
| `tool_execution_start` | Tool call indicator + spinner |
| `tool_execution_update` | Progress / partial output |
| `tool_execution_end` | Tool result display |
| `turn_start` | New turn divider |
| `turn_end` | Turn summary |
| `agent_start/end` | Agent status indicator |

## 7. State Persistence

Employee #1 reuses Pi's `SessionManager` which stores sessions as JSONL files,
but adds an additional SQLite layer for richer queries:

```
~/.employee1/
├── sessions/              # Pi JSONL session files
│   ├── abc123.jsonl
│   └── def456.jsonl
├── employee1.db           # SQLite (AionUi database)
│   ├── messages           # Full-text searchable message cache
│   ├── config             # Employee #1 settings
│   ├── skills             # Installed skills metadata
│   ├── memory             # Consolidated memory entries
│   └── experience         # Success/failure patterns
├── config.json            # Main configuration (AionUi format)
├── skills/                # Skill markdown/TS files
└── logs/                  # Performance and error logs
```

## 8. Pi SDK Reference Files

| File in Pi Project | Size | What Employee #1 Uses |
|--------------------|------|----------------------|
| `packages/coding-agent/src/core/agent-session.ts` | 103 KB | Primary session API |
| `packages/coding-agent/src/core/sdk.ts` | 14 KB | `createAgentSession()` factory |
| `packages/coding-agent/src/core/agent-session-runtime.ts` | 14 KB | Session lifecycle |
| `packages/agent/src/agent-loop.ts` | 19 KB | Core reason→tool loop (v0.76.0 refactored; also check `packages/coding-agent/src/core/agent-session.ts` for AgentSession.prompt wrapping the loop) |
| `packages/ai/src/providers/anthropic.ts` | 37 KB | Anthropic provider |
| `packages/ai/src/providers/openai-completions.ts` | 41 KB | OpenAI provider |
| `packages/ai/src/providers/openai-responses.ts` | 10 KB | OpenAI Responses API |
| `packages/ai/src/stream.ts` | 1.5 KB | Stream abstraction |
| `packages/coding-agent/src/core/tools/bash.ts` | 16 KB | Bash tool |
| `packages/coding-agent/src/core/tools/read.ts` | 16 KB | Read tool |
| `packages/coding-agent/src/core/tools/write.ts` | 10 KB | Write tool |
| `packages/coding-agent/src/core/tools/edit.ts` | 17 KB | Edit tool |
| `packages/coding-agent/src/core/model-registry.ts` | 33 KB | Model registry |
| `packages/coding-agent/src/core/auth-storage.ts` | 14 KB | Auth storage |
| `packages/coding-agent/src/core/extensions/index.ts` | varies | Extension system (29 event types, not 21) |
