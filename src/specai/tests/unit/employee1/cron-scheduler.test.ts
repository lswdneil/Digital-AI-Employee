/**
 * Employee1 CronScheduler — Unit Tests
 *
 * Tests the production CronScheduler with real intervals.
 * Bun's vitest doesn't support vi.advanceTimersByTimeAsync, so
 * we use very short intervals and real async timing.
 * Each test is self-contained with its own scheduler instance.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import type { CronTask } from '@process/services/employee1/channels/cron-scheduler';
import { CronScheduler } from '@process/services/employee1/channels/cron-scheduler';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('CronScheduler', () => {
  let scheduler: CronScheduler;

  beforeEach(() => {
    scheduler = new CronScheduler();
  });

  afterEach(() => {
    scheduler.stopAll();
  });

  describe('CRUD', () => {
    it('addTask and getTasks return the task', () => {
      const task: CronTask = { id: 't1', name: 'Test', task: 'echo hi', intervalMs: 1000, enabled: false };
      scheduler.addTask(task);
      const tasks = scheduler.getTasks();
      expect(tasks).toHaveLength(1);
      expect(tasks[0].id).toBe('t1');
    });

    it('getTask returns a single task by id', () => {
      const task: CronTask = { id: 't1', name: 'Test', task: 'echo hi', intervalMs: 1000, enabled: false };
      scheduler.addTask(task);
      expect(scheduler.getTask('t1')?.name).toBe('Test');
      expect(scheduler.getTask('nonexistent')).toBeUndefined();
    });

    it('removeTask removes the task', () => {
      scheduler.addTask({ id: 't1', name: 'Test', task: 'echo', intervalMs: 1000, enabled: false });
      scheduler.removeTask('t1');
      expect(scheduler.getTasks()).toHaveLength(0);
    });

    it('enable sets enabled flag', () => {
      scheduler.addTask({ id: 't1', name: 'Test', task: 'echo', intervalMs: 1000, enabled: false });
      scheduler.enable('t1');
      expect(scheduler.getTask('t1')?.enabled).toBe(true);
    });

    it('disable sets enabled flag to false and stops timer', () => {
      scheduler.addTask({ id: 't1', name: 'Test', task: 'echo', intervalMs: 1000, enabled: true });
      scheduler.onTask(vi.fn(async () => 'ok'));
      scheduler.startAll();
      expect(scheduler.hasActiveTimers()).toBe(true);
      scheduler.disable('t1');
      expect(scheduler.getTask('t1')?.enabled).toBe(false);
      expect(scheduler.hasActiveTimers()).toBe(false);
    });
  });

  describe('timer execution', () => {
    it('onTask handler is called on timer tick', async () => {
      const handler = vi.fn(async (_task: CronTask) => 'done');
      scheduler.onTask(handler);
      scheduler.addTask({ id: 't1', name: 'Test', task: 'echo', intervalMs: 20, enabled: true });
      scheduler.startAll();

      await sleep(30);
      expect(handler).toHaveBeenCalledOnce();
      expect(handler).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }));
    });

    it('handler is called repeatedly at interval', async () => {
      const handler = vi.fn(async (_task: CronTask) => 'done');
      scheduler.onTask(handler);
      scheduler.addTask({ id: 't1', name: 'Test', task: 'echo', intervalMs: 20, enabled: true });
      scheduler.startAll();

      await sleep(55);
      expect(handler.mock.calls.length).toBeGreaterThanOrEqual(2);
    });

    it('disabled tasks do not fire handler', async () => {
      const handler = vi.fn(async (_task: CronTask) => 'done');
      scheduler.onTask(handler);
      scheduler.addTask({ id: 't1', name: 'Test', task: 'echo', intervalMs: 20, enabled: false });
      scheduler.startAll();

      await sleep(50);
      expect(handler).not.toHaveBeenCalled();
    });

    it('multiple tasks each fire their own handler', async () => {
      const handler = vi.fn(async (_task: CronTask) => 'done');
      scheduler.onTask(handler);
      scheduler.addTask({ id: 'a', name: 'A', task: 'task-a', intervalMs: 20, enabled: true });
      scheduler.addTask({ id: 'b', name: 'B', task: 'task-b', intervalMs: 30, enabled: true });
      scheduler.startAll();

      await sleep(60);
      expect(handler.mock.calls.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('lifecycle', () => {
    it('startAll starts all enabled tasks', () => {
      const handler = vi.fn(async () => 'ok');
      scheduler.onTask(handler);
      scheduler.addTask({ id: 'a', name: 'A', task: 'a', intervalMs: 1000, enabled: true });
      scheduler.addTask({ id: 'b', name: 'B', task: 'b', intervalMs: 1000, enabled: false });

      scheduler.startAll();
      expect(scheduler.hasActiveTimers()).toBe(true);
    });

    it('stopAll stops all timers', () => {
      const handler = vi.fn(async () => 'ok');
      scheduler.onTask(handler);
      scheduler.addTask({ id: 'a', name: 'A', task: 'a', intervalMs: 1000, enabled: true });
      scheduler.startAll();
      expect(scheduler.hasActiveTimers()).toBe(true);

      scheduler.stopAll();
      expect(scheduler.hasActiveTimers()).toBe(false);
    });

    it('hasActiveTimers returns false when no tasks', () => {
      expect(scheduler.hasActiveTimers()).toBe(false);
    });

    it('task lastRun and lastResult are updated after execution', async () => {
      const handler = vi.fn(async (_task: CronTask) => 'result-ok');
      scheduler.onTask(handler);
      scheduler.addTask({ id: 't1', name: 'Test', task: 'echo', intervalMs: 20, enabled: true });
      scheduler.startAll();

      await sleep(30);
      const task = scheduler.getTask('t1');
      expect(task?.lastRun).toBeTruthy();
      expect(task?.lastResult).toBe('result-ok');
    });

    it('task lastError is set when handler throws', async () => {
      const handler = vi.fn(async () => { throw new Error('oops'); });
      scheduler.onTask(handler);
      scheduler.addTask({ id: 't1', name: 'Test', task: 'echo', intervalMs: 20, enabled: true });
      scheduler.startAll();

      await sleep(30);
      const task = scheduler.getTask('t1');
      expect(task?.lastError).toBe('oops');
    });
  });

  describe('schedule shapes (frontend ICronJob bridge)', () => {
    it('every schedule fires on the fixed interval', async () => {
      const handler = vi.fn(async (_task: CronTask) => 'ok');
      scheduler.onTask(handler);
      scheduler.addTask({ id: 't1', name: 'Every', task: 'run', enabled: true, schedule: { kind: 'every', everyMs: 20 } });
      scheduler.startAll();
      await sleep(30);
      expect(handler).toHaveBeenCalled();
      expect(scheduler.hasActiveTimers()).toBe(true);
    });

    it('cron schedule (croner) fires when the expression matches', async () => {
      const handler = vi.fn(async (_task: CronTask) => 'ok');
      scheduler.onTask(handler);
      // `* * * * * *` = every second (6-field croner pattern)
      scheduler.addTask({ id: 't1', name: 'Cron', task: 'run', enabled: true, schedule: { kind: 'cron', expr: '* * * * * *' } });
      scheduler.startAll();
      await sleep(1200);
      expect(handler).toHaveBeenCalled();
      expect(scheduler.hasActiveTimers()).toBe(true);
    });

    it('at schedule runs once near the target time then stops', async () => {
      const handler = vi.fn(async (_task: CronTask) => 'ok');
      scheduler.onTask(handler);
      scheduler.addTask({
        id: 't1', name: 'At', task: 'run', enabled: true,
        schedule: { kind: 'at', atMs: Date.now() + 30 },
      });
      scheduler.startAll();
      await sleep(80);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('invalid cron expression records lastError and does not crash', () => {
      const handler = vi.fn(async () => 'ok');
      scheduler.onTask(handler);
      scheduler.addTask({ id: 't1', name: 'Bad', task: 'run', enabled: true, schedule: { kind: 'cron', expr: 'not-a-cron' } });
      scheduler.startAll();
      expect(scheduler.getTask('t1')?.lastError).toContain('Invalid cron expression');
      expect(handler).not.toHaveBeenCalled();
    });

    it('task without schedule or interval is rejected', () => {
      scheduler.onTask(vi.fn(async () => 'ok'));
      scheduler.addTask({ id: 't1', name: 'NoInterval', task: 'run', enabled: true });
      scheduler.startAll();
      expect(scheduler.getTask('t1')?.lastError).toContain('no valid interval');
    });
  });
});
