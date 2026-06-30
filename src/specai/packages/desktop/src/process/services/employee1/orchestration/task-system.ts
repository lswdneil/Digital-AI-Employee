/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * TaskSystem — file-persisted DAG task graph.
 *
 * Each task is stored as a single JSON file under {baseDir}/tasks/task_{id}.json.
 * Dependencies are tracked via the `blockedBy` array. When a task is completed
 * its ID is removed from every other task's `blockedBy`, forming a DAG that
 * mirrors the Kahn algorithm topological sort in SequentialStrategy.
 *
 * @see learn-claude-code s07 — one JSON file per task
 */

import * as path from 'path';
import * as fs from 'fs';
import * as fsp from 'fs/promises';
import { getDataPath } from '@process/utils/utils';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TaskDef {
  id: number;
  subject: string;
  description: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  blockedBy: number[];
  owner: string;
  createdAt: number;
  updatedAt: number;
}

// ---------------------------------------------------------------------------
// TaskSystem
// ---------------------------------------------------------------------------

export class TaskSystem {
  private dir: string;
  private taskDir: string;

  constructor(baseDir?: string) {
    this.dir = baseDir ?? path.join(getDataPath(), 'employee1-tasks');
    this.taskDir = path.join(this.dir, 'tasks');
  }

  /** Ensure the tasks directory exists. */
  private ensureDir(): void {
    if (!fs.existsSync(this.taskDir)) {
      fs.mkdirSync(this.taskDir, { recursive: true });
    }
  }

  /** Full path to a single task file. */
  private taskPath(id: number): string {
    return path.join(this.taskDir, `task_${id}.json`);
  }

  /**
   * Compute the next available ID by scanning all existing task files
   * and taking max(id) + 1. Returns 1 when no tasks exist.
   */
  nextId(): number {
    this.ensureDir();
    let maxId = 0;
    try {
      const files = fs.readdirSync(this.taskDir);
      for (const file of files) {
        const match = file.match(/^task_(\d+)\.json$/);
        if (match) {
          const id = parseInt(match[1], 10);
          if (id > maxId) maxId = id;
        }
      }
    } catch {
      // Directory may not exist yet
    }
    return maxId + 1;
  }

  /**
   * Create a new task with an auto-generated ID.
   * Returns the newly created TaskDef.
   */
  create(subject: string, desc?: string, blockedBy?: number[]): TaskDef {
    this.ensureDir();
    const id = this.nextId();
    const now = Date.now();
    const task: TaskDef = {
      id,
      subject,
      description: desc ?? '',
      status: 'pending',
      blockedBy: blockedBy ?? [],
      owner: '',
      createdAt: now,
      updatedAt: now,
    };
    fs.writeFileSync(this.taskPath(id), JSON.stringify(task, null, 2), 'utf-8');
    return task;
  }

  /**
   * Read a single task by ID. Returns null if the task file does not exist.
   */
  get(id: number): TaskDef | null {
    const filePath = this.taskPath(id);
    try {
      if (!fs.existsSync(filePath)) return null;
      const content = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(content) as TaskDef;
    } catch {
      return null;
    }
  }

  /**
   * List all tasks. Returns an empty array if no tasks exist or the
   * tasks directory cannot be read. Tasks are sorted by ID ascending.
   */
  list(): TaskDef[] {
    this.ensureDir();
    const tasks: TaskDef[] = [];
    try {
      const files = fs.readdirSync(this.taskDir);
      for (const file of files) {
        const match = file.match(/^task_(\d+)\.json$/);
        if (!match) continue;
        try {
          const content = fs.readFileSync(path.join(this.taskDir, file), 'utf-8');
          tasks.push(JSON.parse(content) as TaskDef);
        } catch {
          // Skip malformed files
        }
      }
    } catch {
      // Directory may not exist yet
    }
    tasks.sort((a, b) => a.id - b.id);
    return tasks;
  }

  /**
   * Return all tasks that are pending AND have no uncompleted blockers.
   * A task is "ready" when: status === 'pending' and for every id in
   * blockedBy, the corresponding task has status === 'completed'.
   */
  listReady(): TaskDef[] {
    const all = this.list();
    const completed = new Set(all.filter((t) => t.status === 'completed').map((t) => t.id));
    return all.filter(
      (t) =>
        t.status === 'pending' &&
        t.blockedBy.every((depId) => completed.has(depId)),
    );
  }

  /**
   * Apply partial updates to an existing task. Returns the updated task,
   * or null if the task does not exist.
   */
  update(id: number, changes: Partial<TaskDef>): TaskDef | null {
    const task = this.get(id);
    if (!task) return null;

    const updated: TaskDef = {
      ...task,
      ...changes,
      id: task.id, // id is immutable
      createdAt: task.createdAt, // createdAt is immutable
      updatedAt: Date.now(),
    };
    fs.writeFileSync(this.taskPath(id), JSON.stringify(updated, null, 2), 'utf-8');
    return updated;
  }

  /**
   * Mark a task as completed and remove its ID from the blockedBy array
   * of every other task. Returns true if the task existed and was
   * completed, false if the task was not found.
   */
  complete(id: number): boolean {
    const task = this.get(id);
    if (!task) return false;
    if (task.status === 'completed') return true; // Idempotent

    // Mark the task completed
    this.update(id, { status: 'completed' });

    // Remove id from all other tasks' blockedBy arrays
    this.onComplete(id);

    return true;
  }

  /**
   * Delete a task file from disk. Returns true if the file was removed,
   * false if the task did not exist.
   */
  delete(id: number): boolean {
    const filePath = this.taskPath(id);
    try {
      if (!fs.existsSync(filePath)) return false;
      fs.unlinkSync(filePath);
      return true;
    } catch {
      return false;
    }
  }

  // -----------------------------------------------------------------------
  // Internal — dependency management
  // -----------------------------------------------------------------------

  /**
   * Called after a task is completed. Iterates all pending tasks and
   * removes `completedId` from their blockedBy arrays, effectively
   * unblocking dependents one edge at a time.
   */
  private onComplete(completedId: number): void {
    const all = this.list();
    for (const task of all) {
      if (task.id === completedId) continue;
      if (task.status === 'completed') continue;
      if (!task.blockedBy.includes(completedId)) continue;

      const filtered = task.blockedBy.filter((depId) => depId !== completedId);
      if (filtered.length !== task.blockedBy.length) {
        this.update(task.id, { blockedBy: filtered });
      }
    }
  }
}
