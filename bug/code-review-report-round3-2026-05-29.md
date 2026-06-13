# OPC Employee #1 v3 — 第三轮全局代码审查报告

> **报告日期**: 2026-05-29 (UTC+8)
> **审查范围**: `packages/desktop/src/process/services/employee1/`（Employee #1 集成层 + 核心服务 + Renderer 集成）
> **审查轮次**: 第 3 轮（第 2 轮修复验证 + 新 Bug 发现）
> **审查者**: pi agent (automated static analysis)

---

## 版本信息

| 项目 | 版本 / Commit |
|------|-------------|
| **specai HEAD** | `4f95fcc` — "fix: Round 2 code review — 6 security/config bugs + tests" |
| **提交时间** | 2026-05-29 (UTC+8) |
| **作者** | Employee #1 Dev |
| **分支** | `master` |
| **Pi SDK (coding-agent)** | `0.76.0` |
| **审查文件** | `server.ts` (2848 行), `agent-service.ts` (372 行), `provider-pool.ts` (250 行), `server.test.ts` (377 行) |

---

## 第 2 轮修复验证状态

| # | 问题 | 状态 | 验证详情 |
|---|------|------|---------|
| 🔴 New Bug 1 | `/api/cron/*` stub 劫持所有 CRON CRUD 操作 | ✅ **已修复** | 替换为真实 GET/POST/PUT/DELETE 路由，JSON 文件持久化 (`employee1-cron-jobs.json`) |
| 🔴 New Bug 2 | WebSocket `activePromptId` 被并发 prompt 覆盖 | ✅ **已修复** | 改为 `activePromptIds: string[]` 栈结构；但栈语义 (pop) 仍有问题（见 New Bug 9） |
| 🔴 New Bug 3 | 敏感端点无认证检查（安全漏洞） | ✅ **已修复** | `requireAuth()` 中间件应用于 11 个敏感端点 |
| 🔴 New Bug 4 | 认证端点返回 `needs_setup` 信息冗余 | ✅ **已修复** | 移除顶层 `needs_setup` 和冗余 `is_authenticated` |
| 🔴 New Bug 5 | `ProviderPool` 被重复创建和丢弃 | 🟡 **部分修复** | 新增 `this.providerPool` 实例变量存储 pool；但 auto-init 路径丢失 auto-detect（见 New Bug 7） |
| 🔴 New Bug 6 | `/api/webui/reset-password` 无认证 + 明文密码 | ✅ **已修复** | 添加 `requireAuth()`；但仍为模块级明文变量 |
| 🟡 New Risk 1 | `GET /api/providers` 返回明文 API keys | ✅ **已修复** | 端点已加 `requireAuth()` |
| 🟡 New Risk 4 | WebSocket auto-init 静默吞错误 | 🔴 **未修复** | `catch (ignored) {}` 仍然存在（行 ~2810） |

---

# 🔴 第 3 轮 — 新发现的严重 Bug

---

### New Bug 7: Auto-init 丢失 ProviderPool auto-detect 能力（回归 Bug）

**文件**: `server.ts:1015-1022`, `server.ts:2800-2806`, `agent-service.ts:75-82`

**修复前的 auto-init 逻辑**（Round 2 前，以 HTTP handler 为例）:

```typescript
// 旧代码 — 会 auto-detect 用户的 provider 配置
const { ProviderPool } = await import('./provider-pool');
const pool = new ProviderPool({ autoDetect: true });
await pool.initialize();
const currentModel = pool.getCurrentModel();
if (currentModel) {
  await agentService.initialize({ model: currentModel });
} else {
  await agentService.initialize({});
}
```

**修复后的 auto-init 逻辑**:

```typescript
// 新代码 — 直接传空对象，丢失所有配置
await agentService.initialize({});
```

**根因**: `agent-service.ts` 的 `initialize()` 方法仅在 `options.providerPool` 存在时创建 ProviderPool：

```typescript
// agent-service.ts:75-82
let model = options.model;
if (!model && options.providerPool) {     // ← options.providerPool 为 undefined
  const { ProviderPool } = await import('./provider-pool');
  const pool = new ProviderPool(options.providerPool);
  await pool.initialize();
  model = pool.getCurrentModel();
  this.providerPool = pool;
}
```

当 server.ts 调用 `agentService.initialize({})` 时，`options.providerPool` 为 `undefined`，ProviderPool 创建块被跳过。最终模型回退到硬编码的 `getModel('anthropic', 'claude-sonnet-4-20250514')`。

**影响**: 不管用户通过 WebUI 配置了 OpenAI GPT-4o、DeepSeek 还是其他 provider，session auto-init 永远使用 Claude Sonnet。用户必须手动选择模型才能切换。

**修复方案**: 
1. server.ts auto-init 处保存 ProviderPool 实例，或
2. agent-service.ts 提供 `setModel()` 方法让 server 可以在初始化后切换 model，或
3. agent-service.ts 内部维护一个"懒加载"的 ProviderPool（在 `getState()` 或 `prompt()` 时自动检测）

---

### New Bug 8: `POST /api/remote-agents` 和 `POST /api/assistants/import` 无认证

**文件**: `server.ts:1288-1330`, `server.ts:1340-1400`, `server.ts:1332`

**未加 `requireAuth()` 的端点**:

| 端点 | 方法 | 风险 |
|------|------|------|
| `POST /api/remote-agents` | POST | 创建远程 agent（可指向恶意服务器） |
| `POST /api/assistants/import` | POST | 批量导入 assistant |
| `GET /api/assistants` | GET | 读取所有 assistant（低风险，但仍应一致） |

**对比已修复的同类端点**:
- `GET /api/remote-agents` ✅ 有 auth
- `POST /api/assistants` ✅ 有 auth
- `POST /api/agents/custom` ✅ 有 auth

**影响**: 未授权用户可通过这些端点创建/导入资源，消耗服务端存储或指向恶意服务器。

**修复**: 添加 `const user = requireAuth(req, res); if (!user) return;` 到这三个端点。

---

### New Bug 9: WS 事件分发使用 `pop()` 导致并发 prompt 响应关联错误

**文件**: `server.ts:443`

```typescript
const eventCleanup = agentService.subscribe?.((event: AgentSessionEvent) => {
  for (const ws of wssClients) {
    if (ws.readyState === WebSocket.OPEN) {
      const promptId = wsStates.get(ws)?.activePromptIds.pop() ?? null;
      //                                    ^^^^^^^^^^^^^^^^^^^^^^^^
      // 栈 — 后进先出
      const msg = JSON.stringify({ name: 'conversation.responseStream', data: event, promptId });
      ws.send(msg);
    }
  }
});
```

**问题**: `pop()` 是栈操作（LIFO — Last In, First Out）。当两个 prompt 并发时：

```
时间线:
t0: 用户发 prompt A → activePromptIds.push('a') → ['a']
t1: 用户发 prompt B → activePromptIds.push('b') → ['a', 'b']
t2: Agent 生成 event 1 (属于 A) → pop() → 'b' ❌ 事件挂到 B
t3: Agent 生成 event 2 (属于 B) → pop() → 'a' ❌ 事件挂到 A
t4: Agent 生成 event 3 (属于 A) → pop() → undefined? 'a' 已经被 pop 了！
```

**应该使用 `shift()`（队列 FIFO）或为每个 prompt 建立独立的事件通道**。

**影响**: 并发 prompt 时：
- 第一个事件的 promptId 始终指向**最后**提交的 prompt
- 如果 prompt A 比 B 产生更多事件，多余的事件找不到对应的 promptId
- 前端无法正确匹配响应和请求

**修复**: 
```typescript
const promptId = wsStates.get(ws)?.activePromptIds.shift() ?? null;
```

或者更健壮的方案：每个 prompt 使用独立的事件流（如 Map<promptId, callback>）。

---

### New Bug 10: `POST /api/auth/logout` 不区分有效和无效 token

**文件**: `server.ts:1584-1588`

```typescript
if (req.method === 'POST' && pathname === '/api/auth/logout') {
  const user = getUserFromRequest(req);
  if (user) _userStore.logout(user.id);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: true, data: null }));
  return;
}
```

**问题**:
1. 如果 access token 已过期，`getUserFromRequest` 返回 `null`，但请求仍返回 `200 { success: true }`
2. 攻击者可以重复调用 `/api/auth/logout`（用无效 token）来得到看似"成功"的响应
3. 应该区分"未提供 token"和"token 无效"两种情况

**修复**:
```typescript
if (!user) {
  res.writeHead(401, ...);
  res.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
  return;
}
// 确认 logout
```

---

### New Bug 11: `loadSession()` 恢复逻辑可能 double-cleanup 旧 session

**文件**: `agent-service.ts:269-294`

```typescript
const oldSession = this.session;
const oldCleanup = this.subscriberCleanup;

this.teardownEventForwarding();  // → this.subscriberCleanup = null
this.session = null;

try {
  // 创建新 session
  this.session = result.session;
  this.setupEventForwarding();
  if (oldSession) oldSession.dispose();
  return true;
} catch (err) {
  // 恢复旧 session
  this.session = oldSession;
  this.subscriberCleanup = oldCleanup;  // ← oldCleanup() 已经被调用过了
  return false;
}
```

**问题**: `teardownEventForwarding()` 已调用 `oldCleanup()`。在 catch 中赋值 `this.subscriberCleanup = oldCleanup` 后，如果再次调用 `dispose()` 或 `loadSession()`，会重复执行已执行过的 cleanup 函数。

**影响**: 微小的 double-cleanup 风险（旧 subscriber 再次被移除，但可能已不存在）。

**修复**: 在 catch 块中重建 subscriber 而不是复用已调用的 cleanup 函数：
```typescript
catch (err) {
  this.session = oldSession;
  if (oldSession) this.setupEventForwarding();  // 重新订阅
  return false;
}
```

---

# 🟡 第 3 轮 — 高风险潜在 Bug

---

### New Risk 5: `POST /api/conversations` 无认证

**文件**: `server.ts:796-826`

```typescript
// POST /api/conversations
if (req.method === 'POST' && pathname === '/api/conversations') {
  // 无任何认证检查
```

**对比**: `GET /api/conversations` 已加 `requireAuth()`，但 `POST` 没有。

**影响**: 未授权用户可以无限创建新对话。`conversations` Map 只增不减，每次创建都在内存中增加一个条目。高频率调用可导致 OOM。

**修复**: 添加 `requireAuth()`。

---

### New Risk 6: `/api/auth/setup` 在已有用户后仍可访问

**文件**: `server.ts:1617-1658`

```typescript
if (req.method === 'POST' && pathname === '/api/auth/setup') {
  collectBody(req, res, (body) => {
    // 没有提前检查 needsSetup
    const result = _userStore.setupFirstUser(username, password);
    if (result.success) {
      // 成功创建
    } else {
      res.writeHead(409, ...);
      res.end(JSON.stringify({ success: false, error: result.message }));
      // ^ 泄露"用户已存在"信息
    }
```

虽然 `setupFirstUser` 内部有 `INSERT OR IGNORE` 保护，但：
1. 端点在已有用户时仍返回 409 而非 403
2. 错误消息可能泄露用户信息
3. 应在入口处短路：

```typescript
if (!_userStore.needsSetup()) {
  res.writeHead(403, ...);
  res.end(JSON.stringify({ success: false, error: 'Setup already completed' }));
  return;
}
```

---

### New Risk 7: `cronJobs` 无过期清理机制

**文件**: `server.ts:2608-2702`

Cron job CRUD 已实现并持久化到 `employee1-cron-jobs.json`，但：
1. 没有任何机制清理已过期或已完成的 cron jobs
2. 如果 cron job 有 `schedule` / `end_at` 字段，过期后仍存在于磁盘和内存中
3. 长期运行产生残留文件膨胀

**修复**: 在 `loadCronJobs()` 和每次启动时过滤过期 jobs。

---

### New Risk 8: `close()` 关闭顺序仍可能丢失消息（Round 2 Q2 未修复）

**文件**: `server.ts:2838-2842`

```typescript
close: async () => {
  eventCleanup?.();       // 先取消事件订阅
  for (const ws of wssClients) {
    ws.close();
  }
```

**问题**: 先取消事件订阅（`eventCleanup()`），再关闭 WebSocket 连接。如果在取消订阅和关闭 WS 之间有新事件产生（极短窗口），该事件不会被推送到任何客户端。

**正确顺序**:
```typescript
close: async () => {
  // 1. 先关 WS，停止接受新消息
  for (const ws of wssClients) { ws.close(); }
  // 2. 再取消事件订阅，防止残留事件
  eventCleanup?.();
```

---

# 🔵 第 3 轮 — 代码质量

---

### New Q7: 重复的 `/api/skills/*` stub handler

**文件**: `server.ts ~1950` 和 `server.ts ~2340`

`/api/skills/*` 的 stub handler 出现了 **两次**，排列在文件的不同位置：

**第一次出现（~1950）** — 有细分的子路由判断：
```typescript
if (pathname.startsWith('/api/skills/')) {
  if (pathname === '/api/skills/paths') { ... }
  if (pathname === '/api/skills/external-paths') { ... }
  ...
}
```

**第二次出现（~2340）** — 通用 catch-all：
```typescript
if (pathname.startsWith('/api/skills/')) {
  // 再次匹配 skillReadMatch, paths 等
  ...
}
```

**影响**: 
- 所有 skills 请求都由第一次出现的 handler 处理
- 第二次 handler 是死代码
- 两个 handler 的返回格式可能不一致

---

### New Q8: `/api/fs/*` 路径遍历漏洞（安全检查缺失）

**文件**: `server.ts ~2010-2320`

所有 `/api/fs/*` 端点使用 `path.resolve(filePath)` 但**无目录白名单检查**：

```typescript
const targetPath = path.resolve(filePath);  // 无任何目录限制！
```

攻击者可以发送：
```json
{ "path": "../../../etc/passwd" }
```
或
```json
{ "path": "C:\\Windows\\System32\\config\\SAM" }
```

来读取系统任意文件。

**对比**: `/api/assets/logos/` 有正确的路径安全检查：
```typescript
if (!normalized.startsWith(LOGOS_DIR)) {
  res.writeHead(403);
  res.end('Forbidden');
  return;
}
```

**修复**: 添加基于配置的根目录白名单检查（如 `workspace` 参数）：
```typescript
const ALLOWED_ROOTS = [getDataPath(), process.cwd()];
function isPathSafe(targetPath: string, allowedRoots: string[]): boolean {
  const resolved = path.resolve(targetPath);
  return allowedRoots.some(root => resolved.startsWith(path.resolve(root)));
}
```

---

### New Q9: `POST /api/providers` 允许客户端指定 `id` 覆盖已有 provider

**文件**: `server.ts:682-683`

```typescript
const provider: IProvider = {
  id: data.id || generateId(),  // ← 客户端可以传入 id
```

如果客户端传入已存在的 provider ID，该操作会静默覆盖已有配置。应该：
1. 永远由服务端生成 ID，忽略 `data.id`
2. 或检查 ID 冲突并返回 409

同问题也存在于 `POST /api/assistants` 的 `data.id || generateId()`。

---

### New Q10: 测试覆盖率缺口

**文件**: `tests/unit/employee1/server.test.ts`

当前测试覆盖了基本 REST 端点和 FS 操作，但缺少：

| 缺失测试 | 重要性 |
|----------|--------|
| Cron job CRUD (GET/POST/PUT/DELETE /api/cron/jobs) | 🔴 新功能无测试 |
| 未认证请求返回 401（负面测试） | 🔴 安全回归 |
| WS 并发 prompt 事件关联 | 🟡 复杂场景 |
| FS 路径遍历拒绝（安全用例） | 🔴 安全 |
| Provider pool auto-detect | 🟡 回归测试 |
| `/api/providers/fetch-models` 无 auth 返回 401 | 🟡 安全 |
| `/api/webui/reset-password` 无 auth 返回 401 | 🟢 可用 |
| Body size limit (413) 测试 | 🟢 健壮性 |

---

# 📊 统计汇总

| 类型 | 第 1 轮 | 第 2 轮 | 第 3 轮新增 | 已修复 | 待修复 |
|------|---------|---------|-----------|-------|-------|
| 🔴 严重 Bug | 8 | 6 | 5 | 3(✅)+2(🟡) | **5** |
| 🟡 高风险 Bug | 5 | 4 | 4 | 1(✅) | **4** |
| 🔵 代码质量 | 8 | 6 | 4 | 0 | **4** |

---

# 最优先修复排序

| 优先级 | Bug ID | 标题 | 影响 | 修复难度 |
|--------|--------|------|------|---------|
| **P0** | New Bug 7 | Auto-init 丢失 ProviderPool auto-detect | session 永远用硬编码 model，用户配置被忽略 | 低（~5 行） |
| **P0** | New Q8 | `/api/fs/*` 路径遍历漏洞 | 可读取系统任意文件 | 低（~10 行） |
| **P1** | New Bug 8 | POST /api/remote-agents / assistants/import 无认证 | 未授权创建资源 | 低（~3 行/端点） |
| **P1** | New Risk 5 | POST /api/conversations 无认证 | 无限创建对话导致 OOM | 低（~3 行） |
| **P2** | New Bug 9 | WS `pop()` 并发语义错误 | 并发 prompt 事件关联错误 | 低（1 行: pop→shift） |
| **P2** | New Bug 10 | logout 不区分有效/无效 token | 无实际安全影响，API 语义不准确 | 低 |
| **P2** | New Risk 4 (未修复) | WS auto-init `catch (ignored)` | 调试困难 | 极低 |
| **P3** | New Risk 8 | close 顺序问题 | 极短窗口丢失消息 | 低 |
| **P3** | New Bug 11 | loadSession double-cleanup | 极小 | 低 |
| **P3** | New Q7 | 重复 skills stub | 死代码 | 低 |
| **P3** | New Q9 | provider/assistant ID 覆盖 | 低概率 | 低 |
| **P3** | New Q10 | 测试覆盖率 | 长期维护 | 中 |

---

## 推荐修复顺序

```
第 1 批（安全/功能正确性）:
  P0: New Bug 7  +  New Q8
  P1: New Bug 8  +  New Risk 5

第 2 批（健壮性）:
  P2: New Bug 9  +  New Bug 10  +  Risk 4 (catch)

第 3 批（清理）:
  P3: 其余所有
```

---

*报告结束。第 2 轮修复质量总体良好（6/11 完全修复，1/11 部分修复，1/11 未修复）。第 3 轮发现 5 个新严重 Bug、4 个高风险风险和 4 个代码质量问题。最紧急的是回归 Bug 7（auto-detect 丢失）和路径遍历漏洞（Q8）。*
