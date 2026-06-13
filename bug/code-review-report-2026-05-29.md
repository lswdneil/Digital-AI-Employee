# OPC Employee #1 v3 — 全局代码审查报告

> **报告日期**: 2026-05-29 16:13 (UTC+8)
> **审查范围**: `src/specai/packages/desktop/src/`（Employee #1 集成层 + 核心服务）
> **审查者**: pi agent (automated static analysis)
> **仓库根目录**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3`

---

## 版本信息

| 项目 | 版本 / Commit |
|------|-------------|
| **specai** | `v2.1.5` — commit `0a97925` (2026-05-29) |
| **Pi SDK (ai)** | `0.76.0` (`@earendil-works/pi-ai`) |
| **Pi SDK (coding-agent)** | `0.76.0` (`@earendil-works/pi-coding-agent`) |
| **Pi (submodule)** | `b85bf65` |
| **主仓库 HEAD** | `07b846e` — "docs: add HANDOFF.md — today's Phase 1-3 completion summary" |
| **分支** | `master` |
| **作者** | Employee #1 Dev \<employee1@opc.dev\> |

### 未跟踪的文件

```
acpx-prompt-autonomous.txt
acpx-prompt-compact.txt
acpx-prompt-fix-collectbody.txt
acpx-prompt-perf-mon.txt
acpx-prompt-self-improve.txt
acpx-prompt-skill-loading-v2.txt
acpx-prompt-skill-loading.txt
acpx-prompt-task-system.txt
```

---

## 统计概览

| 严重等级 | 数量 | 说明 |
|---------|------|------|
| 🔴 **严重 Bug** | 8 | 运行时崩溃、数据丢失、安全漏洞 |
| 🟡 **高风险潜在 Bug** | 5 | 条件竞争、资源泄漏、逻辑错误 |
| 🔵 **代码质量问题** | 8 | 架构、类型安全、可维护性 |

---

# 🔴 严重 Bug（必须立即修复）

---

### Bug 1: `agent-service.ts` — `loadSession()` 恢复逻辑导致 Subscriber 泄漏

**文件**: `src/specai/packages/desktop/src/process/services/employee1/agent-service.ts`  
**行号**: ~225–267 (loadSession 方法)  
**引入 Commit**: TBD (employee1 integration 初始代码)

**问题描述**:

```typescript
// 以下代码位于 loadSession() 的 catch 块
this.session = oldSession;
this.subscriberCleanup = oldCleanup;
if (oldSession && oldCleanup) {
    this.setupEventForwarding();  // ← BUG！创建第二个订阅
}
```

`setupEventForwarding()` 内部调用 `this.session.subscribe(listener)` 并**覆盖** `this.subscriberCleanup`。在恢复路径中：
1. `this.subscriberCleanup = oldCleanup` — 赋值旧订阅的清理函数
2. `this.setupEventForwarding()` — 在 oldSession 上创建**新订阅**，将 `subscriberCleanup` 覆盖为新订阅的清理函数
3. 旧订阅（`oldCleanup`）被遗忘，永远无法 unsubscribe

**影响**: 每次 `loadSession()` 失败恢复时泄漏一个 event subscriber。多次失败后 Subscriber 累积导致：
- 事件重复触发（每个事件渲染器收到 N 份拷贝）
- 内存泄漏
- 订阅者回调中的副作用重复执行

**修复方案**: 移除 catch 块中的 `this.setupEventForwarding()`：

```typescript
// 正确代码
this.session = oldSession;
this.subscriberCleanup = oldCleanup;
// 不需要调用 setupEventForwarding() — oldCleanup 仍持有旧 session 的有效订阅
```

---

### Bug 2: `agent-service.ts` — `saveSession()` 自旋锁竞态（可能死锁）

**文件**: `src/specai/packages/desktop/src/process/services/employee1/agent-service.ts`  
**行号**: 169–192

**问题描述**:

```typescript
async saveSession(): Promise<void> {
    while (this._saveLock) {
        await this._saveLock;  // ← 危险：等待一个 Promise
    }

    let unlock: () => void;
    this._saveLock = new Promise<void>((resolve) => { unlock = resolve; });
    try {
        // ... write file ...
    } finally {
        this._saveLock = null;  // ← 重置为 null
        unlock!();              // ← resolve Promise
    }
}
```

这是"自旋锁"模式，存在两个竞态窗口：

**窗口 A**（两个调用同时进入）：
1. T1: `_saveLock` 为 null，跳过 while，设置 `_saveLock`
2. T2: `_saveLock` 为 null，跳过 while，设置 `_saveLock`（覆盖 T1 的）
3. T1 和 T2 同时写入文件 → **文件损坏**
4. T1 完成，`_saveLock = null`，`unlock()` 但 resolve 的是谁的 Promise？未定义

**窗口 B**（unlock 未定义）：
1. `let unlock: () => void;` 声明但未初始化
2. 如果在 `_saveLock = new Promise(...)` 执行前抛出异常（如 OOM），`unlock` 保持 `undefined`
3. `unlock!()` 在 finally 块抛出 `TypeError: unlock is not a function`

**影响**: 并发 saveSession 调用导致文件数据损坏或未捕获的 TypeErrors。

**修复方案**: 使用线程安全的互斥模式：

```typescript
private saveLock: Promise<void> = Promise.resolve();

async saveSession(): Promise<void> {
    let release: () => void;
    await (this.saveLock = new Promise<void>(resolve => { release = resolve; }));
    try {
        // ... critical section ...
    } finally {
        release!();
    }
}
```

或者使用 `@shopify/semaphore` 等库。

---

### Bug 3: `team-strategy.ts` — `collectResult()` 在多 agent 场景下读取错乱

**文件**: `src/specai/packages/desktop/src/process/services/employee1/orchestration/team-strategy.ts`  
**行号**: 218–222（collectResult 函数）、120–155（ReviewStrategy.execute）

**问题描述**:

```typescript
async function collectResult(bus: MessageBus, agentName: string): Promise<string> {
    const messages = await bus.read('orchestrator');  // ← 读取并删除所有消息
    const msg = messages.find((m) => m.from === agentName && m.type === 'result');
    // ...
}
```

`MessageBus.read()` 删除所有消息文件。在 `ReviewStrategy` 中：

```typescript
const implSummary = await collectResult(bus, implementer.name);
// ...
const reviewSummary = await collectResult(bus, reviewer.name);
```

如果 implementer 和 reviewer 的消息同时到达（或网络延迟导致消息乱序），第二次 `collectResult()` 可能已经找不到 reviewer 的消息（被第一次读取删除了）。或者更糟：reviewer 的结果误读了 implementer 的结果。

**并行策略 (ParallelStrategy)** 中问题最严重，所有 agent 的结果可能被一个 `collectResult` 调用全部消费，其他 agent 的结果丢失。

**影响**: 团队任务结果丢失 → 下游 agent 无法获取上游结果 → 任务失败。

**修复方案**: `collectResult` 应该等目标 agent 的消息到达（而不是一次读取），或使用基于 ID 的精确匹配而非 find()。

---

### Bug 4: `server.ts` — `POST /api/conversations/:id/messages` 过早响应，无法报告错误

**文件**: `src/specai/packages/desktop/src/process/services/employee1/server.ts`  
**行号**: 约 640–680

**问题描述**:

```typescript
// 立即返回 HTTP 200
res.writeHead(200, { 'Content-Type': 'application/json' });
res.end(JSON.stringify({ success: true, data: { msg_id: generateId(), ok: true } }));

// 异步执行，不等待
agentService.prompt(content).catch((err: Error) => {
    console.error('[Employee1Server] prompt error:', err);  // ← 错误被静默吞掉
});
```

HTTP 响应在 `agentService.prompt()` 完成前发送。如果 prompt 失败（provider 未初始化、API key 无效、网络超时等），**客户端收到 "ok"** 但并不知道实际执行失败。

- 前端 WebSocket 等待 event 但永远收不到
- 前端只能通过超时判断失败（糟糕的用户体验）
- 错误日志只有 `console.error`，没有上报 Sentry

**影响**: 用户发送消息后看到"成功"但 Agent 没有回复，糟糕的 UX。

**修复方案**:
1. 选项 A: 在 prompt 完成后返回（同步模式）
2. 选项 B: 返回一个 promptId，前端通过 WebSocket 监听 `prompt_error` 事件
3. 选项 C: 至少通过 Sentry/bridge event 上报错误

---

### Bug 5: `agent-service.ts` — prompt 异常后 `saveSession()` 未执行

**文件**: `src/specai/packages/desktop/src/process/services/employee1/agent-service.ts`  
**行号**: 108–128

**问题描述**:

```typescript
try {
    await this.session.prompt(message, { images });
} catch (err) {
    this.errorCount++;
    this.lastError = String(err);
    throw err;  // ← 抛出异常，跳过后面的代码
} finally {
    // 统计信息更新（正确放到了 finally）
    this.promptCount++;
    this.totalLatencyMs += (performance.now() - t0);
    this.totalTokens += message.length * 2;
}

// ← 如果 prompt 抛异常，以下代码永不执行
await this.saveSession().catch((err) => {
    console.error('[Employee1AgentService] Auto-save failed:', err);
});
```

当 `session.prompt()` 抛出异常时（网络超时、API 400/500、认证失效），`throw err` 导致控制流直接跳转到调用方的 catch 块。**用户的消息和中间状态没有被持久化**。

**影响**: 任何导致 prompt 失败的场景都意味着用户消息丢失。返回后用户看到一条消息重发，但对话上下文已丢失。

**修复方案**:

```typescript
try {
    await this.session.prompt(message, { images });
} catch (err) {
    this.errorCount++;
    this.lastError = String(err);
    throw err;
} finally {
    this.promptCount++;
    this.totalLatencyMs += (performance.now() - t0);
    this.totalTokens += message.length * 2;
    // 将 saveSession 移到 finally 块
    await this.saveSession().catch(...)
}
```

---

### Bug 6: `telegram.ts` — `lastUpdateId` 更新逻辑导致消息丢失

**文件**: `src/specai/packages/desktop/src/process/services/employee1/channels/telegram.ts`  
**行号**: 92–100

**问题描述**:

```typescript
for (const update of (data.result || []) as TgUpdate[]) {
    if (update.update_id >= this.lastUpdateId) {
        this.lastUpdateId = update.update_id  // ← 每次更新
    }
    // 处理消息...
}
```

Telegram Bot API 要求下次请求时 `offset = max(update_id) + 1`。但这段代码在**处理每个 update 时都更新 `lastUpdateId`**。如果 Telegram 返回 `[100, 101, 99]`：

1. update 100: `lastUpdateId = 100`
2. update 101: `lastUpdateId = 101`
3. update 99: `lastUpdateId >= 99` → 更新为 101（保持 101）
4. 下次请求 `offset = 102` — 但 update 99 已经处理完了

更严重的问题：如果在处理 update 100 时 `this.messageHandler(msg)` 抛异常或 timeout，`lastUpdateId` 已经更新为 100。下次轮询 `offset=101`，update 100 永远不会被重试 -> **消息永久丢失**。

**影响**: 部分 Telegram 消息被跳过（失败后没有重试机制）。

**修复方案**:

```typescript
let maxUpdateId = this.lastUpdateId;
for (const update of data.result || []) {
    if (update.update_id > maxUpdateId) maxUpdateId = update.update_id;
    // ... 处理消息，如果在处理过程中出错，不更新 lastUpdateId ...
}
this.lastUpdateId = maxUpdateId;  // 全部处理成功后才推进
```

---

### Bug 7: `message-bus.ts` — `evictionTimer` 内存泄漏

**文件**: `src/specai/packages/desktop/src/process/services/employee1/orchestration/message-bus.ts`  
**行号**: 约 100–110

**问题描述**:

```typescript
let evictionTimer: ReturnType<typeof setInterval> | null = null;
function ensureEvictionScheduled(): void {
    if (evictionTimer) return;
    evictionTimer = setInterval(evictStaleProtocolStates, 60_000);
    if (evictionTimer && typeof evictionTimer.unref === 'function') {
        evictionTimer.unref();
    }
}
```

`evictionTimer` 是模块级变量，一旦 `requestShutdown()` 或 `requestApproval()` 被调用，timer 就会创建并永远运行。即使所有 `Protocol` 实例都被 GC，timer 仍然每 60 秒扫描 `protocolStates` Map（此时可能为空）。

`unref()` 允许 Node 进程退出，但 timer 仍然持有对闭包的引用，阻止模块被完全回收。

**影响**: 虽然不致命（unref 后不影响进程退出），但仍造成不必要的 CPU 使用和潜在的引用泄漏。

**修复方案**: 将 eviction 放在 `Protocol` 实例上：

```typescript
class Protocol {
    private evictionTimer: ReturnType<typeof setInterval> | null = null;
    
    private ensureEvictionScheduled(): void {
        if (this.evictionTimer) return;
        this.evictionTimer = setInterval(() => this.evictStale(), 60_000);
    }
    
    destroy(): void {
        if (this.evictionTimer) {
            clearInterval(this.evictionTimer);
            this.evictionTimer = null;
        }
    }
}
```

---

### Bug 8: `auth.service.ts` — `logout()` 未撤销 refresh token

**文件**: `src/specai/packages/desktop/src/process/services/employee1/auth/auth.service.ts`  
**行号**: 约 210

**问题描述**:

```typescript
logout(userId: string): void {
    this.authService.logout(userId);  // ← 委托给 AuthService
}
```

在 `AuthService` 中没有看到 `logout()` 的具体实现将用户的所有 refresh token 标记为 revoked。如果实现仅清空客户端 token（而不是服务端撤销），则已注销用户的 refresh token 仍然有效，可被用于获取新的 access token。

**安全影响**: 无法真正注销用户 — 攻击者劫持 refresh token 后即使原始用户注销也能持续访问。

**修复方案**: `logout()` 应查询 `tokenRepo.findByUserId()` 并将所有令牌标记为 revoked。

---

# 🟡 高风险潜在 Bug

---

### Risk 1: `server.ts` — CRUD API 端点缺乏请求体大小限制

**文件**: `src/specai/packages/desktop/src/process/services/employee1/server.ts`  
**影响端点**: 所有 POST/PUT/PATCH 使用 `let body = ''; req.on('data', ...)` 的方式

大部分端点直接拼接请求体到字符串，没有大小限制。只有 `/api/auth/login` 等少数端点使用了 `collectBody()`（从 `utils.ts` 导入的带 5MB 限制的函数）。

```typescript
// 不安全模式（代码中约 15 个端点使用此模式）
let body = '';
req.on('data', (chunk) => (body += chunk));
req.on('end', () => { ... });

// 安全模式（仅登录、重置密码等少数端点使用）
collectBody(req, res, (body) => { ... }, { maxSize: 5 * 1024 * 1024 });
```

**影响**: 攻击者可发送几百 MB 的请求体，消耗服务器内存导致 OOM。

**修复方案**: 所有包含 `req.on('data', ...)` 的端点替换为 `collectBody()`。

---

### Risk 2: `agent-team-engine.ts` — 多 Agent 共享 `SubAgentSession` 导致上下文污染

**文件**: `src/specai/packages/desktop/src/process/services/employee1/orchestration/agent-team-engine.ts`  
**行号**: 48–79

```typescript
const rootSession = new SubAgentSession({
    name: '',
    messageBus: this.bus,
    sessionOptions: { model: this.model, cwd: process.cwd() },
    tools: allTools,
});

try {
    const results = await strategy.execute(agents, this.bus, (spec) => {
        rootSession.name = spec.name;  // 只是改名
        return rootSession;            // 每次都返回同一个 session
    });
```

**问题**: `SequentialStrategy` 和 `ParallelStrategy` 中所有 agent 共享同一个 `SubAgentSession`。底层 Pi `AgentSession` 是有状态的 — 它积累消息历史。

1. analyzer 执行后，其消息历史保留在 session 中
2. implementer 执行时看到的上下文包含 analyzer 的所有对话
3. tester 执行时看到 analyzer + implementer 的对话

对于 review/chained 任务，这可能是有意行为。但对于 `ParallelStrategy`，所有 agent **同时**共享同一个 session，prompts 互相交错，结果完全不可预测。

而 `AutonomousStrategy` 却正确地使用独立 session（`new SubAgentSession({...})`），造成不一致。

**修复方案**:
- `SequentialStrategy`: 可以共享 session（有意识的行为）
- `ParallelStrategy`: 必须为每个 agent 创建独立的 SubAgentSession（或至少独立的 Pi AgentSession session）
- `ReviewStrategy`: 应该共享 session 以便 reviewer 看到 implementer 的完整上下文

---

### Risk 3: `provider-pool.ts` — `safeGetModel()` 类型转换在运行时可能抛出异常

**文件**: `src/specai/packages/desktop/src/process/services/employee1/provider-pool.ts`  
**行号**: 21–28

```typescript
export function safeGetModel(provider: string, modelId: string): Model<string> | null {
    try {
        const model = (getModel as (p: string, m: string) => Model<string>)(provider, modelId);
        return model;
    } catch {
        return null;
    }
}
```

**风险**:
1. 类型断言 `(getModel as (p: string, m: string) => Model<string>)` 在编译时生效，但如果 Pi SDK 的 `getModel` 签名改变（比如增加第三个必需参数），运行时行为不确定
2. `getModel` 如果因为 model 未注册等原因抛出异常，`catch` 能兜底。但如果 `getModel` 返回 `undefined`（而非抛出），代码返回 `undefined` 而非 `null`，调用方 `if (!model)` 仍能正确处理，但 `Model<string>` 类型约束被突破
3. `PLATFORM_TO_PI_PROVIDER` 映射不完整 — 新增的 provider 类型需要手动添加，否则 fallthrough 到原始的 provider id，Pi 可能无法识别

**修复方案**: 增加完整映射并添加运行时日志：

```typescript
export function safeGetModel(provider: string, modelId: string): Model<string> | null {
    try {
        const piProvider = PLATFORM_TO_PI_PROVIDER[provider] ?? provider;
        const model = (getModel as Function)(piProvider, modelId);
        if (!model) {
            console.warn(`[ProviderPool] Model "${modelId}" not found for provider "${piProvider}"`);
            return null;
        }
        return model as Model<string>;
    } catch (err) {
        console.warn(`[ProviderPool] getModel failed:`, err);
        return null;
    }
}
```

---

### Risk 4: `sub-agent-session.ts` — `execute()` 使用 `getLastAssistantText()` 可能返回旧结果

**文件**: `src/specai/packages/desktop/src/process/services/employee1/orchestration/sub-agent-session.ts`  
**行号**: 90–102

```typescript
const unsub = session.subscribe((event) => {
    if (event.type === 'agent_end') {
        resultContent = session.getLastAssistantText() ?? '(no response)';
    }
});

try {
    await session.prompt(task);
} finally {
    unsub();
}
```

**问题**: 由于 session 是共享的（见 Risk 2），如果正在执行的 prompt 恰好在前一个 prompt 的 `agent_end` 事件之后开始但在新的 `agent_end` 之前，`getLastAssistantText()` 返回的是**上一个 agent 的最后一条助手消息**。

即使 session 不共享，`agent_end` 事件和处理 `prompt()` resolve 之间也有微小的时序窗口，`getLastAssistantText()` 可能返回了新的消息。

**更可靠的方案**：

```typescript
let resultContent = '';
const unsub = session.subscribe((event) => {
    if (event.type === 'agent_end') {
        resultContent = event.lastText ?? session.getLastAssistantText() ?? '(no response)';
    }
});
```

如果 Pi SDK 的 `agent_end` 事件不包含 `lastText` 字段，需要在 subscribe 回调中直接捕获消息内容，而非事后通过 session 访问。

---

### Risk 5: `sub-agent-session.ts` — `stop()` 和 `execute()` 之间的时序竞态

**文件**: `src/specai/packages/desktop/src/process/services/employee1/orchestration/sub-agent-session.ts`  
**行号**: 76–78、145–149

```typescript
// execute():
await this.stop();  // abort in-flight
await this.ensureSession();  // lazy create
const session = this._session!;
// ...
await session.prompt(task);

// stop():
async stop(): Promise<void> {
    if (!this._session) return;
    await this._session.abort().catch(() => {});  // ← catch 吞掉所有错误
}
```

如果 `execute()` 正在执行 `session.prompt(task)` 的同时 `stop()` 被调用（从另一个 agent 的转换中），时序可能为：
1. 线程 A: `await session.prompt(task)` — 开始执行
2. 线程 B: `await this.stop()` — `this._session.abort()` 取消 prompt A
3. 线程 A: `session.prompt(task)` 因为 abort 抛出异常，但被 session 内部捕获？
4. 或线程 A 的 catch 没有正确处理 abort 信号

如果 Pi SDK 的 `abort()` 在 `prompt()` 正在进行时调用，`prompt()` 会抛出一个 `AbortError`。如果这个异常没有被 `execute()` 正确处理，会导致未捕获的 Promise rejection。

---

# 🔵 代码质量 & 架构问题

---

### Q1: `agent-service.ts` — totalTokens 伪度量

**文件**: `agent-service.ts:120`

```typescript
this.totalTokens += message.length * 2;  // 字符长度 × 2
```

这是对 token 消耗的粗糙估算。对于中文、代码、特殊字符（emoji）完全不准确。应该使用 Pi SDK 提供的 token 计数 API。

**建议**: 查找 Pi SDK 是否暴露 `session.getTokenUsage()` 或类似方法，使用真实计数。

---

### Q2: `server.ts` — 单文件 2500+ 行，违反单一职责原则

**文件**: `server.ts` — 2546 行

该文件包含：
- HTTP 服务器创建与生命周期管理
- 50+ 路由 handler（认证、provider、assistant、conversation、MCP、cron、文件服务）
- WebSocket 服务器与客户端管理
- JSON 文件持久化（saveProviders、saveAssistants 等）
- 数据初始化（seedBuiltinAssistants）
- Logo 文件目录查找

**建议**: 按领域拆分为：
- `routes/auth.ts` — 认证路由
- `routes/providers.ts` — provider CRUD
- `routes/assistants.ts` — assistant CRUD
- `routes/conversations.ts` — 对话路由
- `routes/agents.ts` — agent CRUD
- `ws-handler.ts` — WebSocket 管理

---

### Q3: `team-strategy.ts` — `SelfImprovementStrategy.applyPatches()` 正则替换脆弱

**文件**: `team-strategy.ts:332-360`

```typescript
private applyPatches(context: string, patches: SkillPatch[]): string {
    let result = context;
    for (const patch of patches) {
        const target = this.escapeRegex(patch.target);
        switch (patch.type) {
            case 'modify': {
                const re = new RegExp(`(## ${target}\\n)([\\s\\S]*?)(?=\\n## |$)`);
                result = result.replace(re, `$1${patch.content}\n`);
                break;
            }
            case 'delete': {
                const re = new RegExp(`## ${target}\\n[\\s\\S]*?(?=\\n## |$)`);
                result = result.replace(re, '');
                break;
            }
        }
    }
    return result.trim();
}
```

**问题**:
1. 如果文档中有多个同名的标题，`replace` 只替换第一个
2. 如果 section 内容包含 `##` 子标题，正则提前终止
3. 如果 section 是文档的最后一部分，`(?=\\n## |$)` 边界匹配正确，但如果 `\n## ` 后没有空格（如 `\n##Title`），匹配失败
4. 删除操作会留下空行

**建议**: 使用基于行的解析器 + 可逆转换（如 markdown AST）。

---

### Q4: `team-strategy.ts` — 策略选择基于脆弱的关键词匹配

```typescript
canHandle(task: string): boolean {
    return /重构|重写|迁移|refactor|rewrite|migrate|implement|create|build|setup|搭建|实现|创建/i.test(task)
}
```

**问题**:
- 中英文混合关键词覆盖不全
- 复杂任务可能匹配多个策略（如"review all files and refactor"同时匹配 ParallelStrategy 和 ReviewStrategy）
- 默认 fallback 到 SequentialStrategy（没有重试或优雅降级）

**建议**: 使用 LLM 选择策略（如 "Classify the following task into one of: sequential, parallel, review, autonomous, self-improvement"），或支持策略组合（先 parallel 搜集信息，再 sequential 执行）。

---

### Q5: `provider-pool.ts` — 硬编码模型列表会迅速过时

```typescript
const platformModels: Record<string, string[]> = {
    openai: ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'gpt-3.5-turbo'],
    anthropic: ['claude-sonnet-4-20250514', 'claude-3-5-sonnet-latest', ...],
    // ...
};
```

这些值在 2026 年 5 月 29 日硬编码，很快会过时。新模型（如 GPT-5、Claude-5）需要手动更新。

**建议**: 
1. 调用 provider 的真实 `/v1/models` API 获取模型列表
2. 或从 Pi SDK 的 model registry 动态获取
3. 至少添加一个 "refresh models" 按钮触发重新获取

---

### Q6: `server.ts` — 明文密码在日志和环境变量中可见

```typescript
// POST /api/webui/reset-password
const pwd = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
_webuiPassword = pwd;
res.end(JSON.stringify({ success: true, data: { new_password: pwd }, new_password: pwd }));
```

- 密码以明文存储在 `_webuiPassword` 变量中
- 以明文通过 HTTP 传输（即使是 localhost）
- 没有指示用户立即更改密码
- `_webuiPassword` 永远不会被清理或过期

**建议**: 使用 bcrypt/scrypt 哈希后存储，通过 HTTPS 传输，设置密码过期策略。

---

### Q7: 类型安全 — 多处 `any` / `as unknown as` 绕过类型系统

**关键位置**:

1. `provider-pool.ts:128`:
   ```typescript
   const configAccess = ProcessConfig as unknown as { get(...): ...; set(...): ... };
   ```

2. `server.ts` 中大量 `JSON.parse(body)` 后未做 Zod/io-ts 验证：
   ```typescript
   const data = JSON.parse(body);  // 类型是 any
   const agent: ICustomAgent = {
       id: generateId(),
       name: data.name || '',  // 无类型安全
       // ...
   };
   ```

3. `server.ts` 中的 `platformModels`：
   ```typescript
   const p = (platform || '').toLowerCase();
   const models = platformModels[p] || ['model-1', ..., 'model-4'];  // fallback 到占位符
   ```

**建议**: 引入 Zod 或 TypeBox 对 API 请求体做运行时验证。

---

### Q8: `cron-scheduler.ts` — 缺少持久化和进程间同步

**文件**: `cron-scheduler.ts`

- 所有 cron 任务在内存中（`Map<string, CronTask>`），应用重启后丢失
- `addTask` 不会将任务保存到磁盘
- Electron 多窗口场景下（如果未来支持），多个进程会各自运行相同的 cron 调度
- `startTimer` 没有处理 `setInterval` 漂移（长运行任务可能导致下一次执行立即开始）

**建议**:
1. 将任务持久化到 SQLite 或 JSON 文件
2. 使用 `node-cron` 而非 `setInterval`（支持精确的 cron 表达式）
3. 使用单独的调度进程或 IPC 锁定

---

## 附件：审查文件清单

| 文件路径 | 行数 | 严重问题数 |
|---------|------|-----------|
| `.../employee1/agent-service.ts` | ~350 | 4 |
| `.../employee1/server.ts` | ~2546 | 3 |
| `.../employee1/provider-pool.ts` | ~180 | 1 |
| `.../orchestration/message-bus.ts` | ~160 | 2 |
| `.../orchestration/sub-agent-session.ts` | ~185 | 2 |
| `.../orchestration/task-system.ts` | ~220 | 0 |
| `.../orchestration/team-strategy.ts` | ~430 | 2 |
| `.../orchestration/agent-team-engine.ts` | ~155 | 1 |
| `.../channels/channel-plugin.ts` | ~85 | 0 |
| `.../channels/telegram.ts` | ~195 | 1 |
| `.../channels/cron-scheduler.ts` | ~130 | 1 |
| `.../auth/auth.service.ts` | ~240 | 1 |
| `.../auth/user-store.ts` | ~105 | 0 |
| `.../auth/password.ts` | ~75 | 0（正确使用了 timingSafeEqual） |
| `.../employee1/utils.ts` | ~95 | 0 |
| `.../employee1Bridge.ts` | ~105 | 0 |
| `.../employee1/channels/` | ~380 | 1 |
| `.../employee1/auth/` | ~420 | 1 |

---

*报告结束。以上分析基于静态代码审查生成，建议逐条修复后进行集成测试验证。*
