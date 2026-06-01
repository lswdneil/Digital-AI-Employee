# Employee #1 对话无响应 — Bug 分析报告

**日期**: 2026-06-01
**状态**: 部分修复，仍有未解决的根本原因
**项目**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3`

---

## 1. Bug 现象

在对话页面输入"你好"后：
1. ❌ AI 无回复（消息列表不出现 assistant 消息）
2. ❌ 无错误提示
3. ❌ 对话页面渲染正常（能输入、能发送）
4. ❌ 健康检查通过（`DeepSeek - deepseek-v4-flash: 成功 (74ms)`）

健康检查能通过，但真实对话不行。

---

## 2. 已修复的 Bug（12 个）

| # | 根因 | 位置 | 修复内容 | commit |
|---|------|------|---------|--------|
| **RC#1** | `POST /messages` handler 不调 LLM，返回 "Message received" 硬编码假响应 | `routes/conversations.ts` | 调 `agentService.prompt()` | `c73710a` |
| **RC#2** | `ModelInfo.provider` 用 `entry.id`（UUID）而非 `entry.platform`（如 "deepseek"） | `provider-pool.ts` | `provider: providerType` | `c73710a` |
| **RC#3** | WS handler 创建 ProviderPool 两次，模型丢失 | `server.ts` | 直接传 `{ model }` | `c73710a` |
| **RC#4** | `safeGetModel` 不认识自定义 provider | `provider-pool.ts` | 动态创建 OpenAI-compatible model | `c73710a` |
| **RC#5** | `PROVIDER_ENV_MAP` 缺国产 provider | `routes/services.ts` | 补充 zai/moonshot/minimax-cn/xiaomi | `c73710a` |
| **RC#8** | wsBroadcast 用 Pi SDK `sessionId` 而非 HTTP `conversation_id` | `agent-service.ts` | `setConversationId(conv.id)` + `_currentConversationId` | `f91a797` |
| **RC#9** | `prompt()` 失败时错误被静默吞掉，不发 wsBroadcast | `agent-service.ts` | catch 块发 `type: 'error'` 事件 | `c91a058` |
| **RC#10** | `loadFromStorage()` 读 ProcessConfig 空数组后跳过 JSON 文件 | `provider-pool.ts` | 加 `length > 0` 检查 | `690b560` |
| **RC#11** | provider 保存为 `platform='custom'` 而非实际平台名 | `provider-pool.ts` | `detectProviderFromUrl()` 自动检测 | `9df98dd` |
| **RC#12** | 对话存在内存中，热重载丢失 | `server.ts` | `saveConversations()` 持久化到 JSON | `cbb06c4` |
| **RC#13** | `ChatConversation.tsx` switch 缺 `'employee1'` 类型 | `ChatConversation.tsx` | 加 `type === 'employee1'` 分支 | `14fcdb8` |
| **RC#14** | `sendMessage` 响应缺 `msg_id` 字段 | `routes/conversations.ts` | 返回 `{ msg_id }` | `e5e7768` |
| **RC#15** | Pi SDK 事件类型（`message_update`）前端不认识 | `agent-service.ts` | translateEventType() 翻译为 `'text'/'finish'` | `45d13d2` |
| **RC#16** | 所有 text chunk 的 `msg_id` 不固定，前端无法合并 | `agent-service.ts` | 固定 `msg_id = ${convId}_msg` | `45d13d2` |

---

## 3. 当前未解决问题

### 3.1 核心问题：对话页面仍收不到回复

即使以上 14 个 bug 全部修复，在真实 Electron 应用中输入「你好」后，**对话页面仍然不显示 AI 回复**。

### 3.2 测试验证结果

| 测试 | 结果 | 说明 |
|------|------|------|
| `ws-event-bridge.test.ts`（5 个用例） | ✅ 全部通过 | mock Pi SDK 事件通过 wsBroadcast 到 WebSocket |
| `pipeline-diagnostic.test.ts`（6 个用例） | ✅ 全部通过 | 全部 6 层链路正常 |
| `provider-pool.test.ts`（25 用例） | ✅ 全部通过 | ProviderPool 加载/模型解析正常 |
| `agent-service.test.ts`（12 用例） | ✅ 全部通过 | agentService 生命周期正常 |
| `server.test.ts`（30 用例） | ✅ 全部通过 | HTTP 端点正常 |
| **`deepseek-diagnostic.test.ts` L4**（真实 DeepSeek API） | **✅ 通过（1s）** | **Pi SDK 直接调用 DeepSeek → wsBroadcast 8 个事件** |
| **`deepseek-diagnostic.test.ts` L5**（HTTP → WS 全链路） | **❌ 超时（45s）** | **HTTP POST /messages → Employee1 server → WebSocket 收不到事件** |
| Playwright `full-regression.e2e.ts` 4.1（真实对话） | ✅ 通过 | 但日志显示「第一轮 40 秒内无回复」 |

### 3.3 关键差异：L4 通、L5 不通

```
L4（通）:                              L5（不通）:
────────────────────────────────────   ────────────────────────────────────
new AgentService()                     server's AgentService（已存在的）
  → initialize({ model })               → conversations handler 中 auto-init
  → prompt()                              → initialize({ model })
  → Pi SDK 事件                           → prompt()
  → wsBroadcast（被测试捕获）               → wsBroadcast（发到 WebSocket）
  → 事件数组收到 8 个事件                   → WebSocket 收 0 个

差异点:
- L4 用 FRESH agentService
- L5 用 SERVER 的 agentService（单例）
- L4 直接调 prompt()
- L5 通过 HTTP → conversations handler → prompt()
```

**L5 经过 HTTP 路径后，WebSocket 收不到任何事件**。而 L4（直接调）正常收到 8 个事件。

### 3.4 可能的未解决根因

以下因素可能单独或共同导致问题：

#### 候选 A：agentService 单例状态污染

`employee1Bridge.ts` 中 `const agentService = new Employee1AgentService()` 是模块级单例。`startEmployee1Server(agentService)` 传入这个实例。`server.ts` 第 376 行对其调用了 `agentService.subscribe()`（session 为空时返回空清理函数）。

当 conversations handler 对这个**同一个实例**调用 `initialize({ model })` 时：
1. `setupEventForwarding()` 被调用
2. 新的 subscriber 注册到 Pi SDK session
3. 但「旧的」`agentService.subscribe()` 调用（第 376 行）的清理函数是 no-op
4. 理论上不应该有问题

但可能存在**多次 `initialize()` 调用**导致的竞态——每次新的 HTTP POST /messages 都会创建一个新的 ProviderPool、新的 model、新的 session，覆盖旧的。

#### 候选 B：WebSocket 认证/连接问题

server.ts 的 WebSocket handler（第 1186 行）有 token 检查。当 queryToken 存在但未认证时，拒绝连接（`ws.close()`）。如果测试/前端的 WebSocket 连接被提前关闭，事件无法送达。

但测试日志显示 `[Employee1Server] WebSocket client connected (unauthenticated)`，说明连接是成功的。

#### 候选 C：Employee1AgentService.wsBroadcast 静态属性被覆盖

`wsBroadcast` 是一个 **static** 属性。多个 agentService 实例共享它。如果某个测试或模块覆盖了它而没有正确恢复，后续的 wsBroadcast 调用可能去往错误的目标。

L4 测试中：
```typescript
const origWsBroadcast = Employee1AgentService.wsBroadcast;
Employee1AgentService.wsBroadcast = wrapper;
// ...
Employee1AgentService.wsBroadcast = origWsBroadcast;
```

如果 L4 的 restore 不成功（例如抛异常跳过了 restore），L5 的 wsBroadcast 会指向 L4 的 wrapper，而 L4 的 wrapper 已经超出作用域。

#### 候选 D：conversations handler 的 auto-init 路径有隐藏 Bug

POST /messages handler 中的 auto-init 路径：

```typescript
const pool = new ProviderPool({ autoDetect: true });
await pool.initialize();
const model = pool.getCurrentModel();
await ctx.agentService.initialize({ model });
```

`pool.getCurrentModel()` 返回的 model 对象可能携带了错误的 provider 信息（如 `provider: 'custom'`），导致 Pi SDK `createAgentSession` 使用错误的环境变量。但 RC#11 应该已经修复了这个问题。

#### 候选 E：`build.buildStorage` 卡住

L5 的测试日志中，`build.buildStorage agent.config` 和 `build.buildStorage agent.env` 之后有 45 秒静默。这来自 Pi SDK 的 `SessionManager` 内部初始化。可能在 `createAgentSession` 或 `session.prompt()` 中，Pi SDK 在尝试读取/写入 storage 时卡住。

---

## 4. 总结

### 已确认修复的

所有**基础架构层**的 bug 已修复并验证：

```
API Key 注入   ✅
Provider 识别  ✅
模型解析       ✅
对话持久化     ✅
conversation_id ✅
事件翻译       ✅
msg_id         ✅
error 事件     ✅
```

### 仍未解决的

**HTTP 路径 → WebSocket 路径**之间的最后一跳在真实运行时有 45 秒超时。直接路径（L4）通，HTTP 路径（L5）不通。

**最可能的根因**：`Employee1AgentService` 单例通过 HTTP conversations handler 自动初始化时，存在某种**状态污染**或**Pi SDK storage 初始化阻塞**，导致 `session.prompt()` 调用后 Pi SDK 内部卡住，不发射任何事件。

需要进一步调试的位置：`server.ts` 第 376 行的 `agentService.subscribe()` 调用是否对后续 `setupEventForwarding()` 产生副作用。
