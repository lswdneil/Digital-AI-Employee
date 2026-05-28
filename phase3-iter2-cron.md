## Phase 3 Iteration 2: Cron 调度器

CREATE `packages/desktop/src/process/services/employee1/channels/cron-scheduler.ts` — 轻量级定时任务调度器

---

### `channels/cron-scheduler.ts`

A lightweight cron-like scheduler that runs team tasks on a schedule. No external deps — uses `setTimeout` intervals.

```typescript
/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * CronScheduler — light-weight task scheduler for Employee #1.
 *
 * Runs team orchestration tasks on configurable intervals.
 * Expressed as "every N seconds/minutes/hours" rather than full cron expressions
 * for simplicity. All state is in-memory; persisted via JSON config file.
 */

export interface CronTask {
  id: string
  name: string
  task: string
  intervalMs: number
  enabled: boolean
  lastRun?: string  // ISO timestamp
  lastResult?: string
  lastError?: string
}

export type CronTaskHandler = (task: CronTask) => Promise<string>

export class CronScheduler {
  private tasks: Map<string, CronTask> = new Map()
  private timers: Map<string, ReturnType<typeof setInterval>> = new Map()
  private handler: CronTaskHandler | null = null

  /** Register the handler that executes each cron task. */
  onTask(handler: CronTaskHandler): void {
    this.handler = handler
  }

  /** Add or update a cron task. */
  addTask(task: CronTask): void {
    this.tasks.set(task.id, task)
    if (task.enabled) {
      this.startTimer(task)
    }
  }

  /** Remove a cron task by ID. */
  removeTask(id: string): void {
    this.stopTimer(id)
    this.tasks.delete(id)
  }

  /** Enable a cron task (start its timer). */
  enable(id: string): void {
    const task = this.tasks.get(id)
    if (!task) return
    task.enabled = true
    this.startTimer(task)
  }

  /** Disable a cron task (stop its timer). */
  disable(id: string): void {
    this.stopTimer(id)
    const task = this.tasks.get(id)
    if (task) task.enabled = false
  }

  /** Get all cron tasks. */
  getTasks(): CronTask[] {
    return Array.from(this.tasks.values())
  }

  /** Get a cron task by ID. */
  getTask(id: string): CronTask | undefined {
    return this.tasks.get(id)
  }

  /** Start all enabled tasks. */
  startAll(): void {
    for (const [, task] of this.tasks) {
      if (task.enabled) {
        this.startTimer(task)
      }
    }
  }

  /** Stop all timers. */
  stopAll(): void {
    for (const [id] of this.timers) {
      this.stopTimer(id)
    }
  }

  /** Check if scheduler has any running timers. */
  hasActiveTimers(): boolean {
    return this.timers.size > 0
  }

  // ---------------------------------------------------------------------------
  // Internal
  // ---------------------------------------------------------------------------

  private startTimer(task: CronTask): void {
    this.stopTimer(task.id) // Prevent duplicate timers

    const interval = setInterval(async () => {
      if (!this.handler) return

      task.lastRun = new Date().toISOString()
      try {
        const result = await this.handler(task)
        task.lastResult = result
        task.lastError = undefined
      } catch (err: any) {
        task.lastError = err.message
        console.warn(`[CronScheduler] Task "${task.name}" failed:`, err.message)
      }
    }, task.intervalMs)

    this.timers.set(task.id, interval)
  }

  private stopTimer(id: string): void {
    const existing = this.timers.get(id)
    if (existing) {
      clearInterval(existing)
      this.timers.delete(id)
    }
  }
}
```

### `agent-service.ts` — 添加 CronScheduler

Add import:
```typescript
import { CronScheduler } from './channels/cron-scheduler'
```

Add field after `channelManager`:
```typescript
cronScheduler: CronScheduler = new CronScheduler()
```

Add method after `initChannels()`:
```typescript
  /** Initialize cron scheduler. */
  initCronScheduler(): void {
    this.cronScheduler.onTask(async (task) => {
      return await this.executeTeamTask(task.task)
    })
    this.cronScheduler.startAll()
  }
```

### Files to create/modify:
CREATE: `packages/desktop/src/process/services/employee1/channels/cron-scheduler.ts`
MODIFY: `packages/desktop/src/process/services/employee1/agent-service.ts`

### Verification
```
cd src/AionUi && bunx tsc --noEmit
```
Must pass with zero errors.
