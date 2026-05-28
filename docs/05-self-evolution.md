# 05 — Self-Evolution & Learning

**Version**: 0.1.0  
**Preceding**: Orchestration → Remote Access  
**Reference Projects**: `refer/nanobot/nanobot/agent/memory.py`, `refer/crewAI/lib/crewai/src/crewai/skills/`

---

## 1. Design Principle

> Employee #1 must be able to improve itself. Not through manual updates,
> but through the same agent loop it uses to write code: it can inspect its
> own configuration, install new skills, consolidate experiences, and
> discover new tools — all autonomously.

## 2. Skill System

Skills are the primary mechanism for Employee #1 to gain new capabilities.

### 2.1 Skill Format

```typescript
// Skills can be either TypeScript (.ts) or Markdown (.md):

// skills/web-researcher.ts
export const skill: Skill = {
  name: 'web-researcher',
  version: '1.0.0',
  description: 'Advanced web research with multiple search engines',
  tools: [
    defineTool({
      name: 'deep_search',
      description: 'Perform comprehensive web search across multiple engines',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string' } },
      },
      execute: async (id, args) => {
        const results = await Promise.all([
          searchTavily(args.query),
          searchSerper(args.query),
          searchBrave(args.query),
        ])
        return { content: [{ type: 'text', text: mergeResults(results) }] }
      },
    }),
  ],
  hooks: {
    onAgentStart: async (context) => { /* ... */ },
    onToolCall: async (call, context) => { /* ... */ },
  },
}
```

### 2.2 Skill Lifecycle

```
Install (HTTP/Git/file) → Validate (schema check) → Register (SkillRegistry)
  → Available to agent via /skill command or auto-discovery
  → Update (re-install with new version)
  → Remove (unregister tools + hooks)
```

### 2.3 Skill Sources

| Source | URL Format | Method |
|--------|-----------|--------|
| GitHub | `gh:user/repo/path/to/skill` | `git clone` |
| npm | `npm:@scope/employee1-skill-*` | `npm install` |
| HTTP | `https://skills.example.com/skill.ts` | `fetch` |
| Local file | `file:///path/to/skill.ts` | `read` |
| Self-created | Agent writes `.ts` to skills dir | `write` tool |

### 2.4 Self-Creation of Skills

Employee #1 can create its own skills:

```
User: "I need you to be able to query our internal API"
Agent: (thinks) "This requires a custom tool"
  → (reads) existing skills/ for pattern reference
  → (writes) skills/internal-api.ts
  → (installs) skill-registry.register(newSkill)
  → (tests) "I can now query the internal API. Let me try... (tool call) → works."
  → "Done. I've created an 'internal_api_query' tool and installed it. 
     It's available for future use."
```

## 3. Memory Consolidation (Dream Cycle)

Based on Nanobot's Dream memory system (`nanobot/agent/memory.py`).

### 3.1 Architecture

```
Short-term (active session)
  │ auto-compact on context overflow
  ▼
Medium-term (recent sessions, full detail)
  │ Dream cycle: every N hours or idle time
  ▼
Long-term (consolidated summaries → embedding DB)
```

### 3.2 Dream Process

```typescript
class MemoryConsolidation {
  private db: SQLiteDatabase
  private intervalMs: number

  async consolidate(): Promise<void> {
    // 1. Collect recent sessions (since last consolidation)
    const sessions = await this.getRecentSessions()

    // 2. Use Employee #1 itself to summarize each session
    for (const session of sessions) {
      const summary = await this.agent.summarize(session.messages)
      await this.db.insert('memory', {
        type: 'consolidated',
        content: summary,
        timestamp: Date.now(),
        sourceSession: session.id,
        embedding: await this.embed(summary),
      })
    }

    // 3. Cross-reference: link related memories
    await this.linkRelatedMemories()

    // 4. Prune: remove very old low-utility memories
    await this.pruneStaleMemories()
  }

  async recall(query: string, limit = 5): Promise<Memory[]> {
    const embedding = await this.embed(query)
    return this.db.similaritySearch('memory', embedding, limit)
  }
}
```

## 4. MCP Client for Tool Discovery

Employee #1 uses Pi's MCP client patterns to discover external tools:

```typescript
class MCPDiscoveryService {
  private mcpClient: McpClient

  async discoverServers(): Promise<McpServer[]> {
    // Check common locations:
    // - ~/.employee1/mcp-servers.json (config)
    // - MCP servers installed via npm/uvx
    const servers = await this.findMcpServers()

    for (const server of servers) {
      const tools = await this.mcpClient.listTools(server)
      // Register discovered tools as custom tools
      for (const tool of tools) {
        this.registerMcpTool(server, tool)
      }
    }

    return servers
  }
}
```

## 5. Performance Monitor

```typescript
interface PerformanceRecord {
  timestamp: number
  eventType: 'prompt' | 'tool_call' | 'llm_request'
  duration: number           // ms
  tokensIn?: number
  tokensOut?: number
  model?: string
  provider?: string
  success: boolean
  error?: string
}

class PerformanceMonitor {
  async record(entry: PerformanceRecord): Promise<void> {
    await this.db.insert('performance', entry)
  }

  async getStats(timeRange: { from: number; to: number }): Promise<Stats> {
    // Token usage by provider
    // Average latency by model
    // Error rate over time
    // Most used tools
    // Cost estimation
  }
}
```

## 6. Experience Database

```typescript
interface Experience {
  id: string
  taskType: string         // e.g. 'refactor', 'debug', 'write'
  context: string          // What was the situation
  approach: string         // What Employee #1 did
  outcome: 'success' | 'failure'
  lessons: string[]        // What it learned
  toolPatterns: string[]   // Sequence of tools used
  timestamp: number
}

class ExperienceDB {
  async record(experience: Experience): Promise<void> { /* ... */ }

  async retrieve(taskType: string, context: string): Promise<Experience | null> {
    // Semantic search for most relevant past experience
    const embedding = await this.embed(`${taskType}: ${context}`)
    return this.db.similaritySearch('experiences', embedding, 1)[0]
  }
}
```
