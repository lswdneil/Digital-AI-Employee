# Employee #1 代码审查报告

**日期**: 2026-06-02
**审查范围**: Employee1 服务端路由 + 前端 IPC 调用

---

## 1. 高风险（需要立即修复）

### 1.1 Content-Type 缺失（29 处）

HTTP 响应缺少 `Content-Type: application/json`，前端 `httpBridge.httpRequest()` 会返回 `undefined`。

| 文件 | writeHead 总数 | 缺 Content-Type |
|------|--------------|----------------|
| `routes/conversations.ts` | 31 | **18** |
| `routes/cron.ts` | 9 | 3 |
| `routes/remote-agents.ts` | 12 | 5 |
| `routes/services.ts` | 7 | 1 |
| `routes/stubs.ts` | 3 | 2 |

**之前的 bug 全部都是这类问题引起的**（RC#17）。未修复的端点包括：
- `POST /api/conversations/clone` 的 catch（500）
- `PATCH /api/conversations/:id`（200 + catch）
- `DELETE /api/conversations/:id`（200 + 404）
- `GET /api/conversations/:id/messages` 的 404
- `POST /api/conversations/:id/reset`、cancel、mode、model 等全部 stub 端点
- `cron.ts`, `remote-agents.ts`, `services.ts`, `stubs.ts` 中各 404/200 响应

**影响**：使用这些端点的前端功能会静默失败（数据 undefined）。

**修复方案**：全部加 `{ 'Content-Type': 'application/json' }`。

### 1.2 硬编码端口 13400 回退

| 位置 | 代码 |
|------|------|
| `httpBridge.ts:40` | `return g.__backendPort ?? 13400` |
| `configService.ts:17` | `window.__backendPort \|\| 13400` |
| `ToolsModalContent.tsx:439` | `window.__backendPort \|\| 13400` |
| `ChatHistory.tsx:135` | `window.__backendPort \|\| 13400` |

`13400` 是 aioncore 的硬编码端口。如果 Employee1 端口未就绪，请求打到 aioncore（未运行）→ 失败。

**已修复**：ChatHistory 加了端口验证 + 延迟重试。ToolsModalContent 和 httpBridge 仍然有回退风险。

---

## 2. 中风险

### 2.1 WebSocket 事件名不一致

`server.ts` 第 408 行：

```typescript
const msg = JSON.stringify({ name: 'conversation.responseStream', data: event, promptId });
```

发射 `'conversation.responseStream'` 事件，但前端只监听 `'message.stream'`（`wsEmitter('message.stream')`）。这个订阅是死代码，事件永远到不了前端。

**影响**：无（死代码不执行），但说明了 server.ts 的 subscribe 回调可能是遗留代码，应该清理。

### 2.2 `fromApiPaginatedConversations` 映射器不兼容

`ipcBridge.database.getUserConversations` 使用 `fromApiPaginatedConversations` 映射器，期望 `{ items, total, has_more }` 格式（aioncore 格式）。Employee1 返回 `{ success, data }` 格式（经过 `httpRequest` 解包后是裸数组）。

**影响**：ChatHistory 已改用直接 `fetch` 绕过。但其他使用 `getUserConversations` 的地方（如 `useConversationListSync.ts`）也可能受影响。

### 2.3 reset/stop/warmup 等端点全是存根

```
POST /api/conversations/:id/reset    → 返回 `{ data: null }`
POST /api/conversations/:id/cancel   → 返回 `{ data: null }`
POST /api/conversations/:id/warmup   → 返回 `{ data: null }`
GET  /api/conversations/:id/mode     → 返回 `{ mode: 'default', initialized: false }`
PUT  /api/conversations/:id/mode     → 返回 `{ data: null }`
GET  /api/conversations/:id/model    → 返回 `{ model_info: null }`
```

这些端点在 aioncore 中有实际逻辑（重置对话、取消请求、预热模型、获取模式等）。Employee1 的版本只返回固定值。

**影响**：前端调用这些端点后状态不会变化，但也不会报错。功能退化。

---

## 3. 低风险

### 3.1 `_savedSessionsCount` 已移除但引用可能残留

S1 改造移除了 `_savedSessionsCount` 和相关方法，但如果有外部代码引用了 `agentService.listSessions()` 或 `agentService.deleteSession()` 会报错。这些方法是 agent-service.ts 内部的，外部不应该直接调用。

### 3.2 会话恢复未实现

`loadSession()` 方法已被保留，但未被前端调用。前端没有「恢复之前会话」的 UI。用户每次打开对话页都是从头开始。

**影响**：用户无法继续之前的对话（功能缺失）。

---

## 4. 审查结论

| 优先级 | 问题 | 建议 |
|--------|------|------|
| **P0** | 29 处 Content-Type 缺失 | 全部补上 `{ 'Content-Type': 'application/json' }` |
| **P0** | `server.ts` 遗留 subscribe 回调 | 清理死代码 |
| **P1** | 存根端点（reset/cancel/mode 等） | 实现实际功能或删除 |
| **P1** | 端口 13400 回退 | 替换为动态检测 |
| **P2** | `fromApiPaginatedConversations` 不兼容 | 统一响应格式 |
| **P2** | 会话恢复未实现 | 需后端 `/api/sessions/:id/resume` + 前端 UI |
