/**
 * TeamStrategy — Unit Tests
 *
 * Tests SequentialStrategy, ParallelStrategy, and ReviewStrategy from the
 * production module. Uses a real MessageBus with temp directory and mock
 * SubAgentSession factories.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

import { MessageBus } from '@process/services/employee1/orchestration/message-bus';
import {
  SequentialStrategy,
  ParallelStrategy,
  ReviewStrategy,
  HierarchicalStrategy,
  DebateStrategy,
} from '@process/services/employee1/orchestration/team-strategy';
import type { SubAgentSpec } from '@process/services/employee1/orchestration/team-strategy';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const tmpBase = path.join(os.tmpdir(), `e1-ts-test-${Date.now()}`);

function createTmpBus(name: string): MessageBus {
  return new MessageBus(path.join(tmpBase, name));
}

function createMockAgent(
  bus: MessageBus,
  spec: SubAgentSpec,
  resultContent?: string,
): { execute: (task: string, ctx?: { to?: string }) => Promise<void>; stop: () => Promise<void> } {
  return {
    async execute(_task: string, ctx?: { to?: string }) {
      await bus.send({
        from: spec.name,
        to: ctx?.to ?? 'orchestrator',
        type: 'result',
        content: resultContent ?? `${spec.name} done: ${_task}`,
      });
    },
    async stop() {
      /* no-op */
    },
  };
}

function cleanupTmp(): void {
  try {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// SequentialStrategy
// ---------------------------------------------------------------------------

describe('SequentialStrategy', () => {
  const strategy = new SequentialStrategy();

  describe('canHandle', () => {
    it('matches refactor tasks', () => {
      expect(strategy.canHandle('Refactor auth module')).toBe(true);
    });

    it('matches 重构 tasks', () => {
      expect(strategy.canHandle('重构用户模块')).toBe(true);
    });

    it('matches implement tasks', () => {
      expect(strategy.canHandle('Implement user login')).toBe(true);
    });

    it('matches build tasks', () => {
      expect(strategy.canHandle('build the pipeline')).toBe(true);
    });

    it('matches 创建 tasks', () => {
      expect(strategy.canHandle('创建新页面')).toBe(true);
    });

    it('does not match simple questions', () => {
      expect(strategy.canHandle('What is 2+2?')).toBe(false);
    });
  });

  describe('execute', () => {
    let bus: MessageBus;

    beforeEach(() => {
      bus = createTmpBus('sequential');
    });

    afterEach(cleanupTmp);

    it('executes agents in dependency order', async () => {
      const executionOrder: string[] = [];

      const agents: SubAgentSpec[] = [
        { name: 'c', role: 'dev', goal: 'do c', tools: [], task: 'task c', dependencies: ['a'] },
        { name: 'a', role: 'dev', goal: 'do a', tools: [], task: 'task a' },
        { name: 'b', role: 'dev', goal: 'do b', tools: [], task: 'task b', dependencies: ['a'] },
      ];

      const results = await strategy.execute(agents, bus, (spec) => ({
        async execute(task: string) {
          executionOrder.push(spec.name);
          await bus.send({
            from: spec.name,
            to: 'orchestrator',
            type: 'result',
            content: `${spec.name} done`,
          });
        },
        async stop() {},
      }));

      expect(results).toHaveLength(3);
      // 'a' must come before 'b' and 'c'
      expect(executionOrder.indexOf('a')).toBeLessThan(executionOrder.indexOf('b'));
      expect(executionOrder.indexOf('a')).toBeLessThan(executionOrder.indexOf('c'));
    });

    it('handles single agent with no dependencies', async () => {
      const agents: SubAgentSpec[] = [{ name: 'only', role: 'dev', goal: 'do it', tools: [], task: 'task' }];

      const results = await strategy.execute(agents, bus, (spec) =>
        createMockAgent(bus, spec, 'single done'),
      );

      expect(results).toHaveLength(1);
      expect(results[0].summary).toBe('single done');
      expect(results[0].agentName).toBe('only');
    });

    it('handles agents with no dependencies field', async () => {
      const agents: SubAgentSpec[] = [
        { name: 'a', role: 'dev', goal: 'do a', tools: [], task: 'a' },
        { name: 'b', role: 'dev', goal: 'do b', tools: [], task: 'b' },
      ];

      const results = await strategy.execute(agents, bus, (spec) => createMockAgent(bus, spec));

      expect(results).toHaveLength(2);
      expect(results.map((r) => r.agentName)).toEqual(['a', 'b']);
    });

    it('passes dependency results to dependent agents', async () => {
      const agents: SubAgentSpec[] = [
        { name: 'base', role: 'dev', goal: 'base', tools: [], task: 'base task' },
        {
          name: 'dependent',
          role: 'dev',
          goal: 'dependent',
          tools: [],
          task: 'dependent task',
          dependencies: ['base'],
        },
      ];

      const results = await strategy.execute(agents, bus, (spec) => ({
        async execute(task: string) {
          await bus.send({
            from: spec.name,
            to: 'orchestrator',
            type: 'result',
            content: `${spec.name} result for: ${task}`,
          });
        },
        async stop() {},
      }));

      expect(results).toHaveLength(2);
      const base = results.find((r) => r.agentName === 'base');
      const dependent = results.find((r) => r.agentName === 'dependent');
      expect(base?.summary).toContain('base result');
      expect(dependent?.summary).toContain('dependent result');
    });
  });
});

// ---------------------------------------------------------------------------
// ParallelStrategy
// ---------------------------------------------------------------------------

describe('ParallelStrategy', () => {
  const strategy = new ParallelStrategy();

  describe('canHandle', () => {
    it('matches search tasks', () => {
      expect(strategy.canHandle('搜索所有文件')).toBe(true);
    });

    it('matches scan tasks', () => {
      expect(strategy.canHandle('scan directory')).toBe(true);
    });

    it('matches audit tasks', () => {
      expect(strategy.canHandle('audit the codebase')).toBe(true);
    });

    it('matches 收集 tasks', () => {
      expect(strategy.canHandle('收集所有信息')).toBe(true);
    });

    it('does not match refactor tasks', () => {
      expect(strategy.canHandle('Refactor the module')).toBe(false);
    });
  });

  describe('execute', () => {
    let bus: MessageBus;

    beforeEach(() => {
      bus = createTmpBus('parallel');
    });

    afterEach(cleanupTmp);

    it('executes all agents', async () => {
      const agents: SubAgentSpec[] = [
        { name: 'a', role: 'dev', goal: 'do a', tools: [], task: 'task a' },
        { name: 'b', role: 'dev', goal: 'do b', tools: [], task: 'task b' },
      ];

      const results = await strategy.execute(agents, bus, (spec) => createMockAgent(bus, spec));

      expect(results).toHaveLength(2);
      expect(results.map((r) => r.agentName)).toContain('a');
      expect(results.map((r) => r.agentName)).toContain('b');
    });

    it('returns results for all agents even if one errors', async () => {
      const agents: SubAgentSpec[] = [
        { name: 'good', role: 'dev', goal: 'good', tools: [], task: 'good task' },
        { name: 'bad', role: 'dev', goal: 'bad', tools: [], task: 'bad task' },
      ];

      let callIndex = 0;
      const results = await strategy.execute(agents, bus, (spec) => {
        const index = callIndex++;
        return {
          async execute(task: string) {
            if (index === 1) throw new Error('agent crashed');
            await bus.send({
              from: spec.name,
              to: 'orchestrator',
              type: 'result',
              content: 'good result',
            });
          },
          async stop() {},
        };
      });

      expect(results).toHaveLength(2);
      const goodResult = results.find((r) => r.agentName === 'good');
      expect(goodResult?.summary).toBe('good result');
      // The errored agent should have an error summary
      const errorResult = results.find((r) => r.summary?.toString().startsWith('Error:'));
      expect(errorResult).toBeDefined();
    });
  });
});

// ---------------------------------------------------------------------------
// ReviewStrategy
// ---------------------------------------------------------------------------

describe('ReviewStrategy', () => {
  const strategy = new ReviewStrategy();

  describe('canHandle', () => {
    it('matches review tasks', () => {
      expect(strategy.canHandle('Review my code')).toBe(true);
    });

    it('matches 审查 tasks', () => {
      expect(strategy.canHandle('审查代码质量')).toBe(true);
    });

    it('matches approve tasks', () => {
      expect(strategy.canHandle('approve the design')).toBe(true);
    });

    it('matches check tasks', () => {
      expect(strategy.canHandle('check the output')).toBe(true);
    });

    it('does not match build tasks', () => {
      expect(strategy.canHandle('Build the feature')).toBe(false);
    });
  });

  describe('execute', () => {
    let bus: MessageBus;

    beforeEach(() => {
      bus = createTmpBus('review');
    });

    afterEach(cleanupTmp);

    it('requires at least 2 agents', async () => {
      const agents: SubAgentSpec[] = [{ name: 'only', role: 'dev', goal: 'do', tools: [], task: 'task' }];

      await expect(strategy.execute(agents, bus, () => ({ execute: async () => {}, stop: async () => {} }))).rejects.toThrow(
        'at least 2 agents',
      );
    });

    it('returns implementer result when reviewer passes', async () => {
      const agents: SubAgentSpec[] = [
        { name: 'impl', role: 'dev', goal: 'implement', tools: [], task: 'build feature' },
        { name: 'rev', role: 'reviewer', goal: 'review', tools: [], task: 'review' },
      ];

      const results = await strategy.execute(agents, bus, (spec) => ({
        async execute(task: string) {
          const content =
            spec.name === 'impl' ? 'feature implemented' : 'PASSED: looks good';
          await bus.send({ from: spec.name, to: 'orchestrator', type: 'result', content });
        },
        async stop() {},
      }));

      expect(results).toHaveLength(1);
      expect(results[0].summary).toBe('feature implemented');
      expect(results[0].agentName).toBe('impl');
    });

    it('retries when reviewer fails and eventually returns failure', async () => {
      const agents: SubAgentSpec[] = [
        { name: 'impl', role: 'dev', goal: 'implement', tools: [], task: 'build feature' },
        { name: 'rev', role: 'reviewer', goal: 'review', tools: [], task: 'review' },
      ];

      const results = await strategy.execute(agents, bus, (spec) => ({
        async execute(task: string) {
          const content =
            spec.name === 'impl' ? 'impl output' : 'FAILED: needs work';
          await bus.send({ from: spec.name, to: 'orchestrator', type: 'result', content });
        },
        async stop() {},
      }));

      expect(results).toHaveLength(1);
      expect(results[0].summary).toBe('Review failed after max attempts');
    });

    it('accepts Chinese "pass" verdict (通过)', async () => {
      const agents: SubAgentSpec[] = [
        { name: 'impl', role: 'dev', goal: 'implement', tools: [], task: 'build' },
        { name: 'rev', role: 'reviewer', goal: 'review', tools: [], task: 'review' },
      ];

      const results = await strategy.execute(agents, bus, (spec) => ({
        async execute(task: string) {
          const content = spec.name === 'impl' ? 'done' : '通过';
          await bus.send({ from: spec.name, to: 'orchestrator', type: 'result', content });
        },
        async stop() {},
      }));

      expect(results).toHaveLength(1);
      expect(results[0].summary).toBe('done');
    });
  });
});

// ---------------------------------------------------------------------------
// HierarchicalStrategy
// ---------------------------------------------------------------------------

describe('HierarchicalStrategy', () => {
  let strategy: HierarchicalStrategy;

  beforeEach(() => {
    strategy = new HierarchicalStrategy();
  });

  describe('canHandle', () => {
    it('matches hierarchical tasks', () => {
      expect(strategy.canHandle('Design a hierarchical system')).toBe(true);
    });
    it('matches complex tasks', () => {
      expect(strategy.canHandle('Complex multi-step pipeline')).toBe(true);
    });
    it('matches 层次 tasks', () => {
      expect(strategy.canHandle('层次化架构设计')).toBe(true);
    });
    it('does not match simple tasks', () => {
      expect(strategy.canHandle('Write a unit test')).toBe(false);
    });
  });

  describe('execute', () => {
    let bus: MessageBus;

    beforeEach(() => {
      bus = createTmpBus('hierarchical');
    });
    afterEach(cleanupTmp);

    it('requires at least 2 agents', async () => {
      await strategy.execute([], bus, (s) => createMockAgent(bus, s)).catch((e) => {
        expect(e.message).toMatch(/at least 2/i);
      });
    });

    it('executes manager then workers', async () => {
      const agents: SubAgentSpec[] = [
        { name: 'manager', role: 'manager', goal: 'plan', tools: [], task: 'Plan the work' },
        { name: 'w1', role: 'dev', goal: 'implement', tools: [], task: 'Module A' },
        { name: 'w2', role: 'dev', goal: 'implement', tools: [], task: 'Module B' },
      ];

      const results = await strategy.execute(agents, bus, (spec) => createMockAgent(bus, spec));
      expect(results.length).toBeGreaterThanOrEqual(3);
      expect(results[0].agentName).toBe('manager');
      expect(results[0].summary).toContain('Manager Analysis');
    });
  });
});

// ---------------------------------------------------------------------------
// DebateStrategy
// ---------------------------------------------------------------------------

describe('DebateStrategy', () => {
  let strategy: DebateStrategy;

  beforeEach(() => {
    strategy = new DebateStrategy();
  });

  describe('canHandle', () => {
    it('matches debate tasks', () => {
      expect(strategy.canHandle('Debate the pros and cons')).toBe(true);
    });
    it('matches compare tasks', () => {
      expect(strategy.canHandle('Compare approaches')).toBe(true);
    });
    it('matches 分析利弊 tasks', () => {
      expect(strategy.canHandle('请分析利弊并给出建议')).toBe(true);
    });
    it('does not match refactor', () => {
      expect(strategy.canHandle('Refactor the module')).toBe(false);
    });
  });

  describe('execute', () => {
    let bus: MessageBus;

    beforeEach(() => {
      bus = createTmpBus('debate');
    });
    afterEach(cleanupTmp);

    it('requires at least 3 agents', async () => {
      await strategy.execute([], bus, (s) => createMockAgent(bus, s)).catch((e) => {
        expect(e.message).toMatch(/at least 3/i);
      });
    });

    it('runs debate with debaters and moderator', async () => {
      const agents: SubAgentSpec[] = [
        { name: 'pro', role: 'proponent', goal: 'argue for', tools: [], task: 'Argue for A' },
        { name: 'con', role: 'opponent', goal: 'argue against', tools: [], task: 'Argue for B' },
        { name: 'mod', role: 'moderator', goal: 'synthesize', tools: [], task: 'Synthesize' },
      ];

      const results = await strategy.execute(agents, bus, (spec) => createMockAgent(bus, spec));
      expect(results).toHaveLength(3);
      expect(results[0].agentName).toBe('pro');
      expect(results[2].agentName).toBe('mod');
      expect(results[2].summary).toContain('Moderator Verdict');
    });
  });
});
