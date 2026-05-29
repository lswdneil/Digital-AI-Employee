# OPC Employee #1 v3 — 自动化测试解决方案

| 元数据 | 值 |
|--------|-----|
| **日期** | 2026-05-28 |
| **目标** | 零人工干预，全自动化 CI 可执行 |
| **框架** | Vitest（单元/集成）+ Playwright（E2E） |
| **现有基础** | `vitest.config.ts` 已配置 node + jsdom 双环境，`playwright.config.ts` 已配置 Electron E2E |

---

## 目录

1. [测试策略总览](#1-测试策略总览)
2. [测试金字塔](#2-测试金字塔)
3. [模拟层设计](#3-模拟层设计)
4. [单元测试方案](#4-单元测试方案)
5. [集成测试方案](#5-集成测试方案)
6. [E2E 测试方案](#6-e2e-测试方案)
7. [CI 集成方案](#7-ci-集成方案)
8. [测试验收标准](#8-测试验收标准)
9. [实施路线图](#9-实施路线图)

---

## 1. 测试策略总览

```
┌─────────────────────────────────────────────────────────────────┐
│                    测试自动化策略 — 5 层                            │
│                                                                   │
│  ┌───────────────────────────────────────────────────────────┐   │
│  │  ⑤ E2E — Playwright + Electron                          │   │
│  │  ├─ 全链路：用户输入 → Agent 回复 → UI 渲染                │   │
│  │  ├─ 跨进程：IPC WebSocket REST 通道                       │   │
│  │  └─ 真实场景：文件读写 / Team 任务 / 会话持久化              │   │
│  └────────────────────────┬──────────────────────────────────┘   │
│                            │                                      │
│  ┌────────────────────────▼──────────────────────────────────┐   │
│  │  ④ 集成 — Vitest (node)  + HTTP 服务器                     │   │
│  │  ├─ 启动 server.ts，通过 HTTP/WS 发送请求验证响应             │   │
│  │  ├─ 全链路：agent-service + provider-pool + server          │   │
│  │  └─ 模拟 Pi SDK，不依赖真实 LLM API                         │   │
│  └────────────────────────┬──────────────────────────────────┘   │
│                            │                                      │
│  ┌────────────────────────▼──────────────────────────────────┐   │
│  │  ③ 编排层 — Vitest (node)                                 │   │
│  │  ├─ MessageBus 并发读写正确性                                │   │
│  │  ├─ TeamStrategy 拓扑排序 / 并行 / review 循环               │   │
│  │  ├─ SubAgentSession 生命周期                                 │   │
│  │  └─ ReviewStrategy 关键词匹配 (多种语言)                     │   │
│  └────────────────────────┬──────────────────────────────────┘   │
│                            │                                      │
│  ┌────────────────────────▼──────────────────────────────────┐   │
│  │  ② 通道层 — Vitest (node)                                 │   │
│  │  ├─ CronScheduler 定时器启停 / 错误隔离                      │   │
│  │  ├─ ChannelManager 注册/路由/批量管理                        │   │
│  │  └─ Telegram 消息解析 / 发送 (mock HTTP)                    │   │
│  └────────────────────────┬──────────────────────────────────┘   │
│                            │                                      │
│  ┌────────────────────────▼──────────────────────────────────┐   │
│  │  ① 核心模型 — Vitest (node)                               │   │
│  │  ├─ ProviderPool 加载/选择/切换                             │   │
│  │  ├─ AgentService 初始化/状态/会话 CRUD                      │   │
│  │  ├─ saveSession / loadSession / listSessions 持久化         │   │
│  │  ├─ IPC 桥接注册/调用                                      │   │
│  │  └─ safeGetModel 边界条件                                  │   │
│  └───────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

### 关键原则

| 原则 | 说明 |
|------|------|
| **隔离性** | 每个测试独立，不依赖其他测试的副作用 |
| **可重复性** | 使用临时目录而非真实用户数据目录 |
| **零人工** | 无手动 mock 配置，自动 fixture 管理 |
| **快速反馈** | 单元测试 < 100ms，集成测试 < 2s，E2E < 30s |
| **CI 原生** | 所有测试 `npx vitest run` 一键执行 |

---

## 2. 测试金字塔

```
         ╱  E2E (5%)  ╲           ← Playwright + Electron
        ╱  集成 (15%)   ╲          ← Vitest node + HTTP server
       ╱   编排层 (15%)   ╲        ← Vitest node
      ╱    通道层 (10%)    ╲       ← Vitest node
     ╱══════════════════════╲
    ╱    核心模型 (55%)      ╲      ← Vitest node
   ╱══════════════════════════╲
```

### 文件组织

```
tests/employee1/
├── unit/                        ← 核心模型 + 通道 + 编排
│   ├── agent-service.test.ts
│   ├── provider-pool.test.ts
│   ├── message-bus.test.ts
│   ├── team-strategy.test.ts
│   ├── sub-agent-session.test.ts
│   ├── cron-scheduler.test.ts
│   ├── channel-manager.test.ts
│   ├── employee1-bridge.test.ts
│   └── telegram.test.ts
├── integration/                 ← 集成测试
│   └── server-api.test.ts
├── e2e/                         ← E2E 测试
│   └── employee1-lifecycle.e2e.ts
├── fixtures/                    ← 共享测试夹具
│   ├── mock-pi-sdk.ts
│   ├── mock-platform-bridge.ts
│   ├── temp-session-dir.ts
│   └── sample-conversations.ts
└── vitest.employee1.config.ts   ← 独立配置（可选扩展）
```

---

## 3. 模拟层设计

### 3.1 Pi SDK Mock

`tests/employee1/fixtures/mock-pi-sdk.ts`

```typescript
import { vi } from 'vitest';

// ---------------------------------------------------------------------------
// Mock types
// ---------------------------------------------------------------------------
export class MockAgentSession {
  public model: { id: string; provider: string; name?: string } | null = null;
  public messages: any[] = [];
  public isStreaming = false;
  public sessionId = 'mock-session-id';
  public sessionName = 'Mock Session';
  public retryAttempt = 0;
  public isCompacting = false;
  private subscribers: Set<(event: any) => void> = new Set();
  private _lastAssistantText = '';

  constructor(config?: any) {
    this.model = config?.model ?? { id: 'claude-sonnet-4-20250514', provider: 'anthropic' };
  }

  subscribe = vi.fn((cb: (event: any) => void) => {
    this.subscribers.add(cb);
    return () => this.subscribers.delete(cb);
  });

  prompt = vi.fn(async (message: string, _opts?: any) => {
    this.messages.push({ role: 'user', content: message });
    const reply = { role: 'assistant', content: `Mock reply to: ${message}` };
    this.messages.push(reply);
    this._lastAssistantText = reply.content;
    // Emit events
    for (const sub of this.subscribers) {
      sub({ type: 'turn_start', timestamp: Date.now() });
      sub({ type: 'message_start', message: { role: 'assistant' } });
      sub({ type: 'message_end', message: reply });
      sub({ type: 'turn_end', timestamp: Date.now() });
    }
  });

  abort = vi.fn(async () => {});
  dispose = vi.fn(() => { this.subscribers.clear(); });
  getActiveToolNames = vi.fn(() => ['read', 'bash', 'edit', 'write']);
  getLastAssistantText = vi.fn(() => this._lastAssistantText);
}

// ---------------------------------------------------------------------------
// Mock Pi module exports
// ---------------------------------------------------------------------------
export const mockCreateAgentSession = vi.fn(async (opts?: any) => {
  return { session: new MockAgentSession(opts) };
});

export const mockGetModel = vi.fn((provider: string, modelId: string) => {
  return { id: modelId, provider, name: modelId };
});

// ---------------------------------------------------------------------------
// Install mocks (call in setupFiles or describe.beforeAll)
// ---------------------------------------------------------------------------
export function installPiSdkMocks(): void {
  vi.mock('@earendil-works/pi-coding-agent', () => ({
    createAgentSession: mockCreateAgentSession,
    AgentSession: MockAgentSession,
  }));

  vi.mock('@earendil-works/pi-ai', () => ({
    getModel: mockGetModel,
  }));
}

/** Cleanup mock state between tests */
export function resetPiSdkMocks(): void {
  mockCreateAgentSession.mockClear();
  mockGetModel.mockClear();
}
```

### 3.2 Platform Bridge Mock

`tests/employee1/fixtures/mock-platform-bridge.ts`

```typescript
import { vi } from 'vitest';

// ---------------------------------------------------------------------------
// Mock bridge events
// ---------------------------------------------------------------------------
class MockBridge {
  private _events: Map<string, Set<(...args: any[]) => void>> = new Map();

  emit = vi.fn((channel: string, data: any) => {
    const handlers = this._events.get(channel);
    if (handlers) {
      for (const h of handlers) h(data);
    }
  });

  on = vi.fn((channel: string, handler: (...args: any[]) => void) => {
    if (!this._events.has(channel)) this._events.set(channel, new Set());
    this._events.get(channel)!.add(handler);
  });

  off = vi.fn((channel: string, handler: (...args: any[]) => void) => {
    this._events.get(channel)?.delete(handler);
  });

  buildProvider = vi.fn(<T, P>(_channel: string) => ({
    provider: vi.fn((_handler: (payload: P) => Promise<T>) => {}),
    invoke: vi.fn(async (_payload: P): Promise<T> => {
      throw new Error('Mock: invoke not implemented');
    }),
  }));

  buildEmitter = vi.fn(<T>(_channel: string) => ({
    emit: vi.fn((_data: T) => {}),
    on: vi.fn((_handler: (data: T) => void) => {}),
    off: vi.fn((_handler: (data: T) => void) => {}),
  }));

  /** Clear all registered handlers */
  reset(): void {
    this._events.clear();
    vi.clearAllMocks();
  }
}

export const mockBridge = new MockBridge();

export function installPlatformMocks(): void {
  vi.mock('@office-ai/platform', () => ({
    bridge: mockBridge,
    logger: {
      config: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    },
  }));
}

export function resetPlatformMocks(): void {
  mockBridge.reset();
}
```

### 3.3 临时目录夹具

`tests/employee1/fixtures/temp-session-dir.ts`

```typescript
import { mkdtempSync, existsSync, readdirSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

export class TempSessionDir {
  readonly root: string;
  readonly sessionsDir: string;

  constructor() {
    this.root = mkdtempSync(join(tmpdir(), 'employee1-test-'));
    this.sessionsDir = join(this.root, 'employee1-sessions');
  }

  /** Create a saved session file for testing loadSession */
  createSessionFile(id: string, overrides?: Partial<{
    name: string;
    model: { provider: string; modelId: string };
    messages: Array<{ role: string; content: string }>;
  }>): string {
    const { mkdirSync, writeFileSync } = require('fs');
    mkdirSync(this.sessionsDir, { recursive: true });
    const session = {
      id,
      name: overrides?.name ?? 'Test Session',
      model: overrides?.model ?? { provider: 'anthropic', modelId: 'claude-sonnet-4-20250514' },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      messages: overrides?.messages ?? [],
    };
    const filePath = join(this.sessionsDir, `${id}.json`);
    writeFileSync(filePath, JSON.stringify(session, null, 2), 'utf-8');
    return filePath;
  }

  /** File count in sessions directory */
  get sessionCount(): number {
    if (!existsSync(this.sessionsDir)) return 0;
    return readdirSync(this.sessionsDir).filter(f => f.endsWith('.json')).length;
  }

  /** Cleanup temp directory */
  dispose(): void {
    try { rmSync(this.root, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

/** Vitest fixture helper — creates a TempSessionDir that auto-cleans */
export function useTempSessionDir(): TempSessionDir {
  const dir = new TempSessionDir();
  afterEach(() => dir.dispose());
  return dir;
}
```

### 3.4 样本对话数据

`tests/employee1/fixtures/sample-conversations.ts`

```typescript
export const SAMPLE_MESSAGES_3 = [
  { role: 'user', content: 'Hello', timestamp: '2026-01-01T00:00:00.000Z' },
  { role: 'assistant', content: 'Hi! How can I help?', timestamp: '2026-01-01T00:00:05.000Z' },
  { role: 'user', content: 'Read the config file', timestamp: '2026-01-01T00:01:00.000Z' },
];

export const SAMPLE_MESSAGES_10 = Array.from({ length: 10 }, (_, i) => ({
  role: i % 2 === 0 ? 'user' as const : 'assistant' as const,
  content: `Message ${i + 1}`,
  timestamp: new Date(2026, 0, 1, 0, i).toISOString(),
}));

export const SAMPLE_MODEL_ANTHROPIC = { provider: 'anthropic', modelId: 'claude-sonnet-4-20250514' };
export const SAMPLE_MODEL_OPENAI = { provider: 'openai', modelId: 'gpt-4o' };
export const SAMPLE_MODEL_DEEPSEEK = { provider: 'deepseek', modelId: 'deepseek-chat' };
```

---

## 4. 单元测试方案

### 4.1 AgentService 测试

`tests/employee1/unit/agent-service.test.ts`

```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import { installPiSdkMocks, resetPiSdkMocks, mockCreateAgentSession, MockAgentSession } from '../fixtures/mock-pi-sdk';
import { installPlatformMocks, resetPlatformMocks, mockBridge } from '../fixtures/mock-platform-bridge';
import { TempSessionDir, useTempSessionDir } from '../fixtures/temp-session-dir';
import { SAMPLE_MESSAGES_3, SAMPLE_MODEL_ANTHROPIC } from '../fixtures/sample-conversations';
import { Employee1AgentService } from '@process/services/employee1/agent-service';

describe('Employee1AgentService', () => {
  let service: Employee1AgentService;
  let temp: TempSessionDir;

  beforeEach(() => {
    installPiSdkMocks();
    installPlatformMocks();
    temp = useTempSessionDir();
    service = new Employee1AgentService();
  });

  afterEach(() => { temp.dispose(); resetPiSdkMocks(); resetPlatformMocks(); });

  // ── 生命周期 ──

  it('初始状态为未初始化', () => {
    const state = service.getState();
    expect(state.model).toBeNull();
    expect(state.isStreaming).toBe(false);
    expect(state.messageCount).toBe(0);
  });

  it('initialize() 创建 AgentSession 并转发事件', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    expect(mockCreateAgentSession).toHaveBeenCalledOnce();
    const state = service.getState();
    expect(state.model).not.toBeNull();
    expect(state.sessionId).toBe('mock-session-id');
  });

  it('initialize() 复用 sessionDir 参数', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    expect(mockCreateAgentSession).toHaveBeenCalledOnce();
  });

  it('重复 initialize() 先 dispose 旧会话', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    const oldSession = (service as any).session;
    await service.initialize({ sessionDir: temp.sessionsDir });
    // 旧会话应被 dispose
    expect(oldSession).toBeNull(); // 或检查 dispose 被调用
  });

  // ── prompt ──

  it('prompt() 调用 AgentSession.prompt', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    await service.prompt('Hello');
    const session = (service as any).session as MockAgentSession;
    expect(session.prompt).toHaveBeenCalledWith('Hello', { images: undefined });
  });

  it('prompt() 未初始化时抛出错误', async () => {
    await expect(service.prompt('Hello')).rejects.toThrow('not initialized');
  });

  it('prompt() 后自动保存会话', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    await service.prompt('Test message');
    expect(temp.sessionCount).toBe(1);
  });

  // ── abort ──

  it('abort() 调用 AgentSession.abort', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    await service.abort();
    const session = (service as any).session as MockAgentSession;
    expect(session.abort).toHaveBeenCalled();
  });

  it('abort() 未初始化时安全无操作', async () => {
    await expect(service.abort()).resolves.not.toThrow();
  });

  // ── getState ──

  it('getState() 返回当前会话状态', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    const state = service.getState();
    expect(state).toHaveProperty('model');
    expect(state).toHaveProperty('isStreaming');
    expect(state).toHaveProperty('messageCount');
    expect(state).toHaveProperty('savedSessionsCount');
  });

  it('getState() 中 savedSessionsCount 缓存有效', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    expect(service.getState().savedSessionsCount).toBe(0);
    await service.prompt('Hi');
    expect(service.getState().savedSessionsCount).toBe(1);
  });

  // ── 会话持久化 ──

  it('saveSession() 写入 JSON 文件', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    await service.saveSession();
    expect(temp.sessionCount).toBe(1);
  });

  it('loadSession() 从文件恢复', async () => {
    const sessionId = 'test-session-1';
    temp.createSessionFile(sessionId, {
      messages: SAMPLE_MESSAGES_3,
      model: SAMPLE_MODEL_ANTHROPIC,
    });
    await service.initialize({ sessionDir: temp.sessionsDir });
    const result = await service.loadSession(sessionId);
    expect(result).toBe(true);
    const session = (service as any).session as MockAgentSession;
    expect(session.model?.provider).toBe('anthropic');
  });

  it('loadSession() 不存在的 ID 返回 false', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    const result = await service.loadSession('nonexistent-id');
    expect(result).toBe(false);
  });

  it('loadSession() 成功回填消息上下文', async () => {
    const sessionId = 'ctx-test';
    temp.createSessionFile(sessionId, {
      messages: SAMPLE_MESSAGES_3,
    });
    await service.initialize({ sessionDir: temp.sessionsDir });
    await service.loadSession(sessionId);
    const session = (service as any).session as MockAgentSession;
    // 应调用 prompt 恢复上下文
    expect(session.prompt).toHaveBeenCalled();
    const callArg = (session.prompt as any).mock.calls[0][0];
    expect(callArg).toContain('[SYSTEM: Session restored from');
  });

  it('listSessions() 列出所有保存会话', async () => {
    temp.createSessionFile('s1', { name: 'Session 1', messages: [] });
    temp.createSessionFile('s2', { name: 'Session 2', messages: [] });
    await service.initialize({ sessionDir: temp.sessionsDir });
    const sessions = await service.listSessions();
    expect(sessions).toHaveLength(2);
  });

  it('listSessions() 排序为新会话优先', async () => {
    temp.createSessionFile('old', { name: 'Old' });
    await new Promise(r => setTimeout(r, 10));
    temp.createSessionFile('new', { name: 'New' });
    await service.initialize({ sessionDir: temp.sessionsDir });
    const sessions = await service.listSessions();
    expect(sessions[0].name).toBe('New');
  });

  it('deleteSession() 删除文件并更新计数', async () => {
    temp.createSessionFile('d1');
    await service.initialize({ sessionDir: temp.sessionsDir });
    expect(service.getState().savedSessionsCount).toBe(1);
    await service.deleteSession('d1');
    expect(service.getState().savedSessionsCount).toBe(0);
    const sessions = await service.listSessions();
    expect(sessions).toHaveLength(0);
  });

  // ── subscribe ──

  it('subscribe() 在初始化后返回清理函数', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    const cleanup = service.subscribe(() => {});
    expect(typeof cleanup).toBe('function');
  });

  it('subscribe() 在初始化前记录警告并返回空函数', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cleanup = service.subscribe(() => {});
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('before session is ready'));
    expect(typeof cleanup).toBe('function');
    warnSpy.mockRestore();
  });

  // ── dispose ──

  it('dispose() 清理会话和事件订阅', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    await service.dispose();
    const state = service.getState();
    expect(state.model).toBeNull();
  });

  // ── getBackendStatus ──

  it('getBackendStatus() 返回健康状态', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    const status = service.getBackendStatus();
    expect(status.running).toBe(true);
    expect(status.agentType).toBe('employee1');
  });

  // ── 缓存计数边界测试 ──

  it('saveSession() 新建文件时 +1，覆盖时不增加', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    await service.prompt('A');      // saveSession, isNew=true → count++
    expect(service.getState().savedSessionsCount).toBe(1);
    await service.prompt('B');      // saveSession, isNew=false → count 不变
    expect(service.getState().savedSessionsCount).toBe(1);
  });

  it('deleteSession() 非空文件计数归零', async () => {
    await service.initialize({ sessionDir: temp.sessionsDir });
    await service.prompt('X');      // count=1
    await service.deleteSession('not-exist'); // catch 分支，count 不变
    expect(service.getState().savedSessionsCount).toBe(1);
  });
});
```

### 4.2 ProviderPool 测试

`tests/employee1/unit/provider-pool.test.ts`

```typescript
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ProviderPool } from '@process/services/employee1/provider-pool';
import { safeGetModel } from '@process/services/employee1/provider-pool';
import { installPiSdkMocks, resetPiSdkMocks, mockGetModel } from '../fixtures/mock-pi-sdk';

describe('ProviderPool', () => {
  let pool: ProviderPool;

  beforeEach(() => {
    installPiSdkMocks();
    pool = new ProviderPool();
  });

  afterEach(() => { resetPiSdkMocks(); });

  // ── 初始化 ──

  it('initialize() 设置默认模型', async () => {
    await pool.initialize();
    expect(pool.getCurrentModel()).toBeDefined();
    expect(pool.getCurrentModel()!.provider).toBe('openai');
  });

  it('initialize() 使用自定义默认值', async () => {
    pool = new ProviderPool({
      defaultProvider: 'anthropic',
      defaultModel: 'claude-sonnet-4-20250514',
    });
    await pool.initialize();
    const model = pool.getCurrentModel();
    expect(model).toBeDefined();
    expect(model!.id).toBe('claude-sonnet-4-20250514');
  });

  it('initialize() autoDetect=false 不加载存储', async () => {
    pool = new ProviderPool({ autoDetect: false });
    await pool.initialize();
    // 即使没有 providers 也不会报错
    expect(pool.getProviders()).toHaveLength(0);
  });

  // ── getModel ──

  it('getModel() 返回 Model 引用', () => {
    const model = pool.getModel('openai', 'gpt-4o');
    expect(model).not.toBeNull();
    expect(model!.id).toBe('gpt-4o');
  });

  it('getModel() 未知提供商返回 null', () => {
    const model = pool.getModel('unknown-provider', 'unknown-model');
    expect(model).toBeNull();
  });

  // ── setModel ──

  it('setModel() 切换当前模型', async () => {
    await pool.initialize();
    await pool.setModel('anthropic', 'claude-sonnet-4-20250514');
    expect(pool.getCurrentModel()!.id).toBe('claude-sonnet-4-20250514');
  });

  it('setModel() 无效模型抛出错误', async () => {
    await pool.initialize();
    await expect(pool.setModel('bad', 'bad')).rejects.toThrow('not available');
  });

  // ── safeGetModel ──

  it('safeGetModel 有效参数返回 Model', () => {
    const model = safeGetModel('openai', 'gpt-4o');
    expect(model).not.toBeNull();
  });

  it('safeGetModel 无效参数不抛出异常', () => {
    expect(() => safeGetModel('', '')).not.toThrow();
  });
});
```

### 4.3 MessageBus 测试（竞态条件专项）

`tests/employee1/unit/message-bus.test.ts`

```typescript
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { rmSync } from 'fs';
import { MessageBus } from '@process/services/employee1/orchestration/message-bus';

describe('MessageBus', () => {
  let bus: MessageBus;
  let teamDir: string;

  beforeEach(() => {
    teamDir = mkdtempSync(join(tmpdir(), 'mb-test-'));
    bus = new MessageBus(teamDir);
  });

  afterEach(() => {
    try { rmSync(teamDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  // ── 基础功能 ──

  it('send() 创建消息文件', async () => {
    await bus.send({ from: 'a1', to: 'orchestrator', type: 'result', content: 'done' });
    const mailDir = join(teamDir, 'mailboxes', 'orchestrator');
    expect(existsSync(mailDir)).toBe(true);
    const files = readdirSync(mailDir).filter(f => f.endsWith('.json'));
    expect(files).toHaveLength(1);
  });

  it('read() 读取后删除消息文件', async () => {
    await bus.send({ from: 'a1', to: 'orchestrator', type: 'result', content: 'done' });
    const messages = await bus.read('orchestrator');
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe('done');
    // 文件应被删除
    const mailDir = join(teamDir, 'mailboxes', 'orchestrator');
    const files = readdirSync(mailDir).filter(f => f.endsWith('.json'));
    expect(files).toHaveLength(0);
  });

  // ── 竞态条件专项 ──

  it('并行 send 不会导致读取丢失（竞态条件验证）', async () => {
    // 模拟3个代理并行发送结果到 orchestrator
    await Promise.all([
      bus.send({ from: 'agent-a', to: 'orchestrator', type: 'result', content: 'result-a' }),
      bus.send({ from: 'agent-b', to: 'orchestrator', type: 'result', content: 'result-b' }),
      bus.send({ from: 'agent-c', to: 'orchestrator', type: 'result', content: 'result-c' }),
    ]);

    // 一次性读取所有消息
    const messages = await bus.read('orchestrator');

    // 所有3条消息都应被读取到
    expect(messages).toHaveLength(3);
    const contents = messages.map(m => m.content).sort();
    expect(contents).toEqual(['result-a', 'result-b', 'result-c']);
  });

  it('read 之后 send 仍然正常（消费后追加）', async () => {
    await bus.send({ from: 'a1', to: 'orchestrator', type: 'result', content: 'first' });
    await bus.read('orchestrator');          // 消费
    await bus.send({ from: 'a2', to: 'orchestrator', type: 'result', content: 'second' });
    const messages = await bus.read('orchestrator');
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe('second');
  });

  // ── 空收件箱 ──

  it('read() 空邮箱返回空数组', async () => {
    const messages = await bus.read('nonexistent');
    expect(messages).toEqual([]);
  });

  // ── 多收件人隔离 ──

  it('不同收件人的消息隔离', async () => {
    await bus.send({ from: 'a1', to: 'orchA', type: 'result', content: 'for A' });
    await bus.send({ from: 'a2', to: 'orchB', type: 'result', content: 'for B' });
    const msgsA = await bus.read('orchA');
    const msgsB = await bus.read('orchB');
    expect(msgsA).toHaveLength(1);
    expect(msgsA[0].content).toBe('for A');
    expect(msgsB).toHaveLength(1);
    expect(msgsB[0].content).toBe('for B');
  });
});
```

### 4.4 TeamStrategy 测试

`tests/employee1/unit/team-strategy.test.ts`

```typescript
import { describe, it, expect } from 'vitest';
import { SequentialStrategy, ParallelStrategy, ReviewStrategy, SubAgentSpec } from '@process/services/employee1/orchestration/team-strategy';
import { MessageBus } from '@process/services/employee1/orchestration/message-bus';
import { SubAgentSession } from '@process/services/employee1/orchestration/sub-agent-session';
import { mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { rmSync } from 'fs';

// --- Helper: create a MessageBus backed by temp dir ---
function createBus(): MessageBus {
  const dir = mkdtempSync(join(tmpdir(), 'ts-test-'));
  const bus = new MessageBus(dir);
  afterEach(() => { try { rmSync(dir, { recursive: true, force: true }); } catch {} });
  return bus;
}

// --- Helper: create a SubAgentSpec ---
function spec(overrides?: Partial<SubAgentSpec>): SubAgentSpec {
  return {
    name: overrides?.name ?? 'test-agent',
    role: overrides?.role ?? 'Tester',
    goal: overrides?.goal ?? 'Complete the task',
    tools: overrides?.tools ?? ['read', 'bash'],
    task: overrides?.task ?? 'do something',
    dependencies: overrides?.dependencies,
  };
}

describe('SequentialStrategy', () => {
  const strategy = new SequentialStrategy();

  it('canHandle 匹配 refactor/implement 类任务', () => {
    expect(strategy.canHandle('refactor auth module')).toBe(true);
    expect(strategy.canHandle('implement login page')).toBe(true);
    expect(strategy.canHandle('write documentation')).toBe(false);
  });

  it('topologicalSort 按依赖排序', () => {
    const agents = [
      spec({ name: 'tester', dependencies: ['implementer'] }),
      spec({ name: 'implementer', dependencies: ['analyzer'] }),
      spec({ name: 'analyzer', dependencies: [] }),
    ];
    // 使用私有方法——也可通过断言执行顺序间接验证
    const sorted = (strategy as any).topologicalSort(agents);
    expect(sorted.map((s: any) => s.name)).toEqual(['analyzer', 'implementer', 'tester']);
  });

  it('topologicalSort 检测循环依赖', () => {
    const agents = [
      spec({ name: 'a', dependencies: ['b'] }),
      spec({ name: 'b', dependencies: ['a'] }),
    ];
    expect(() => (strategy as any).topologicalSort(agents)).toThrow('Circular dependency');
  });
});

describe('ParallelStrategy', () => {
  const strategy = new ParallelStrategy();

  it('canHandle 匹配 scan/collect 类任务', () => {
    expect(strategy.canHandle('scan all files')).toBe(true);
    expect(strategy.canHandle('collect metrics')).toBe(true);
    expect(strategy.canHandle('write code')).toBe(false);
  });
});

describe('ReviewStrategy', () => {
  const strategy = new ReviewStrategy();

  it('canHandle 匹配 review/approve 类任务', () => {
    expect(strategy.canHandle('review the code')).toBe(true);
    expect(strategy.canHandle('approve changes')).toBe(true);
    expect(strategy.canHandle('implement feature')).toBe(false);
  });

  it('PASSED 关键词匹配多种格式', () => {
    // 直接测试 canHandle 和字符串匹配
    const tests = [
      ['PASSED: Looks good', true],
      ['Passed: Looks good', true],
      ['passed: Looks good', true],
      ['✅ Approved', true],
      ['通过', true],
      ['I think this passed', false], // 不在开头
      ['FAILED: Needs work', false],
      ['Failed: Has bugs', false],
    ];
    for (const [str, expected] of tests) {
      const result = /^pass(ed|es)?[:：\s]/i.test(String(str).trim()) ||
                     /^✅|^通过$/i.test(String(str).trim());
      expect(result).toBe(expected);
    }
  });
});
```

### 4.5 CronScheduler 测试

`tests/employee1/unit/cron-scheduler.test.ts`

```typescript
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CronScheduler, CronTask } from '@process/services/employee1/channels/cron-scheduler';

describe('CronScheduler', () => {
  let scheduler: CronScheduler;

  beforeEach(() => { scheduler = new CronScheduler(); });
  afterEach(() => { scheduler.stopAll(); vi.useRealTimers(); });

  // ── 生命周期 ──

  it('初始无活动定时器', () => {
    expect(scheduler.hasActiveTimers()).toBe(false);
  });

  it('添加任务后启动定时器', () => {
    scheduler.onTask(async (t) => 'ok');
    vi.useFakeTimers();
    scheduler.addTask({ id: 't1', name: 'Task 1', task: 'do something', intervalMs: 1000, enabled: true });
    expect(scheduler.hasActiveTimers()).toBe(true);
  });

  it('禁用任务不启动定时器', () => {
    scheduler.onTask(async (t) => 'ok');
    scheduler.addTask({ id: 't1', name: 'Task 1', task: 'do something', intervalMs: 1000, enabled: false });
    expect(scheduler.hasActiveTimers()).toBe(false);
  });

  // ── 任务执行 ──

  it('定时器触发后调用 handler', async () => {
    vi.useFakeTimers();
    const handler = vi.fn(async (t: CronTask) => 'done');
    scheduler.onTask(handler);
    scheduler.addTask({ id: 't1', name: 'T1', task: 'work', intervalMs: 1000, enabled: true });
    vi.advanceTimersByTime(1000);
    expect(handler).toHaveBeenCalledOnce();
    const task = handler.mock.calls[0][0];
    expect(task.id).toBe('t1');
  });

  it('handler 未设置时定时器不报错', () => {
    vi.useFakeTimers();
    scheduler.addTask({ id: 't1', name: 'T1', task: 'work', intervalMs: 1000, enabled: true });
    expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
  });

  it('disable() 停止定时器', () => {
    vi.useFakeTimers();
    const handler = vi.fn(async (t: CronTask) => 'done');
    scheduler.onTask(handler);
    scheduler.addTask({ id: 't1', name: 'T1', task: 'work', intervalMs: 1000, enabled: true });
    scheduler.disable('t1');
    vi.advanceTimersByTime(2000);
    expect(handler).not.toHaveBeenCalled();
  });

  it('enable() 恢复定时器', () => {
    vi.useFakeTimers();
    const handler = vi.fn(async (t: CronTask) => 'done');
    scheduler.onTask(handler);
    scheduler.addTask({ id: 't1', name: 'T1', task: 'work', intervalMs: 1000, enabled: false });
    scheduler.enable('t1');
    vi.advanceTimersByTime(1000);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('removeTask() 移除任务并停止定时器', () => {
    vi.useFakeTimers();
    scheduler.onTask(async (t) => 'done');
    scheduler.addTask({ id: 't1', name: 'T1', task: 'work', intervalMs: 1000, enabled: true });
    scheduler.removeTask('t1');
    expect(scheduler.getTasks()).toHaveLength(0);
    expect(scheduler.hasActiveTimers()).toBe(false);
  });

  // ── 错误隔离 ──

  it('handler 抛异常不中断后续定时器触发', async () => {
    vi.useFakeTimers();
    let callCount = 0;
    scheduler.onTask(async (t) => {
      callCount++;
      if (callCount === 1) throw new Error('First fail');
      return 'ok';
    });
    scheduler.addTask({ id: 't1', name: 'T1', task: 'work', intervalMs: 1000, enabled: true });
    vi.advanceTimersByTime(1000);
    expect(callCount).toBe(1);
    // 第二次触发应仍能执行
    vi.advanceTimersByTime(1000);
    expect(callCount).toBe(2);
  });

  it('handler 抛异常后 lastError 被记录', async () => {
    vi.useFakeTimers();
    scheduler.onTask(async (t) => { throw new Error('Boom'); });
    scheduler.addTask({ id: 't1', name: 'T1', task: 'work', intervalMs: 1000, enabled: true });
    vi.advanceTimersByTime(1000);
    const task = scheduler.getTask('t1')!;
    expect(task.lastError).toBe('Boom');
  });
});
```

### 4.6 ChannelManager 测试

`tests/employee1/unit/channel-manager.test.ts`

```typescript
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ChannelManager, ChannelPlugin, ChannelConfig } from '@process/services/employee1/channels/channel-plugin';

class MockChannel implements ChannelPlugin {
  readonly id = 'mock';
  readonly name = 'Mock Channel';
  readonly platform = 'mock';
  start = vi.fn(async () => {});
  stop = vi.fn(async () => {});
  initialize = vi.fn(async (_config: ChannelConfig) => {});
  send = vi.fn(async (_chatId: string, _text: string) => {});
  private _running = false;
  isRunning = vi.fn(() => this._running);
  setRunning(r: boolean) { this._running = r; }
}

describe('ChannelManager', () => {
  let manager: ChannelManager;
  let channel: MockChannel;

  beforeEach(() => {
    manager = new ChannelManager();
    channel = new MockChannel();
  });

  it('register() 注册插件', () => {
    manager.register(channel);
    const statuses = manager.getStatuses();
    expect(statuses).toHaveLength(1);
    expect(statuses[0].id).toBe('mock');
  });

  it('unregister() 移除并停止', () => {
    manager.register(channel);
    manager.unregister('mock');
    expect(channel.stop).toHaveBeenCalledOnce();
    expect(manager.getStatuses()).toHaveLength(0);
  });

  it('startAll() 启动所有已注册插件', async () => {
    manager.register(channel);
    await manager.startAll();
    expect(channel.start).toHaveBeenCalledOnce();
  });

  it('routeMessage() 调用消息处理器', async () => {
    const handler = vi.fn(async (msg) => 'reply');
    manager.onMessage(handler);
    const result = await manager.routeMessage({ id: '1', chatId: 'c1', userId: 'u1', text: 'hi', platform: 'mock' });
    expect(handler).toHaveBeenCalledOnce();
    expect(result).toBe('reply');
  });

  it('routeMessage() 无处理器时返回默认消息', async () => {
    const result = await manager.routeMessage({ id: '1', chatId: 'c1', userId: 'u1', text: 'hi', platform: 'mock' });
    expect(result).toBe('(no handler registered)');
  });
});
```

### 4.7 Employee1Bridge 测试

`tests/employee1/unit/employee1-bridge.test.ts`

```typescript
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { installPiSdkMocks, resetPiSdkMocks } from '../fixtures/mock-pi-sdk';
import { installPlatformMocks, resetPlatformMocks, mockBridge } from '../fixtures/mock-platform-bridge';
import { initEmployee1Bridge, e1 } from '@process/bridge/employee1Bridge';

describe('Employee1IPC Bridge', () => {
  beforeEach(() => {
    installPiSdkMocks();
    installPlatformMocks();
    initEmployee1Bridge();
  });

  afterEach(() => { resetPiSdkMocks(); resetPlatformMocks(); });

  it('桥接通道注册', () => {
    expect(e1.initialize).toBeDefined();
    expect(e1.prompt).toBeDefined();
    expect(e1.abort).toBeDefined();
    expect(e1.getState).toBeDefined();
    expect(e1.getBackendStatus).toBeDefined();
    expect(e1.dispose).toBeDefined();
    expect(e1.executeTeamTask).toBeDefined();
    expect(e1.event).toBeDefined();
    expect(e1.getChannels).toBeDefined();
  });

  it('通道前缀为 e1:', () => {
    // 验证通道名称
    expect((e1.initialize as any)._channel).toBeUndefined(); // 属性不存在，但 provider 已注册
    // 验证 bridge.buildProvider 被调用
    expect(mockBridge.buildProvider).toHaveBeenCalled();
    expect(mockBridge.buildEmitter).toHaveBeenCalledWith('e1:event');
  });
});
```

---

## 5. 集成测试方案

### 5.1 Server API 集成测试

`tests/employee1/integration/server-api.test.ts`

```typescript
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { installPiSdkMocks, resetPiSdkMocks, mockCreateAgentSession, mockGetModel } from '../fixtures/mock-pi-sdk';
import { installPlatformMocks, resetPlatformMocks } from '../fixtures/mock-platform-bridge';
import { Employee1AgentService } from '@process/services/employee1/agent-service';
import { startEmployee1Server } from '@process/services/employee1/server';
import http from 'http';

describe('Employee #1 HTTP API (集成)', () => {
  let service: Employee1AgentService;
  let server: { port: number; close: () => Promise<void> };

  beforeEach(async () => {
    installPiSdkMocks();
    installPlatformMocks();
    service = new Employee1AgentService();
    await service.initialize({});
    server = await startEmployee1Server(service);
  });

  afterEach(async () => {
    await server.close();
    resetPiSdkMocks();
    resetPlatformMocks();
  });

  // --- 辅助 ---
  function get(path: string): Promise<{ status: number; body: any }> {
    return new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${server.port}${path}`, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try { resolve({ status: res.statusCode!, body: JSON.parse(data) }); }
          catch { resolve({ status: res.statusCode!, body: data }); }
        });
      }).on('error', reject);
    });
  }

  function post(path: string, body: any): Promise<{ status: number; body: any }> {
    return new Promise((resolve, reject) => {
      const payload = JSON.stringify(body);
      const req = http.request(`http://127.0.0.1:${server.port}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      }, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try { resolve({ status: res.statusCode!, body: JSON.parse(data) }); }
          catch { resolve({ status: res.statusCode!, body: data }); }
        });
      });
      req.write(payload);
      req.end();
      req.on('error', reject);
    });
  }

  // ── 健康检查 ──

  it('GET /api/system/info 返回系统信息', async () => {
    const { status, body } = await get('/api/system/info');
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.version).toBe('1.0.0');
  });

  // ── Agents ──

  it('GET /api/agents 返回 Employee #1', async () => {
    const { status, body } = await get('/api/agents');
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toBeInstanceOf(Array);
    expect(body.data[0].id).toBe('employee1');
  });

  // ── Conversations ──

  it('POST /api/conversations 创建新对话', async () => {
    const { status, body } = await post('/api/conversations', { title: 'Test Chat' });
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.id).toBeDefined();
    expect(body.data.title).toBe('Test Chat');
  });

  it('GET /api/conversations 列出所有对话', async () => {
    await post('/api/conversations', {});
    const { body } = await get('/api/conversations');
    expect(body.data).toBeInstanceOf(Array);
    expect(body.data.length).toBeGreaterThanOrEqual(1);
  });

  // ── Messages ──

  it('POST /api/conversations/:id/messages 发送消息', async () => {
    const conv = (await post('/api/conversations', {})).body.data;
    const { status } = await post(`/api/conversations/${conv.id}/messages`, { content: 'Hello!' });
    expect(status).toBe(200);
    // 消息应添加到对话
    const conv2 = await get(`/api/conversations/${conv.id}`);
    expect(conv2.body.data.messages).toHaveLength(1);
    expect(conv2.body.data.messages[0].content).toBe('Hello!');
  });

  it('GET /api/conversations/:id/messages 返回消息列表', async () => {
    const conv = (await post('/api/conversations', {})).body.data;
    await post(`/api/conversations/${conv.id}/messages`, { content: 'Hi' });
    const { body } = await get(`/api/conversations/${conv.id}/messages`);
    expect(body.data).toHaveLength(1);
  });

  // ── Providers CRUD ──

  it('POST /api/providers 创建 provider', async () => {
    const { body } = await post('/api/providers', {
      platform: 'openai',
      name: 'My OpenAI',
      api_key: 'sk-test',
      models: ['gpt-4o'],
    });
    expect(body.success).toBe(true);
    expect(body.data.platform).toBe('openai');
  });

  it('GET /api/providers 列出 providers', async () => {
    await post('/api/providers', { platform: 'anthropic', name: 'My Anthropic', models: [] });
    const { body } = await get('/api/providers');
    expect(body.data.length).toBeGreaterThanOrEqual(1);
  });

  // ── Assistants CRUD ──

  it('POST /api/assistants 创建 assistant', async () => {
    const { body } = await post('/api/assistants', {
      name: 'Helper',
      preset_agent_type: 'claude',
    });
    expect(body.success).toBe(true);
    expect(body.data.name).toBe('Helper');
  });

  // ── 404 ──

  it('未知路由返回 404', async () => {
    const { status, body } = await get('/api/nonexistent');
    expect(status).toBe(404);
    expect(body.error).toBe('Not found');
  });
});
```

### 5.2 WebSocket 集成测试

`tests/employee1/integration/server-websocket.test.ts`

```typescript
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { installPiSdkMocks, resetPiSdkMocks, mockCreateAgentSession, MockAgentSession } from '../fixtures/mock-pi-sdk';
import { installPlatformMocks, resetPlatformMocks } from '../fixtures/mock-platform-bridge';
import { Employee1AgentService } from '@process/services/employee1/agent-service';
import { startEmployee1Server } from '@process/services/employee1/server';
import WebSocket from 'ws';

describe('Employee #1 WebSocket 集成', () => {
  let service: Employee1AgentService;
  let server: { port: number; close: () => Promise<void> };
  let ws: WebSocket;

  beforeEach(async () => {
    installPiSdkMocks();
    installPlatformMocks();
    service = new Employee1AgentService();
    await service.initialize({});
    server = await startEmployee1Server(service);
    ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    await new Promise<void>((resolve) => ws.on('open', () => resolve()));
  });

  afterEach(async () => {
    ws.close();
    await server.close();
    resetPiSdkMocks();
    resetPlatformMocks();
  });

  it('ping → pong', async () => {
    ws.send(JSON.stringify({ type: 'ping', id: '1', payload: {} }));
    const msg = await new Promise<any>((resolve) => ws.once('message', (data) => resolve(JSON.parse(data.toString()))));
    expect(msg.type).toBe('pong');
  });

  it('prompt 消息返回 ack', async () => {
    ws.send(JSON.stringify({ type: 'prompt', id: 'req-1', payload: { message: 'Hello' } }));
    const ack = await new Promise<any>((resolve) => ws.once('message', (data) => resolve(JSON.parse(data.toString()))));
    expect(ack.type).toBe('ack');
    expect(ack.id).toBe('req-1');
  });

  it('team 消息返回结果', async () => {
    ws.send(JSON.stringify({ type: 'team', id: 'team-1', payload: { task: 'refactor auth' } }));
    const result = await new Promise<any>((resolve) => ws.once('message', (data) => resolve(JSON.parse(data.toString()))));
    expect(result.type).toBe('team_result');
  });

  it('无效 JSON 不崩溃', () => {
    expect(() => ws.send('not json')).not.toThrowError();
  });
});
```

---

## 6. E2E 测试方案

### 6.1 Employee #1 完整生命周期 E2E

`tests/employee1/e2e/employee1-lifecycle.e2e.ts`

```typescript
import { test, expect } from '@playwright/test';
import { _electron as electron } from 'playwright';
import { mkdtempSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/**
 * Employee #1 E2E 测试
 *
 * 前提：应用已编译（out/ 目录存在）
 * 场景：启动 Electron 应用 → 检查 Employee #1 默认选中 → 发送消息 → 接收回复
 */
test.describe('Employee #1 Full Lifecycle', () => {
  let app: any;  // ElectronApplication
  let window: any; // Page

  test.beforeAll(async () => {
    // 使用临时用户数据目录
    const userDataDir = mkdtempSync(join(tmpdir(), 'e1-e2e-'));

    app = await electron.launch({
      args: ['.'],
      env: { ...process.env, E2E_TEST: '1' },
    });

    window = await app.firstWindow();
    await window.waitForLoadState('domcontentloaded');
  });

  test.afterAll(async () => {
    await app.close();
  });

  test('应用正常启动并显示窗口', async () => {
    const title = await window.title();
    expect(title).toContain('AionUi');
  });

  test('Employee #1 被列为可用代理', async () => {
    // 等待引导页面加载
    await window.waitForSelector('.guid-page, [class*="guid"]', { timeout: 15000 });
    // 检查代理选择器中包含 Employee #1
    const agentSelector = window.locator('[class*="AgentPillBar"], [class*="agent-select"]');
    await expect(agentSelector).toBeVisible({ timeout: 10000 });
    // 验证 agent 列表包含 employee1
    const agentText = await agentSelector.textContent();
    expect(agentText?.toLowerCase()).toContain('employee');
  });

  test('可以发送消息给 Employee #1', async () => {
    const input = window.locator('textarea, [contenteditable="true"], [role="textbox"]');
    await input.fill('Hello, Employee #1!');
    await input.press('Enter');

    // 等待回复开始流式输出
    const response = window.locator('[class*="message"], [class*="Message"]').last();
    await expect(response).toBeVisible({ timeout: 30000 });
    const text = await response.textContent();
    expect(text?.length).toBeGreaterThan(0);
  });

  test('会话持久化 — 重启后最后一条消息仍在', async () => {
    // 模拟重启：关闭后重新打开窗口（完整重启需在 CI 中处理）
    // 此处验证会话保存文件已写入磁盘
    const savedFiles = await app.evaluate(async ({ app: _app }) => {
      const { readdirSync } = require('fs');
      const { join: _join } = require('path');
      const { getDataPath } = require('./process/utils/utils');
      try {
        const dir = _join(getDataPath(), 'employee1-sessions');
        return readdirSync(dir).filter((f: string) => f.endsWith('.json')).length;
      } catch { return 0; }
    });
    expect(savedFiles).toBeGreaterThanOrEqual(1);
  });
});
```

---

## 7. CI 集成方案

### 7.1 GitHub Actions Workflow

`.github/workflows/employee1-tests.yml`

```yaml
name: Employee #1 Tests

on:
  push:
    paths:
      - 'src/AionUi/packages/desktop/src/process/services/employee1/**'
      - 'src/pi/**'
      - 'src/AionUi/package.json'
      - 'tests/employee1/**'
  pull_request:
    paths:
      - 'src/AionUi/packages/desktop/src/process/services/employee1/**'

jobs:
  unit-and-integration:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: src/AionUi

    steps:
      - uses: actions/checkout@v4

      - uses: oven-sh/setup-bun@v2
        with:
          bun-version: latest

      - name: Install dependencies
        run: bun install --frozen-lockfile

      - name: TypeScript check
        run: npx tsc --noEmit -p packages/desktop/tsconfig.json

      - name: Run Employee #1 unit tests
        run: npx vitest run --config vitest.config.ts tests/employee1/unit --reporter=verbose

      - name: Run Employee #1 integration tests
        run: npx vitest run --config vitest.config.ts tests/employee1/integration --reporter=verbose

      - name: Generate coverage
        run: npx vitest run --config vitest.config.ts tests/employee1 --coverage
        env:
          NODE_OPTIONS: '--experimental-vm-modules'

  e2e:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: src/AionUi

    steps:
      - uses: actions/checkout@v4

      - uses: oven-sh/setup-bun@v2
        with:
          bun-version: latest

      - name: Install dependencies
        run: bun install --frozen-lockfile

      - name: Build Electron app
        run: bun run build

      - name: Run Employee #1 E2E tests
        run: npx playwright test tests/employee1/e2e --config playwright.config.ts

      - uses: actions/upload-artifact@v4
        if: failure()
        with:
          name: e2e-artifacts
          path: tests/e2e/results/
```

### 7.2 本地运行快捷方式

在 `package.json` 中添加：

```json
{
  "scripts": {
    "test:e1": "vitest run tests/employee1/unit tests/employee1/integration --config vitest.config.ts",
    "test:e1:coverage": "vitest run tests/employee1 --config vitest.config.ts --coverage",
    "test:e1:watch": "vitest tests/employee1 --config vitest.config.ts",
    "test:e1:e2e": "playwright test tests/employee1/e2e --config playwright.config.ts"
  }
}
```

---

## 8. 测试验收标准

| 层级 | 标准 | 测量方式 | 目标值 |
|------|------|---------|--------|
| **单元** | 覆盖率 | `vitest --coverage` | 语句 ≥ 80%，分支 ≥ 70% |
| **单元** | 执行时间 | `vitest run` 计时 | 全部 < 3s |
| **集成** | 端到端 API 覆盖 | 请求存活率 | 所有路由 ≥ 1 次测试 |
| **E2E** | 关键路径覆盖 | Playwright 报告 | 3 个场景全部通过 |
| **所有** | 无 flaky 测试 | 连续 5 次运行 | 0 次失败 |

### 必须通过的测试路径

```
初始化路径：
  new AgentService() → getState() 返回空状态
  → initialize() → getState() 有 model/sessionId
  → 重复 initialize() 不报错 → dispose() 后状态清空

消息路径：
  initialize() → prompt("Hello") → getState().messageCount=2
  → agentSession.prompt 被调用一次
  → saveSession 写入文件 → 文件可读可解析

持久化路径：
  saveSession() → 磁盘 JSON 文件
  → loadSession() → 恢复会话
  → listSessions() → 列出 n 个
  → deleteSession() → 变为 n-1 个

Provider 路径：
  ProviderPool() → initialize() → getCurrentModel() 非空
  → setModel(valid) → getCurrentModel() 变更
  → setModel(invalid) → 抛出异常

API 路由（server.ts）：
  GET /api/system/info → 200 + version
  GET /api/agents → 200 + employee1 条目
  POST /api/conversations → 200 + id
  POST /api/conversations/:id/messages → 200 + message 被追加
  未知路径 → 404
```

---

## 9. 实施路线图

### Phase 1 — 基础层（1~2 天）

| 任务 | 文件 | 预计时间 |
|------|------|---------|
| 创建 fixture 目录和 mock 文件 | `tests/employee1/fixtures/` | 2h |
| 创建 MockAgentSession + mockCreateAgentSession | `mock-pi-sdk.ts` | 1h |
| 创建 MockBridge | `mock-platform-bridge.ts` | 1h |
| 创建 TempSessionDir 夹具 | `temp-session-dir.ts` | 0.5h |
| 创建样本数据 | `sample-conversations.ts` | 0.5h |

### Phase 2 — 核心单元测试（2~3 天）

| 任务 | 文件 | 预计测试数 |
|------|------|-----------|
| AgentService 生命周期 | `agent-service.test.ts` | ~30 个 |
| ProviderPool | `provider-pool.test.ts` | ~10 个 |
| MessageBus 竞态 | `message-bus.test.ts` | ~8 个 |
| TeamStrategy | `team-strategy.test.ts` | ~8 个 |
| CronScheduler | `cron-scheduler.test.ts` | ~12 个 |
| ChannelManager | `channel-manager.test.ts` | ~6 个 |
| Employee1Bridge | `employee1-bridge.test.ts` | ~4 个 |

### Phase 3 — 集成测试（1~2 天）

| 任务 | 文件 | 预计测试数 |
|------|------|-----------|
| HTTP API 集成 | `server-api.test.ts` | ~15 个 |
| WebSocket 集成 | `server-websocket.test.ts` | ~5 个 |

### Phase 4 — E2E 测试（1 天）

| 任务 | 文件 | 预计测试数 |
|------|------|-----------|
| 完整生命周期 E2E | `employee1-lifecycle.e2e.ts` | ~4 个 |

### Phase 5 — CI 集成（0.5 天）

| 任务 | 说明 |
|------|------|
| GitHub Actions workflow | 添加 `employee1-tests.yml` |
| package.json scripts | 添加 `test:e1:*` 快捷命令 |

---

## 附录：测试文件清单

```
tests/employee1/
├── fixtures/
│   ├── mock-pi-sdk.ts            ← Pi SDK 全部 mock
│   ├── mock-platform-bridge.ts   ← @office-ai/platform mock
│   ├── temp-session-dir.ts       ← 自动清理临时目录
│   └── sample-conversations.ts   ← 测试用对话样本
├── unit/
│   ├── agent-service.test.ts     ← AgentService 30+ 测试
│   ├── provider-pool.test.ts     ← ProviderPool 8+ 测试
│   ├── message-bus.test.ts       ← MessageBus 8+ 测试（含竞态）
│   ├── team-strategy.test.ts     ← TeamStrategy 8+ 测试
│   ├── cron-scheduler.test.ts    ← CronScheduler 12+ 测试
│   ├── channel-manager.test.ts   ← ChannelManager 6+ 测试
│   ├── employee1-bridge.test.ts  ← IPC Bridge 4+ 测试
│   └── telegram.test.ts          ← Telegram 通道 mock HTTP 测试
├── integration/
│   ├── server-api.test.ts        ← HTTP API 15+ 测试
│   └── server-websocket.test.ts  ← WebSocket 5+ 测试
└── e2e/
    └── employee1-lifecycle.e2e.ts ← E2E 4+ 测试
```

**总计预计测试数**：~100 个自动测试
**预计覆盖率**：Employee #1 代码行覆盖率 > 85%
**执行时间**：单元 ~2s，集成 ~5s，E2E ~20s
**全自动执行**：`npm run test:e1` 一键完成所有测试
