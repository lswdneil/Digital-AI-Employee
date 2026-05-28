# 04 — Multi-Agent Orchestration (Legacy — Superseded)

> ⚠️ **This document is superseded by `docs/09-orchestration-design.md` (v0.2.0).**
> 
> 原始设计基于 CrewAI patterns → TypeScript reimplementation。
> 经过对 learn-claude-code (Claude Code 团队模式) 的深入分析后，
> 我们改用 **文件收件箱 + daemon 线程 + 协议握手** 的实战模式。
> 
> 详见: [09 — Orchestration Engine Design](09-orchestration-design.md)

**Version**: 0.1.0 (Deprecated)

---

## 1. Design Principle

> Employee #1's orchestration layer does NOT import CrewAI (Python).
> Instead, it reimplements the **CrewAI mental model** as a lightweight TypeScript
> library (~5-8 KB), sharing the same LLM pool and process space as the Agent Core.
> Each "sub-agent" is just a Pi AgentSession with a different system prompt and tool set.

## 2. Why Not Embedded CrewAI Directly?

| Concern | Direct Python CrewAI | TypeScript Reimplementation |
|---------|---------------------|---------------------------|
| Process overhead | Subprocess or separate runtime | **In-process** — zero overhead |
| LLM sharing | Separate API keys/configs | **Shared** — same pool, same keys |
| State sharing | Serialization bridge needed | **Direct memory** — no serialization |
| Latency | IPC/network round trip | **Function call** — microseconds |
| Dependencies | Full Python + pip install | **Zero deps** — just TypeScript |
| Agility | Tied to CrewAI release cycle | **Our code** — change anytime |

## 3. Core Model (TypeScript)

### 3.1 Crew

```typescript
// src/orchestration/crew-engine.ts

interface CrewRole {
  name: string
  role: string         // System prompt role description
  goal: string         // What this agent should achieve
  backstory?: string   // Optional context
  tools: string[]      // Tool names to enable
  allowDelegation?: boolean  // Can delegate to other agents
}

interface CrewTask {
  id: string
  description: string        // What to do
  expectedOutput: string     // Format specification
  agent: string              // Assigned role name
  context?: string[]         // Task IDs whose output is input
  asyncExecution?: boolean   // Run in parallel?
  humanApproval?: boolean    // Requires manual approval?
}

class Crew {
  private roles: Map<string, CrewRole>
  private tasks: CrewTask[]
  private sessionPool: SubAgentPool

  constructor(config: {
    roles: CrewRole[]
    tasks: CrewTask[]
    process: 'sequential' | 'hierarchical'
  }) {
    // ...
  }

  async kickoff(): Promise<CrewOutput> {
    // Execute tasks according to process type
    if (this.process === 'sequential') {
      return this.executeSequential()
    }
    return this.executeHierarchical()
  }
}
```

### 3.2 SubAgent Pool

```typescript
// src/orchestration/sub-agent-pool.ts

class SubAgentPool {
  private sessions: Map<string, AgentSession>
  private modelConfig: ModelConfig

  async acquireAgent(role: CrewRole): Promise<AgentSession> {
    // Create a lightweight AgentSession for a sub-agent
    const session = await createAgentSession({
      model: this.modelConfig.model,
      tools: role.tools,
      // Different system prompt per role
      systemPrompt: this.buildRolePrompt(role),
      // In-memory session — no SQLite persistence for sub-agents
      sessionManager: SessionManager.inMemory(),
    })
    this.sessions.set(role.name, session)
    return session
  }

  async releaseAgent(roleName: string): Promise<void> {
    const session = this.sessions.get(roleName)
    if (session) {
      await session.dispose()
      this.sessions.delete(roleName)
    }
  }

  private buildRolePrompt(role: CrewRole): string {
    return `You are ${role.name}.
Role: ${role.role}
Goal: ${role.goal}
${role.backstory ? `Background: ${role.backstory}` : ''}

You have access to the following tools: ${role.tools.join(', ')}

IMPORTANT: Respond concisely and complete your assigned task.`
  }
}
```

### 3.3 Flow Engine

```typescript
// src/orchestration/flow-engine.ts

class FlowEngine {
  private methods: Map<string, FlowMethod>
  private edges: FlowEdge[]

  @start()
  async analyze(): Promise<AnalysisResult> { /* ... */ }

  @listen('analyze')
  async implement(analysis: AnalysisResult): Promise<Implementation> { /* ... */ }

  @router('implement')
  async review(impl: Implementation): Promise<'approved' | 'rejected'> {
    // Routes: 'approved' → merge, 'rejected' → rework
  }

  @listen('review', 'approved')
  async merge(impl: Implementation): Promise<void> { /* ... */ }

  @listen('review', 'rejected')
  async rework(feedback: string): Promise<void> { /* ... */ }
}

// Decorator implementations:
function start() {
  return (target: any, key: string, descriptor: PropertyDescriptor) => {
    FlowEngine.registerStart(target.constructor, key)
  }
}

function listen(...deps: string[]) {
  return (target: any, key: string, descriptor: PropertyDescriptor) => {
    FlowEngine.registerListener(target.constructor, key, deps)
  }
}

function router(method: string) {
  return (target: any, key: string, descriptor: PropertyDescriptor) => {
    FlowEngine.registerRouter(target.constructor, key, method)
  }
}
```

### 3.4 Context Router

```typescript
// src/orchestration/context-router.ts

class ContextRouter {
  private taskOutputs: Map<string, TaskOutput>

  async routeTask(task: CrewTask, previousOutputs: TaskOutput[]): Promise<void> {
    // Gather context from referenced tasks
    const contextOutputs = task.context?.map(id => this.taskOutputs.get(id)) ?? []

    // Inject context into sub-agent's initial message
    const contextMessage = contextOutputs
      .map(o => `[Context from ${o.taskId}]:\n${o.content}`)
      .join('\n\n---\n\n')

    // Send to assigned sub-agent
    const result = await this.executeWithContext(task, contextMessage)
    this.taskOutputs.set(task.id, result)
  }
}
```

### 3.5 Approval Gate

```typescript
// src/orchestration/approval-gate.ts

class ApprovalGate {
  async requestApproval(
    task: CrewTask,
    proposedAction: string,
  ): Promise<'approved' | 'rejected' | 'modified'> {
    // For desktop: show approval dialog via IPC
    const response = await bridge.emit('approval:request', {
      task: task.description,
      action: proposedAction,
      toolCall: task.humanApproval ? task.agent : undefined,
    })

    // For remote: send approval request via channel
    if (!response) {
      await channelManager.send(`
        ⚠️ Approval Required
        Task: ${task.description}
        Action: ${proposedAction}
        Reply 'approve' or 'reject'
      `)
      return await this.waitForRemoteResponse(task.id)
    }

    return response
  }
}
```

## 4. Example: Employee #1 Using Orchestration

```typescript
// User asks: "Refactor the auth module"
// Employee #1 analyzes: "This needs analysis → implementation → testing"
// Then it creates a Crew:

const crew = new Crew({
  process: 'sequential',
  roles: [
    {
      name: 'dependency_analyzer',
      role: 'Senior Code Analyst',
      goal: 'Analyze the auth module dependencies and identify all files that need changes',
      tools: ['find', 'grep', 'read'],
    },
    {
      name: 'implementer',
      role: 'Senior Software Engineer',
      goal: 'Implement the refactoring changes based on the analysis',
      tools: ['read', 'write', 'edit'],
    },
    {
      name: 'test_runner',
      role: 'QA Engineer',
      goal: 'Run existing tests and verify the refactoring didn\'t break anything',
      tools: ['bash', 'read'],
    },
  ],
  tasks: [
    {
      id: 'analyze',
      description: 'Analyze src/auth/ directory structure and dependencies',
      expectedOutput: 'List of files and their relationships',
      agent: 'dependency_analyzer',
    },
    {
      id: 'implement',
      description: 'Refactor auth module following the analysis plan',
      expectedOutput: 'Modified files with changes',
      agent: 'implementer',
      context: ['analyze'],
    },
    {
      id: 'test',
      description: 'Run npm test and report results',
      expectedOutput: 'Test results summary',
      agent: 'test_runner',
      context: ['implement'],
    },
  ],
})

const result = await crew.kickoff()
// result = {
//   tasks: {
//     analyze: { output: "Found 12 files...", success: true },
//     implement: { output: "Modified 5 files...", success: true },
//     test: { output: "All 47 tests passed", success: true },
//   }
// }
```

## 5. CrewAI Reference Patterns Used

| CrewAI Concept | Employee #1 Implementation | Reference File |
|---------------|---------------------------|----------------|
| `Crew(kickoff)` | `Crew.kickoff()` | `crewAI/lib/crewai/src/crewai/crew.py` (91 KB) |
| `Agent(role, goal, tools)` | `CrewRole` + `SubAgentPool` | `crewAI/lib/crewai/src/crewai/agent/core.py` (73 KB) |
| `Task(description, agent, context)` | `CrewTask` | `crewAI/lib/crewai/src/crewai/task.py` (58 KB) |
| `Flow(@start, @listen, @router)` | `FlowEngine` decorators | `crewAI/lib/crewai/src/crewai/flow/flow.py` (152 KB) |
| `Process.sequential/hierarchical` | Crew process types | `crewAI/lib/crewai/src/crewai/process.py` |
| `context=[task_output]` | `ContextRouter` | `crewAI/lib/crewai/src/crewai/task.py:Task.context` |
| `human_input=True` | `ApprovalGate` | `crewAI/lib/crewai/src/crewai/agent/core.py` |
| `CrewOutput` | `CrewOutput` | `crewAI/lib/crewai/src/crewai/crews/crew_output.py` |
