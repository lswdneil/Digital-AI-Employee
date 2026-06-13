# 代码审查报告 — Employee 1

> 审查日期：2026-05-29
> 范围：`src/specai/packages/desktop/src/process/services/employee1/`
> 工具：Oh My Pi Reviewer Agent

---

## 严重问题总览

| 级别 | 数量 | 说明 |
|------|------|------|
| **P0** | 2 | 运行时崩溃，功能完全不可用 |
| **P1** | 14 | 关键业务逻辑错误，安全绕过 |
| **P2** | 11 | 潜在问题，可维护性，错误隐藏 |
| **P3** | 3 | 代码规范，微小优化 |

---

## P0 — 运行时崩溃 / 功能完全不可用

### P0-1：`server.ts` 第 605 行引用了未定义的变量 `s`

**文件：** `server.ts:605`
**代码：**
```typescript
lastError: s.lastError ?? null,
```
**问题：** 变量 `s` 未定义。此代码位于 `/api/employee1/stats` 处理器中，请求此接口时**直接抛 ReferenceError**，导致 stats 端点崩溃。`s` 应该是 `agentService`。

**修复：** 将 `s.lastError` 改为 `agentService.lastError`。

---

### P0-2：HTTP 消息发送端点是存根，不触发 LLM

**文件：** `routes/conversations.ts:100-117`
**问题：** `POST /api/conversations/:id/messages` 只把消息存入内存数组，返回固定响应 `'Message received'`，没有调用 `agentService.prompt()`。specai 前端期望这个端点触发 LLM 流式返回。

**修复：** 在此端点中调用 `agentService.prompt(msg.content)`。

---

## P1 — 关键业务逻辑错误 / 安全绕过

### P1-1：ProviderPool 构建 ModelInfo 时 provider 字段用了 UUID 而非平台名

**文件：** `provider-pool.ts:252`
**代码：**
```typescript
provider: String(entry.id ?? providerType),  // ← "p1"（UUID）
```
**问题：** 模型信息的 `provider` 字段存储的是 provider 的内部 UUID（如 `"p1"`），而不是平台名称（如 `"deepseek"`）。后续 `initialize()` 第 137 行调用 `safeGetModel(candidate.provider, candidate.id)` 时，Pi SDK 不认识 UUID，返回 `null`。

即使 DeepSeek V4 Flash 在 Pi SDK 中完全受支持，也因为传错了字段而解析失败。

**修复：** 将 `provider` 改为 `providerType`（即 `entry.platform ?? entry.type`）。

---

### P1-2：`agent-service.ts` 中 `prompt()` 的 double `endSpan` 清除错误标记

**文件：** `agent-service.ts:227-257`
**问题：** 当 `prompt()` 中发生错误时，`catch` 块调用了 `this.tracer.endSpan(traceSpanId, { error: ... })`，然后 `finally` 块**无条件地再次调用** `this.tracer.endSpan(traceSpanId, { tokens, metadata })`，未传 `error`。第二次调用覆盖了 span 的 `error` 属性为 `null`，**丢失了错误分类**，同时 duration/tokens 被重复计算。

**修复：** `finally` 块中只做资源清理（如 `_currentTraceSpanId = null`），不要再次 `endSpan`。或者在 `finally` 中使用一个 flag 判断是否已调用过 `endSpan`。

---

### P1-3：`handoffPrompt()` 绕过所有 Guardrails 和 Tracing

**文件：** `agent-service.ts:268-286`
**问题：** `handoffPrompt()` 直接调用 `this.session.prompt()`，没有经过 `guardrails.checkInput()` / `guardrails.checkOutput()`，也没有启动 tracing span。敏感内容、禁止话题、消息长度限制都可以通过此路径绕过。

**修复：** 添加 guardrail 检查和 tracing。

---

### P1-4：`handoffPrompt()` 接受任意目标身份字符串，无校验

**文件：** `agent-service.ts:268`
**问题：** `targetName` 和 `targetDescription` 直接字符串插值到系统提示词中，没有做任何转义或校验。调用者可以注入破坏性 XML 或冒充特权角色。与 `executeHandoff()` 不同（注册目标列表校验），`handoffPrompt()` 无条件信任调用者。

**修复：** 对 `targetName` 做白名单校验，或对输入进行 HTML/XML 转义。

---

### P1-5：`executeHandoff()` 跳过 Guardrail 检查

**文件：** `agent-service.ts:575-633`
**问题：** `executeHandoff()` 有 tracing 但没有 guardrail 检查。委派任务可以绕过敏感信息检测和禁止话题拦截。

**修复：** 添加 `guardrails.checkInput()` 和 `guardrails.checkOutput()`。

---

### P1-6：`dispose()` 没有停止 channelManager 和 cronScheduler

**文件：** `agent-service.ts:469-476`
**问题：** `dispose()` 只销毁了 Pi AgentSession 和事件订阅，但 `channelManager`（频道插件）和 `cronScheduler`（定时任务）继续运行，持有对已销毁 session 的引用，导致资源泄漏。

**修复：** 在 `dispose()` 中调用 `channelManager.stopAll()` 和 `cronScheduler.stopAll()`。

---

### P1-7：`injectProviderEnv` 空平台字符串产生 `_API_KEY`

**文件：** `routes/services.ts:329-343`
**问题：** 当 `platform` 和 `type` 都为空时，调用者传入空字符串 `''`，fallback 生成 `_API_KEY` 作为环境变量名。server.ts:67、server.ts:371、providers.ts:43、providers.ts:200 都使用模式 `p.platform || p.type || ''`，可产生空字符串。

**修复：** 平台名为空时 `injectProviderEnv` 提前 return。

---

### P1-8：`PROVIDER_ENV_MAP` 中 `moonshotai` 和 `moonshotai-cn` 冲突

**文件：** `routes/services.ts:317-327`
**问题：** 两个 provider 都映射到 `MOONSHOT_API_KEY`。如果用户同时配置了这两个平台（不同 API key），由于 `!process.env[envVar]` 守卫，第二个被静默忽略。

**修复：** `moonshotai-cn` 应使用不同的环境变量名，如 `MOONSHOT_CN_API_KEY`。

---

### P1-9：`process.env` 突变不可逆，无法支持 key 更新或删除

**文件：** `routes/services.ts:329-343`
**问题：** `injectProviderEnv` 直接修改 `process.env`，缺乏逆操作。`!process.env[envVar]` 守卫意味着**第一个写入的 key 永远生效**。更新 provider key（如 `PUT /api/providers/:id`）**静默失败**，因为旧 key 仍留在 `process.env` 中。删除 provider 也不清除环境变量，造成 key 泄漏。

**修复：** 使用内存 Map 而非 `process.env` 管理 API keys，或每次更新时主动 `delete process.env[envVar]` 再重新设置。

---

### P1-10：`server.ts` 第 596 行 `getGuardails` 拼写错误

**文件：** `server.ts:596`
**代码：**
```typescript
const guardrailList = agentService.guardrails?.getGuardails?.() ?? [];
```
**问题：** `getGuardails` 应该是 `getGuardrails`（少了一个 `r`）。此方法不存在，`?.()` 返回 `undefined`，`?? []` 使 guardrail 列表永远为空数组。`/api/employee1/guardrails` 和 `/api/employee1/stats` 返回的 guardrails 数据始终为空。

**修复：** 改为 `getGuardrails`。

---

### P1-11：`server.ts` catch-all `/api/fs/*` stub 遮蔽了真正的文件系统端点

**文件：** `server.ts:1069-1073`
**问题：** `if (pathname.startsWith('/api/fs/'))` 是一个 catch-all stub，放在实际处理路由**之前**。由于 dispatch 顺序问题，所有以 `/api/fs/` 开头的请求都被这个 stub 拦截，永远不会到达 `handleFsEndpoint()`。

**修复：** 移除这个重复的 catch-all block，或将其移到 `handleFsEndpoint()` 调用之后。

---

### P1-12：WebSocket prompt 自动初始化缺少 session 并发保护

**文件：** `server.ts:1200-1207`
**问题：** 当 WebSocket 收到 `prompt` 消息且 `agentService.getState().model === null` 时，代码创建新的 ProviderPool 并调用 `agentService.initialize()`。如果两个 prompt 消息并发到达，两次初始化可以**销毁对方的 session**（`initialize()` 内部先 `dispose()` 再创建）。

**修复：** 加一个初始化锁或状态标志，防止并发初始化。

---

### P1-13：`safeGetModel` 对自定义 provider 生成错误 baseUrl

**文件：** `provider-pool.ts:30-48`
**问题：** `safeGetModel` 对 Pi SDK 不认识的 provider 返回 `null`。`reload()` 在 provider 被删除后仍保留 stale 的 `currentModel` 引用。`OPENAI_COMPATIBLE_PROVIDERS` 是死代码——它定义的逻辑从未实现。

**修复：** 对于 OpenAI-compatible 的未知 provider，手动构造 Model 对象。`reload()` 中检查 provider 是否仍存在。

---

## P2 — 潜在问题 / 错误隐藏

### P2-1：`subscribe()` 在 session 为 null 时返回空函数，永久丢失监听器

**文件：** `agent-service.ts:442-449`
**问题：** 如果 `subscribe()` 在 session 创建前被调用，返回 `() => {}`。之后 session 在 `initialize()` 中创建，但调用者的监听器永远不会被附加。

**修复：** 队列化待处理的监听器，或在 session 就绪后重放。

### P2-2：`loadSession()` 吞没文件系统错误，与"session 不存在"无法区分

**文件：** `agent-service.ts:351-401`
**问题：** 文件读取错误、权限错误、路径错误全部被 `catch` 吞没并返回 `false`。调用者看到 `false` 就返回"Session not found"，无法区分真实原因。

**修复：** 区分不同类型的错误，或至少记录日志。

### P2-3：auto-compact TOCTOU 竞态

**文件：** `agent-service.ts:191-199`
**问题：** 检查 `isCompacting` 和调用 `compact()` 之间，两个并发 `prompt()` 都可以进入 compact 路径。

**修复：** 使用 `try` 原子交换或同步锁。

### P2-4：Guardrail 检查在错误路径后仍执行

**文件：** `agent-service.ts:218-226`
**问题：** `guardrails.checkOutput()` 在 try 块的最后执行。如果前面的 LLM 调用抛出异常，catch 块直接抛出，不会执行 output guardrail，但也不清理 trace span（已在 catch 中 endSpan）。

**修复：** 将 guardrail 放到 `finally` 块中，或在 catch 中也执行清理。

### P2-5：`initCronScheduler` 在 session 未就绪时启动定时任务

**文件：** `agent-service.ts:499-503`
**问题：** `startAll()` 立即生效。如果 session 尚未初始化完成，定时任务触发时抛出 "Agent not initialized" 错误。

**修复：** 延迟初始化 cron 任务，或在任务处理器中添加重试逻辑。

### P2-6：Telegram handler 没有 try/catch

**文件：** `agent-service.ts:479-496`
**问题：** `await this.prompt(msg.text)` 如果抛出异常，传播到 Telegram 库中可能导致插件崩溃。

**修复：** 添加 try/catch。

### P2-7：`initChannels` 部分失败后无法重试

**文件：** `agent-service.ts:479-496`
**问题：** 如果 `tg.initialize()` 中途失败，guard（`getPlugin('telegram')?.isRunning()`）不拦截重试，第二次调用创建新实例，第一次的资源泄漏。

**修复：** 使用布尔标志或清理失败状态。

### P2-8：`injectProviderEnv` 模糊子串匹配过于宽泛

**文件：** `routes/services.ts:336-342`
**问题：** `.includes(key)` 会导致 `"not-openai-test"` 匹配到 `openai`。匹配顺序依赖对象属性插入顺序而非匹配质量。

**修复：** 优先精确匹配，其次 `startsWith`，移除 `includes`。

### P2-9：Bedrock 凭证影响全局 AWS SDK

**文件：** `routes/services.ts:324`
**问题：** `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` 是全局 AWS SDK 默认凭证。设置后影响进程中所有 AWS 操作（S3、Lambda 等）。

**修复：** 使用 Bedrock-specific 环境变量或 SDK 配置，避免全局污染。

### P2-10：`perplexity` 内置 provider 未在 PROVIDER_ENV_MAP 中声明

**文件：** `routes/services.ts:317-327`
**问题：** `perplexity` 在 provider-registry.ts 中声明为内置 provider，但在 PROVIDER_ENV_MAP 中无条目。靠 fallback 生成的 `PERPLEXITY_API_KEY` 碰巧是正确的，但代码脆弱。

**修复：** 添加 `perplexity: ['PERPLEXITY_API_KEY']`。

### P2-11：`_allSessions` 静态缓存无限制增长

**文件：** `agent-service.ts:86`
**问题：** 静态 `Map<string, SessionInfo>` 永远不会失效。随着时间推移，session 数量无限增长。

**修复：** 添加 TTL、LRU 驱逐或显式清除方法。

---

## P3 — 代码规范 / 微小优化

### P3-1：`executeTeamTask` 的 `finally` 块中 `engine.dispose()` 可能掩盖原始错误

**文件：** `agent-service.ts:421-439`

### P3-2：`injectProviderEnv` 未检查 `PROVIDERS_WITHOUT_API_KEYS`

**文件：** `routes/services.ts:329-343`

### P3-3：重新初始化时 `promptCount` 等统计数据未重置

**文件：** `agent-service.ts:97-101`

---

## 涉及文件清单

| 文件 | 路径（相对 `src/specai/packages/desktop/src/process/services/employee1/`） |
|------|------|
| server.ts | `server.ts` |
| agent-service.ts | `agent-service.ts` |
| provider-pool.ts | `provider-pool.ts` |
| routes/services.ts | `routes/services.ts` |
| routes/conversations.ts | `routes/conversations.ts` |
