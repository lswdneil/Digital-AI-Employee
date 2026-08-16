/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * CronScheduler — light-weight task scheduler for Employee #1.
 *
 * Supports three schedule shapes mirroring the frontend ICronJob.schedule:
 *   - { kind: 'every', everyMs }  → fixed-interval (setInterval)
 *   - { kind: 'cron', expr, tz? } → cron expression (croner)
 *   - { kind: 'at', atMs }        → one-shot at a timestamp (setTimeout)
 * Backward compatible: a task with a bare `intervalMs` still works as a
 * fixed-interval schedule.
 *
 * All state is in-memory; persistence lives in the owning route layer.
 */

import { Cron } from 'croner';

export type CronSchedule =
  | { kind: 'every'; everyMs: number; description?: string }
  | { kind: 'cron'; expr: string; tz?: string; description?: string }
  | { kind: 'at'; atMs: number; description?: string };

export interface CronTask {
  id: string
  name: string
  task: string
  /** Backward-compatible fixed interval (ms). Prefer `schedule.kind==='every'`. */
  intervalMs?: number
  schedule?: CronSchedule
  enabled: boolean
  lastRun?: string  // ISO timestamp
  lastResult?: string
  lastError?: string
  /** Optional callback fired after each run so the owning layer can persist state. */
  onRun?: (task: CronTask, outcome: { ok: boolean; result?: string; error?: string }) => void
}

export type CronTaskHandler = (task: CronTask) => Promise<string>

export class CronScheduler {
  private tasks: Map<string, CronTask> = new Map()
  private timers: Map<string, ReturnType<typeof setInterval>> = new Map()
  private oneShots: Map<string, ReturnType<typeof setTimeout>> = new Map()
  private cronJobs: Map<string, Cron> = new Map()
  private handler: CronTaskHandler | null = null

  /** Register the handler that executes each cron task. */
  onTask(handler: CronTaskHandler): void {
    this.handler = handler
  }

  /** Add or update a cron task. */
  addTask(task: CronTask): void {
    this.stopTimer(task.id) // Drop any prior timer for this id
    this.tasks.set(task.id, task)
    if (task.enabled && this.handler) {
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
      if (task.enabled && this.handler) {
        this.startTimer(task)
      }
    }
  }

  /** Stop all timers. */
  stopAll(): void {
    for (const [id] of this.timers) this.stopTimer(id)
  }

  /** Check if scheduler has any running timers. */
  hasActiveTimers(): boolean {
    return this.timers.size > 0 || this.oneShots.size > 0 || this.cronJobs.size > 0
  }

  // ---------------------------------------------------------------------------
  // Internal
  // ---------------------------------------------------------------------------

  private startTimer(task: CronTask): void {
    this.stopTimer(task.id) // Prevent duplicate timers

    const schedule = task.schedule
    if (schedule?.kind === 'cron') {
      // Cron expression via croner — 6-field patterns accepted (sec min hour dom mon dow).
      try {
        const cron = new Cron(
          schedule.expr,
          schedule.tz ? { timezone: schedule.tz } : undefined,
          () => { void this.runTask(task) },
        )
        this.cronJobs.set(task.id, cron)
      } catch (err: any) {
        task.lastError = `Invalid cron expression: ${err.message}`
        console.warn(`[CronScheduler] Task "${task.name}" cron parse failed:`, err.message)
      }
      return
    }

    if (schedule?.kind === 'at') {
      const delay = Math.max(0, schedule.atMs - Date.now())
      const timeout = setTimeout(() => {
        this.oneShots.delete(task.id)
        void this.runTask(task)
      }, delay)
      this.oneShots.set(task.id, timeout)
      return
    }

    // Fixed interval: schedule.kind==='every' or legacy bare intervalMs
    const everyMs = schedule?.kind === 'every' ? schedule.everyMs : task.intervalMs
    if (everyMs === undefined || everyMs <= 0) {
      task.lastError = 'Task has no valid interval'
      return
    }
    const interval = setInterval(() => { void this.runTask(task) }, everyMs)
    this.timers.set(task.id, interval)
  }

  private async runTask(task: CronTask): Promise<void> {
    if (!this.handler) return
    task.lastRun = new Date().toISOString()
    try {
      const result = await this.handler(task)
      task.lastResult = result
      task.lastError = undefined
      task.onRun?.(task, { ok: true, result })
    } catch (err: any) {
      task.lastError = err.message
      console.warn(`[CronScheduler] Task "${task.name}" failed:`, err.message)
      task.onRun?.(task, { ok: false, error: err.message })
    }
  }

  private stopTimer(id: string): void {
    const interval = this.timers.get(id)
    if (interval) {
      clearInterval(interval)
      this.timers.delete(id)
    }
    const oneShot = this.oneShots.get(id)
    if (oneShot) {
      clearTimeout(oneShot)
      this.oneShots.delete(id)
    }
    const cron = this.cronJobs.get(id)
    if (cron) {
      try { cron.stop() } catch { /* ignore */ }
      this.cronJobs.delete(id)
    }
  }
}
