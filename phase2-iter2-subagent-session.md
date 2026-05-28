## Phase 2 Iteration 2: SubAgentSession — Pi SDK 子 Agent 包装器

CREATE: `packages/desktop/src/process/services/employee1/orchestration/sub-agent-session.ts`

包装 Pi SDK 的 AgentSession 作为子 Agent。子 Agent 拥有独立的 messages[]、受限的工具集、自己的 system prompt。跑完后只返回文本结论。

### Data Types

```typescript
import { createAgentSession, AgentSession } from '@earendil-works/pi-coding-agent'
import type { Model } from '@earendil-works/pi-ai'
import { MessageBus } from './message-bus'

export interface SubAgentConfig {
  name: string
  role: string         // 角色描述（用于 system prompt）
  goal: string         // 目标描述（用于 system prompt）
  tools: string[]      // 工具名列表: 'read', 'write', 'edit', 'bash', 'grep'...
  model: Model<any>
  bus: MessageBus
  maxTurns?: number    // 默认 10
}
```

### SubAgentSession Class

```typescript
export class SubAgentSession {
  private session: AgentSession | null = null
  private config: SubAgentConfig

  constructor(config: SubAgentConfig) {
    this.config = config
  }

  // 执行单次任务，返回文本摘要
  async execute(task: string, context?: string): Promise<string> {
    // 1. 构建 system prompt
    //    "You are {name}, a {role}. Goal: {goal}."
    //    "When done, summarize your findings concisely."
    //    "You have tools: {tools}"
    //    "IMPORTANT: Do not ask questions — just do the task and report."
    
    // 2. 构建初始消息
    //    如果有 context，加在 task 前面
    
    // 3. 创建 AgentSession
    //    createAgentSession({
    //      model: this.config.model,
    //      tools: this.config.tools,
    //      cwd: process.cwd(),
    //    })
    
    // 4. 调用 session.prompt(initialMessage)
    
    // 5. 等待完成
    
    // 6. 从 session.messages 中提取最后的文本内容
    
    // 7. 发送 result 到 MessageBus
    //    this.config.bus.send({
    //      from: this.config.name,
    //      to: 'lead',
    //      type: 'result',
    //      content: summary,
    //    })
    
    // 8. return summary
  }

  // 清理
  async stop(): Promise<void> {
    if (this.session) {
      this.session.dispose()
      this.session = null
    }
  }
}
```

### Implementation Notes

1. **System prompt**: Build from role + goal. Be explicit about behavior: "Do not ask questions, just do the task and report results concisely."

2. **Tools**: Map string tool names to Pi SDK tool creation functions:
   - 'read' → createReadTool(...)
   - 'write' → createWriteTool(...)  
   - 'edit' → createEditTool(...)
   - 'bash' → createBashTool(...)
   - 'grep' → use createGrepToolDefinition(...)
   - 'find' → use createFindToolDefinition(...)
   - 'ls' → use createLsToolDefinition(...)

   All available from `@earendil-works/pi-coding-agent`.

   IMPORTANT: Don't include `task` tool — sub-agents should NOT be able to spawn sub-sub-agents (no recursion).

3. **AgentSession creation**: Use `createAgentSession` from the Pi SDK:
   ```typescript
   const result = await createAgentSession({
     model: this.config.model,
     tools: this.config.tools,
     cwd: process.cwd(),
   })
   ```

4. **Error handling**: If the session fails to create or prompt throws, catch the error and return a meaningful error message.

5. **session.messages**: The AgentSession has a `messages` getter that returns the conversation history. Extract the last assistant message content as the result.

### File Location
```
packages/desktop/src/process/services/employee1/orchestration/
  ├── message-bus.ts          ← 已有 (Iteration 1)
  └── sub-agent-session.ts    ← CREATE (Iteration 2)
```

### Verification
```
cd src/AionUi && bunx tsc --noEmit
```
Must pass with zero errors.

### Files to create
1. CREATE `packages/desktop/src/process/services/employee1/orchestration/sub-agent-session.ts`
