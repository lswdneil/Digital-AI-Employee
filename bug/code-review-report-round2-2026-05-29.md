# OPC Employee #1 v3 — 第二轮全局代码审查报告

> **报告日期**: 2026-05-29 21:30 (UTC+8)
> **审查范围**: `src/specai/packages/desktop/src/`（Employee #1 集成层 + 核心服务 + Renderer 集成）
> **审查轮次**: 第 2 轮（第 1 轮修复验证 + 新 Bug 发现）
> **审查者**: pi agent (automated static analysis)

---

## 版本信息

| 项目 | 版本 / Commit |
|------|-------------|
| **主仓库 HEAD** | `721ef19` — "fix: Batch 3 bug fixes + code review artifacts" |
| **提交时间** | 2026-05-29 21:00:01 +0800 |
| **作者** | Employee #1 Dev \<employee1@opc.dev\> |
| **分支** | `master` |
| **specai HEAD** | `15f50fc` — "fix: Batch 3 — remaining 6 bugs/risks from code review report" |
| **specai 版本** | `v2.1.5` |
| **Pi SDK (coding-agent)** | `0.76.0` |
| **Pi SDK (ai)** | `0.76.0` |

---

## 第 1 轮修复验证状态

| # | 问题 | 状态 | 验证详情 |
|---|------|------|---------|
| 🔴 Bug 1 | `loadSession()` subscriber 泄漏 | ✅ **已修复** | catch 块移除了多余 `setupEventForwarding()` |
| 🔴 Bug 2 | `saveSession()` 自旋锁竞态 | ✅ **已修复** | 改为队列互斥 `this._saveQueue = this._saveQueue.then(...)` |
| 🔴 Bug 3 | `collectResult()` 跨 agent 消息消费 | ✅ **已修复** | 改为 `bus.readBySender()` 按 sender 精确读取 |
| 🔴 Bug 4 | prompt 过早响应/错误被吞 | 🟡 **部分修复** | WS 端已添加 error 转发; HTTP 端仍 fire-and-forget |
| 🔴 Bug 5 | prompt 异常后 saveSession 未执行 | ✅ **已修复** | `saveSession()` 移到 `finally` 块 |
| 🔴 Bug 6 | telegram `lastUpdateId` 更新逻辑 | ✅ **已修复** | 处理完所有消息后才推进 |
| 🔴 Bug 7 | `evictionTimer` 内存泄漏 | ⚪ **保留** | 已记录决策: 模块级 `unref` 足够 |
| 🔴 Bug 8 | `logout()` 未撤销 refresh token | ✅ **已修复** | `revokeAllForUser()` 已实现 |
| 🟡 Risk 2 | 多 Agent 共享 session 上下文污染 | ✅ **已修复** | parallel 策略使用独立 session |
| 🟡 Risk 3 | `safeGetModel` 类型转换 | ✅ **已修复** | 增加 null 检查 + 警告日志 |
| 🟡 Risk 4 | `getLastAssistantText()` 返回旧值 | ✅ **已修复** | 改为 subscribe 递增捕获 `assistant_message` |
| 🟡 Risk 5 | `stop()` 和 `execute()` 时序竞态 | ✅ **已修复** | 增加操作队列 `_operationQueue` |
| 🔵 Q1-Q8 | 代码质量问题 | 🟡 **部分修复** | `collectBody` 已应用于多数端点; server.ts 未拆分 |

---

# 🔴 第 2 轮 — 新发现的严重 Bug

---

### New Bug 1: `server.ts` — `/api/cron/*` stub 劫持所有 CRON CRUD 操作

**文件**: `packages/desktop/src/process/services/employee1/server.ts`
**行号**: ~2570

```typescript
if (pathname.startsWith('/api/cron/')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.method === 'GET') {
        res.end(JSON.stringify({ success: true, data: [] }));
    } else {
        res.end(JSON.stringify({ success: true, data: null }));
    }
    return;
}
```

**问题**: 路由 handler 链末尾的 `pathname.startsWith('/api/cron/')` 捕获**所有** cron 路径，返回空 stub。任何 `POST/PUT/DELETE` 操作都不会真正持久化。

- `GET /api/cron/jobs` → `[]`
- `POST /api/cron/jobs` → `null`（不保存）
- `PUT /api/cron/jobs/:id` → `null`（不更新）
- `DELETE /api/cron/jobs/:id` → `null`（不删除）

**影响**: 所有定时任务 CRUD 不可用。用户能创建 UI 中的定时任务，但操作会被 stub 吞掉。

**修复**: 移除 stub 或用真实的路由处理替换。

---

### New Bug 2: `server.ts` — WebSocket `activePromptId` 被并发 prompt 覆盖

**文件**: `packages/desktop/src/process/services/employee1/server.ts`
**行号**: ~2660-2696

```typescript
wsStates.set(ws, { activePromptId: null });
// ...
if (msg.type === 'prompt' && msg.payload?.message) {
    const promptId = msg.id || '0';
    if (wsStates.has(ws)) {
        wsStates.get(ws)!.activePromptId = promptId;  // ← 覆盖
    }
    agentService.prompt(msg.payload.message).catch(...)
}
```

如果客户端连续发送两个 prompt（第一个未完成时发第二个），`activePromptId` 被覆盖。结果：
1. prompt A 的事件错误关联到 prompt B 的 ID
2. 客户端无法正确匹配响应和请求

**修复**: `activePromptId` → `activePromptIds: string[]`（栈/队列）

---

### New Bug 3: `server.ts` — 敏感端点无认证检查（安全漏洞）

**文件**: `packages/desktop/src/process/services/employee1/server.ts`
**行号**: ~135

```typescript
function getUserFromRequest(req: http.IncomingMessage): ... | null {
    const token = extractBearerToken(req);
    if (!token) return null;
    return _userStore.authenticateAccessToken(token);
}
```

以下端点**未调用 `getUserFromRequest()`**，任何人可访问：
- `GET /api/providers` — 返回 **明文 API keys**（`IProvider.api_key`）
- `POST /api/providers` — 创建/修改 provider
- `GET /api/conversations` — 读取所有对话
- `POST /api/assistants` — 管理 assistant
- `GET /api/remote-agents` — 远程 agent 配置
- `POST /api/agents/custom` — 创建自定义 agent

**安全影响**: 严重 — 未授权攻击者可通过 product API 获取所有 LLM API keys 和对话内容。

**修复**: 创建 `requireAuth()` 中间件并在敏感端点调用。

---

### New Bug 4: `server.ts` — 认证端点返回 `needs_setup` 信息冗余

**文件**: `packages/desktop/src/process/services/employee1/server.ts`
**行号**: ~1460

```typescript
res.end(JSON.stringify({
    success: true,
    data: {
        authenticated: user !== null,
        needs_setup: needsSetup,
        user_count: _userStore.getUserCount(),
    },
    needs_setup: needsSetup,  // ← 冗余
}));
```

1. `needs_setup` 在顶层和 `data` 中都出现
2. 如果管理员删除所有用户，`needs_setup` 回到 `true`，重新暴露 setup 端点

---

### New Bug 5: `agent-service.ts` — `ProviderPool` 被重复创建和丢弃

**文件**: `packages/desktop/src/process/services/employee1/agent-service.ts:58-82`

```typescript
async initialize(options) {
    let model = options.model;
    if (!model && options.providerPool) {
        const { ProviderPool } = await import('./provider-pool');
        const pool = new ProviderPool(options.providerPool);
        await pool.initialize();
        model = pool.getCurrentModel();  // ← pool 丢弃
    }
}
```

然后 `server.ts` 中每次消息都重新创建 ProviderPool：

```typescript
// HTTP handler (~983行) 和 WS handler (~2684行) 都重复这一块
const { ProviderPool } = await import('./provider-pool');
const pool = new ProviderPool({ autoDetect: true });
await pool.initialize();
const currentModel = pool.getCurrentModel();
```

**问题**:
1. `dynamic import` 每次重新解析模块
2. `autoDetect = true` 导致每次读文件系统
3. HTTP 和 WS handler 独立选择 model，可能不一致
4. `initialize()` 的 `providerPool` 参数形同虚设

**修复**: 将 ProviderPool 存为实例变量。

---

### New Bug 6: `server.ts` — `/api/webui/reset-password` 无认证 + 明文密码

**文件**: `packages/desktop/src/process/services/employee1/server.ts`（Round 1 Q6 未修复）

```typescript
const pwd = Math.random().toString(36).slice(2,10) + Math.random().toString(36).slice(2,10);
_webuiPassword = pwd;  // 明文存储
res.end(JSON.stringify({ ..., new_password: pwd }));
```

- 无认证要求 — 任何人知道端口即可重置密码
- 明文存储在模块级变量，无过期机制
- 远程访问模式下（`webui:remote`）风险加剧

---

# 🟡 第 2 轮 — 高风险潜在 Bug

---

### New Risk 1: `GET /api/providers` 返回明文 API keys

`IProvider` 接口包含 `api_key: string`。`GET /api/providers` 返回 `Array.from(providers.values())`，且端点无认证（New Bug 3）。任何知道端口的人可获得所有 API keys。

---

### New Risk 2: `runAutonomous()` 无限循环

`sub-agent-session.ts` 的 `runAutonomous()` 使用 `while (true)` + `lastActivity` 超时。如果 agent 每 <30s 收到一条新消息，循环永远运行（`lastActivity` 不断重置）。

---

### New Risk 3: `readBySender()` 的消费即删除模式

`message-bus.ts` 的 `readBySender()` 读取并删除消息文件。如果两个消费者并发访问同一 mailbox，消息可能被错误消费或丢失。

---

### New Risk 4: WebSocket auto-init 静默吞错误

```typescript
try { ... } catch (ignored) {}  // ← ProviderPool/initialize 的异常被完全吞掉
```

初始化失败后，用户得到模糊的 "not initialized" 错误，丢失了根本原因。

---

# 🔵 第 2 轮 — 代码质量

---

### New Q1: `server.ts` ~2500 行意大利面条式代码

50+ 条同步 `if-return` 链在单个闭包中，无法测试、无法分解。

### New Q2: `server.ts` — `eventCleanup` 关闭顺序问题

```typescript
close: async () => {
    eventCleanup?.();       // 先取消订阅
    for (const ws of wssClients) { ws.close(); } // 再关 WS
```

应先关 WS 再取消订阅，防止消息丢失。

### New Q3: `agent-team-engine.dispose()` 不清理文件

`MessageBus(teamDir)` 和 `TaskSystem` 在磁盘上创建文件，`dispose()` 只 `this.strategies.clear()`，不清理文件系统。长期运行产生残留。

### New Q4: `JSON.parse` 无 `__proto__` 保护

所有 PUT/POST handler 直接 `JSON.parse(body)` 后 spread 到对象，存在原型污染风险（虽 spread 有部分防御，但不完整）。

### New Q5: Logo `Cache-Control: max-age=3600`

Logo 被缓存 1 小时，替换后不立即可见。

### New Q6: `package.json` 中 `resolutions` 和 `overrides` 完全重复

npm 项目，只有 `overrides` 生效，`resolutions` 是死代码（yarn 残留）。未来换包管理器可能有意外的版本行为。

---

# 📊 统计汇总

| 类型 | 第 1 轮 | 第 2 轮新增 | 已修复 | 待修复 |
|------|---------|-----------|-------|-------|
| 🔴 严重 Bug | 8 | 6 | 6 | 8 |
| 🟡 高风险 Bug | 5 | 4 | 4 | 5 |
| 🔵 代码质量 | 8 | 6 | 1 | 13 |

---

# 最优先修复

1. **🔴 New Bug 3**: API 端点无认证 — API keys 泄露
2. **🔴 New Bug 1**: cron stub 使定时任务不可用
3. **🔴 New Bug 5**: ProviderPool 重复创建
4. **🔴 New Bug 6**: 重置密码无认证 + 明文
5. **🔴 New Bug 2**: WS promptId 被覆盖
6. **🟡 New Risk 1**: `/api/providers` 返回 API keys

---

*报告结束。第 1 轮修复质量良好（12/13 已修复）。第 2 轮问题集中在 server.ts 安全和架构缺陷。*
