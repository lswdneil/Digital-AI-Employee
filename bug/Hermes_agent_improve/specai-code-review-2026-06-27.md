# 审查报告：src/specai — Employee #1（Electron 桌面应用）

**日期**: 2026-06-27  
**审查者**: Hermes Agent (deepseek-v4-flash)  
**范围**: `packages/desktop/src/process/services/employee1/` 及其路由、编排层  
**审查文件**: 16 个核心源文件，约 6,000+ 行  
**模式**: 只分析，零修改

---

## 审查文件清单

| 文件 | 行数 | 角色 |
|------|------|------|
| `server.ts` | 1721 | HTTP+WS 主服务入口 |
| `agent-service.ts` | 981 | Pi SDK AgentSession 封装 |
| `provider-pool.ts` | 342 | LLM Provider 池 + 模型解析 |
| `guardrails.ts` | 188 | 输入/输出安全护栏 |
| `tracing.ts` | 236 | 调用链追踪 |
| `utils.ts` | 79 | UUID、body 收集等工具函数 |
| `orchestration/agent-team-engine.ts` | 165 | 团队编排引擎 |
| `orchestration/sub-agent-session.ts` | 406 | 子 Agent Session 封装 |
| `orchestration/team-strategy.ts` | 571 | 7 种协作策略实现 |
| `orchestration/message-bus.ts` | 393 | 内存+JSONL 混合消息总线 |
| `orchestration/task-system.ts` | 237 | 文件持久化 DAG 任务图 |
| `routes/conversations.ts` | 481 | 会话 CRUD + 消息路由 |
| `routes/providers.ts` | 247 | Provider CRUD + 动态发现 |
| `routes/model-discovery.ts` | 240 | 模型端点发现引擎 |
| `routes/registry.ts` | 63 | 路由注册与分发 |
| `routes/services.ts` | 383 (部分) | 路径安全、Shell、env 注入 |
| **合计** | **~6,000+** | |

---

## 🔴 关键 / 高危

### 1. `process.env` API Key 热更新无效 — 旧 key 永不刷新

**文件**: `routes/services.ts:341`

```typescript
for (const envVar of envVars) {
    if (!process.env[envVar]) { process.env[envVar] = apiKey; }
}
```

`if (!process.env[envVar])` 意味着一旦环境变量被设置（首次添加 Provider），**之后更新 API Key 永远不会覆盖旧值**。虽然 server.ts:225 在 PUT 时 `delete process.env[...]` 后重新注入，但如果两次 PUT 之间的间隔小于某个并发的 ProviderPool 加载，旧 key 仍然残留。

**影响**: 用户在 UI 中更改 API Key 后必须重启应用才能生效。除非重启，所有调用都使用旧 key。

---

### 2. `safeGetModel` 为未知 Provider 虚构 baseUrl — 完全忽略用户配置

**文件**: `provider-pool.ts:46-59`

```typescript
const dynModel = {
    id: modelId,
    name: modelId.replace(/-/g, ' ')...,
    api: 'openai-completions',
    provider,
    baseUrl: `https://api.${provider}.com/v1`,  // 完全虚构！
    compat: 'openai',
    // ...
} as unknown as Model<string>;
```

当 Pi SDK 不认识某个 Provider（如 `ollama`、`lmstudio`、`vllm`、自托管 `custom`），代码**硬编码了一个无效的 baseUrl**，用户实际配置的 `base_url` 被完全忽略。

**影响**: 自定义/本地 Provider 的 LLM 调用必然失败（连接拒绝/超时）。错误被 `safeGetModel` 的 catch 默默吞掉，只打 `console.warn`，用户完全不知道是 baseUrl 错了。

**实例**: 用户配置了 Ollama（`http://127.0.0.1:11434`），但代码生成 `https://api.ollama.com/v1`。

---

### 3. 30+ 处 `catch {}` 无声吞异常 — 调试地狱

**文件**: 遍布各模块

典型模式（server.ts 启动路径）：
```typescript
loadAssistants();         // 内部 catch {} 吞 JSON 解析失败
seedBuiltinAssistants();  // 内部 catch {} 吞文件读取失败
seedBuiltinSkills();      // 内部 catch {} 吞目录遍历错误
```

**影响**: 
- Provider 配置损坏 → 静默退到空列表 → 应用显示"无可用 LLM"但日志为空
- 会话数据损坏 → 静默恢复为空 → 用户丢失聊天记录
- 管理员不知配置有问题，诊断极度困难

**实例列表（部分）**:
| 位置 | 代码 | 后果 |
|------|------|------|
| `server.ts:210` | `catch {}` | 内置助手 JSON 解析错误静默 |
| `server.ts:363` | `catch { /* No saved */ }` | 会话文件损坏 → 静默清空 |
| `server.ts:74` | `catch { /* best effort */ }` | Provider 重载失败静默 |
| `conversations.ts:92` | `catch { res.writeHead(400) }` | 创建会话 JSON 错误只返回 400 无日志 |
| 所有 `reloadProviderPool().catch(() => {})` | 同上 | Provider 重载失败静默 |

---

### 4. 内存泄露：Tracer span 数组无上限增长

**文件**: `tracing.ts:97-98`

```typescript
startSpan(...) {
    const span: TraceSpan = { ... };
    this._spans.push(span);  // 一直 push，从不检查
    return id;
}
```

eviction 只在 `endSpan()`（行 126-128）中触发：
```typescript
if (this._spans.length > MAX_SPANS) {
    this._spans = this._spans.slice(-MAX_SPANS);
}
```
阈值是 `> 1000` 才裁。

**影响**: 如果 `startSpan` 调用后 `endSpan` 不被调用（异常路径、断开的 trace、`trace()` 方法外的直接 startSpan），数组无限增长。在长时间运行的多 Agent 协作中，大量 span 永远不会被回收。

---

### 5. 并发 Auto-Compact 导致背对背压缩风暴

**文件**: `agent-service.ts:205-218`

```typescript
if (this.session.messages.length >= MESSAGE_COMPACT_THRESHOLD
    && !this.session.isCompacting && !this._compactingPromise) {
    this._compactingPromise = (async () => {
        await this.session!.compact();
        this._compactingPromise = undefined;  // 完成后立即清空
    })();
}
```

**问题**: `_compactingPromise` 在 compact 完成后设置为 `undefined`。如果用户在 compact 刚完成就发送下一条消息，又会立即触发另一次 compact。

**影响**: 快速连续对话中，每次消息都触发 compact，导致持续的 **背对背压缩风暴**，消耗大量 token 和 LLM API 调用。应引入最小间隔（如 30 秒内不重复压缩）。

---

### 6. `execCLIAgent` 使用 `shell: true` + 标准输入注入风险

**文件**: `conversations.ts:25-40`

```typescript
function execCLIAgent(cmd: string, prompt: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const { spawn } = require('child_process');
        const proc = spawn(cmd, [], { stdio: ['pipe', 'pipe', 'inherit'],
            timeout: 120_000, shell: true });
        proc.stdin.write(prompt + '\n');
        proc.stdin.end();
    });
}
```

**问题**:
1. `shell: true` 启动子进程通过 shell 解释器
2. `prompt` 来自用户消息，没有被转义/过滤
3. `timeout` 选项在 `spawn` 中非标准（Node.js docs 说 `spawn` 的 `timeout` 在 Windows 上行为不同）

**影响**: 虽然 prompt 写入 stdin 而非 argv，但在 Windows cmd 等 shell 中特殊转义序列仍可能导致注入。

---

### 7. `readBySender` 在 Crash Recovery 中静默丢失消息

**文件**: `message-bus.ts:197-202`

```typescript
const recovered = await this.recover(recipient);
for (const m of recovered) {
    if (m.from === sender) messages.push(m)
}
// Non-matching recovered messages are lost on truncation
```

JSONL 文件在 `recover()` 中被读取后清空（`writeFile('', ...)`）。不匹配 sender 的消息被静默丢弃。

**影响**: 多 Agent 编排中，Agent 崩溃恢复后可能丢失其他 Agent 发来的指令/结果。注释说"acceptable for crash recovery"，但在生产多 Agent 场景中这是数据丢失。

---

## 🟠 中危

### 8. 静态文件目录遍历防护不完整

**文件**: `server.ts:450-466`

```typescript
const staticPath = path.join(options.staticDir, pathname === '/' ? 'index.html' : pathname.slice(1));
const resolved = path.resolve(staticPath);
if (resolved.startsWith(path.resolve(options.staticDir))) {
    const content = fs.readFileSync(resolved);
    // ...
}
```

**问题**: 在 Windows 上大小写不敏感，符号链接/目录联结（junctions）可绕过 `startsWith` 路径前缀检查。攻击者通过 `..` 或符号链接可读取 `staticDir` 之外的任意文件。

---

### 9. `collectBody` 在请求销毁后回调永不触发

**文件**: `utils.ts:56-72`

```typescript
req.on('data', (chunk) => {
    body += chunk;
    if (Buffer.byteLength(body) > maxSize) {
        aborted = true;
        req.destroy();               // 销毁连接
        res.writeHead(413 ...);
    }
});
req.on('end', () => {
    if (!aborted) cb(body);          // 如果 aborted 或 end 从未触发，cb 永不调用
});
```

**问题**: `req.destroy()` 在某些 Node.js 版本中不会触发 `'end'` 事件。客户端收到 413 后关闭连接，但服务端的 `cb` 永远不被调用。如果一个 endpoint 的 handler 依赖于 `cb` 完成（如释放锁、清理资源），这些资源会永久泄漏。

---

### 10. 会话创建时间类型不一致导致排序异常

**文件**: `server.ts:420` vs `conversations.ts:81,130,148`

```typescript
// server.ts:420 — ISO 字符串
created_at: new Date().toISOString()

// conversations.ts:81 — 数字时间戳
created_at: Date.now()
```

会话列表排序：
```typescript
const sorted = allConvs.sort(
    (a, b) => (b.modified_at || b.created_at || 0) - (a.modified_at || a.created_at || 0)
);
```

**影响**: `string - number = NaN`，排序结果不可预测。混合类型的会话在列表中顺序随机。

---

### 11. 策略自动选择正则过于宽泛 — 策略误触发

**文件**: `team-strategy.ts:41,141,243,318,373`

```typescript
// ParallelStrategy
canHandle(task: string): boolean {
    return /搜索|收集|分析所有|scan|collect|audit|analyze all|review all|check all|inspect all/i.test(task)
}
// HierarchicalStrategy
return /层次|hierarch|complex|大型|复杂|multi.?step|pipeline|multi.?stage/i.test(task)
```

**问题**:
1. 无 `\b` 单词边界 — `collect` 在 `collection` 中也匹配
2. 中文词无边界 — `复杂` 在任何上下文中都触发（"这个问题不复杂" → 触发复杂策略）
3. 策略按 `canHandle` 遍历匹配，**第一个匹配者胜出**，不比较匹配质量

**影响**: 用户说"I need to collect feedback"就触发并行策略，错误编排浪费大量 token。

---

### 12. `SelfImprovementStrategy.applyPatches` 正则注入风险

**文件**: `team-strategy.ts:552-553`

```typescript
// modify 模式
const re = new RegExp(`(## ${target}\n)([\\s\\S]*?)(?=\n## |$)`);
result = result.replace(re, `$1${patch.content}\n`);
```

**问题**: LLM 生成的 patch 内容被直接嵌入到替换字符串中。如果 LLM 输出恶意内容（$1 等特殊替换模式），可导致替换行为异常。

---

### 13. 硬编码 dev/123 管理员账户

**文件**: `server.ts:81`

```typescript
try { _userStore.createUser('dev', '123'); } catch { /* best-effort */ }
```

每次启动都创建 dev:123。如果服务暴露到非 localhost 端口（如 WebUI 模式），外部可通过弱口令登录。

---

### 14. 大量 Sync API 阻塞事件循环

**文件**: `server.ts`, `task-system.ts`, `message-bus.ts`

同步调用清单：
- `writeFileSync` — 每次 CRUD 保存
- `readFileSync` — 加载配置、读取任务文件
- `readdirSync` — 遍历技能目录、任务列表
- `renameSync` — `atomicWriteJson` 原子重命名
- `appendFileSync` — MessageBus 持久化
- `mkdirSync` — 目录创建

**影响**: 每次 Provider 保存、会话保存、MessageBus 消息持久化都阻塞事件循环数十毫秒。在高频多 Agent 编排中积累为显著的延迟 jitter。

---

### 15. 消息分页无上限限制

**文件**: `conversations.ts:354`

```typescript
const limit = parseInt(parsed.searchParams.get('page_size')
    || parsed.searchParams.get('limit') || '50', 10);
```

无 `Math.min(limit, 100)` 上限。客户端请求 `page_size=9999999` 可一次性加载所有消息，大量消息的会话中导致 OOM。

---

### 16. `_activePrompts` Concurrent Set 无过期/清理

**文件**: `conversations.ts:11,252-295`

```typescript
const _activePrompts = new Set<string>();
// ...
_activePrompts.add(conv.id);
try {
    await ctx.agentService.prompt(msg.content || '');
} finally {
    _activePrompts.delete(conv.id);
}
```

**影响**: 如果 `agentService.prompt()` 抛出可恢复的异常但 `finally` 因某种原因不执行（Node.js 进程层级的异常），或服务器突然重启，`_activePrompts` 中有残留项，该会话**永远无法再次发送消息**，直到服务器重启。

---

### 17. Pipeline 执行中 `allTools` 可能包含空字符串

**文件**: `agent-team-engine.ts:56`

```typescript
const allTools = [...new Set(agents.flatMap((a) => a.tools))];
```

如果 `SubAgentSpec.tools` 中包含空字符串，会作为有效 tool 传递给 Pi SDK session。

---

## 🟡 低危 / 代码异味

### 18. `as any` / `as unknown as` 类型断言泛滥

**文件**: 几乎所有检查过的文件

示例：
```typescript
// provider-pool.ts:59
as unknown as Model<string>

// server.ts:155
(process as any).resourcesPath

// agent-service.ts:142
model = pool.getCurrentModel(); // Model<any> | undefined

// conversations.ts 整文件
Record<string, any> 在 30+ 处使用
```

**影响**: 严重削弱 TypeScript strict 模式的价值。类型错误在运行时才能发现。

---

### 19. `require()` 混用 ESM 模块系统

**文件**: `conversations.ts:29,309`

```typescript
const { spawn } = require('child_process');
const { execSync } = require('child_process');
```

其余文件使用 ES module `import`。混用 `require` 在不支持 CJS interop 的运行时（如某些 bundler 配置）会导致崩溃。

---

### 20. 初始会话数据类型不一致（`title` vs `name`）

**文件**: `server.ts:418`

```typescript
const initialConv: ConversationStub = {
    id: generateId(),
    title: 'New Chat',    // 使用 title
    type: 'employee1',
    // ...
};
```

迁移代码处理 `title → name`，但初始欢迎会话仍然使用 `title`。在排序和显示中可能出现 `undefined`。

---

### 21. 同步文件 I/O 阻塞服务启动

**文件**: `agent-service.ts` startup 路径

`seedBuiltinSkills()` 使用 `readdirSync`、`existsSync`、`readFileSync` 扫描技能目录。这些同步操作在 `startEmployee1Server()` 的启动路径中执行，阻塞事件循环直到完成。

---

### 22. 假想函数名 `idle()` 硬编码在 system prompt 中

**文件**: `sub-agent-session.ts:281`

```typescript
const systemPrompt = this._identity
    ? `You are '${this._identity.name}', role: ${this._identity.role}. Use idle() when done with current work. You may check for new tasks.`
    : '';
```

`idle()` 函数在代码中**并不存在**。Agent 被告知调用 `idle()` 但实际应该用 `shutdown()`。这会导致 LLM 尝试调用不存在的函数。

---

### 23. 超大消息体在拒绝前已消耗大量内存

**文件**: `utils.ts:56-67`

```typescript
req.on('data', (chunk) => {
    body += chunk;  // 先拼接到内存
    if (Buffer.byteLength(body) > maxSize) {  // 再检查
        req.destroy();
```

5MB 的限制意味着攻击者可以发送接近 5MB 的数据，在被拒绝之前已经全部拼接到 `body` 字符串中。对于并发攻击，这会消耗大量内存。

---

## 汇总

| 严重度 | 数量 | 编号 | 关键影响 |
|--------|------|------|----------|
| 🔴 Critical | 7 | 1-7 | API Key 热更新失效、虚构 baseUrl、内存泄漏、静默数据丢失、注入风险 |
| 🟠 Medium | 9 | 8-16 | 安全绕过、请求挂起、排序乱序、策略误触、设计缺陷 |
| 🟡 Low/Smell | 7 | 17-23 | 类型安全、代码一致性、性能噪音 |
| **合计** | **23** | — | |

### 优先修复排序

| Priority | 问题 | 理由 |
|----------|------|------|
| **P0** | 1 - API Key 热更新无效 | 用户最常见的操作（改 Key）完全不生效，必须重启 |
| **P0** | 2 - `safeGetModel` 虚构 baseUrl | 所有自定义/本地 Provider 的 LLM 调用默默失败，完全不可用 |
| **P0** | 7 - Crash Recovery 丢失消息 | 多 Agent 编排中数据丢失导致任务失败且不可恢复 |
| **P1** | 3 - 30+ 处 `catch {}` | 所有调试困难的根源 |
| **P1** | 4 - Span 数组内存泄露 | 长运行服务 OOM 风险 |
| **P1** | 5 - 背对背压缩风暴 | 高并发对话中浪费大量 API Token |
| **P2** | 8 - 目录遍历绕过 | 暴露到外部时可被利用 |
| **P2** | 10 - 时间戳类型混乱 | 会话列表顺序随机 |
| **P3** | 11 - 策略误触发 | 错误的 Agent 编排浪费 Token |

---

## 方法论

本审查采用以下分析方法：
1. **读源码** — 逐文件读取关键模块，不依赖记忆或历史记录
2. **交叉验证** — 同一功能点跨文件追踪（如 Provider 从 UI 到 env 注入的完整路径）
3. **安全分析** — OWASP Top 10 类别覆盖（注入、失效的访问控制、安全配置错误）
4. **并发分析** — 检查共享状态、竞态条件、async 编排
5. **性能分析** — 同步 I/O、内存增长、事件循环阻塞
6. **稳健性分析** — 边界情况、异常处理、恢复路径
