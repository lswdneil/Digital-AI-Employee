## Phase 2 Iteration 4: ParallelStrategy + ReviewStrategy

MODIFY: `packages/desktop/src/process/services/employee1/orchestration/team-strategy.ts`

Add two more strategy implementations to the existing file.

### ParallelStrategy

```typescript
export class ParallelStrategy implements TeamStrategy {
  readonly name = 'parallel'
  readonly description = 'Execute all agents simultaneously, collect all results'

  canHandle(task: string): boolean {
    // Match tasks that are independent and can be parallelized
    return /搜索|收集|分析所有|scan|collect|audit|analyze all|review all|check all|inspect all/i.test(task)
  }

  async execute(agents, bus, createSubAgent): Promise<StrategyResult[]> {
    // 1. Start all agents simultaneously (Promise.allSettled — one failure don't stop others)
    // 2. For each agent, create SubAgentSession, call execute()
    // 3. Wait for ALL to complete
    // 4. Collect results from bus (collectResult helper with agent name filtering)
    // 5. Return all results
  }
}
```

### ReviewStrategy

```typescript
export class ReviewStrategy implements TeamStrategy {
  readonly name = 'review'
  readonly description = 'Implementer does work → Reviewer checks → cycle until approved or max retries'

  private maxRetries = 3

  canHandle(task: string): boolean {
    // Match tasks that need quality control
    return /审查|review|approve|quality|规范|check|verify|validate|审计/i.test(task)
  }

  async execute(agents, bus, createSubAgent): Promise<StrategyResult[]> {
    // agents[0] = implementer, agents[1] = reviewer
    // 1. Loop up to maxRetries:
    //    a. Implementer executes the task
    //    b. Reviewer reviews the result (goal set to "review and decide pass/fail")
    //    c. If reviewer says PASSED → return implementer's result
    //    d. If FAILED → update implementer's task with review feedback, retry
    // 2. If all retries exhausted, return "Review failed after max attempts"
  }
}
```

### Implementation Details

1. Use a shared helper `collectResult` but with agent name filtering — only collect messages from the specific agent.

2. For ReviewStrategy, the reviewer's execute() should use a different goal: "Review the following and decide if it's adequate. Respond with PASSED: <reason> or FAILED: <reason_for_revision>"

3. For ParallelStrategy, use `Promise.allSettled` not `Promise.all` to ensure one agent's failure doesn't cancel others.

4. Import both new strategies in addition to the existing ones:
```typescript
export { SequentialStrategy, ParallelStrategy, ReviewStrategy }
```

### File Location
```
packages/desktop/src/process/services/employee1/orchestration/team-strategy.ts  ← MODIFY
```

### Verification
```
cd src/AionUi && bunx tsc --noEmit
```
Must pass with zero errors.
