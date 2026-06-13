# 对话框无法连接大模型 — 根因分析报告

> 分析日期：2026-05-29
> 参考项目：specai（正常，`C:\Users\wd_al\work\github.important.download\specai`）
> 目标项目：Employee 1（异常，`C:\Users\wd_al\workspace.neil\opc-employee-1-v3`）

---

## 1. 整体架构对比

### specai（正常工作）

```
前端 React
  → @office-ai/platform IPC Bridge
    → HTTP REST + WebSocket
      → aioncore（独立后端二进制进程）
        → 直接处理 LLM API 调用
        → 统一管理模型、流式响应、对话状态
```

aioncore 是一个自包含的 LLM 网关，内建了完整的 provider 目录、API key 管理、流式处理能力。

### Employee 1（异常）

```
前端 React
  → @office-ai/platform IPC Bridge
    → HTTP REST + WebSocket
      → Employee1Server（Node.js http 模块）
        → Employee1AgentService
          → @earendil-works/pi-coding-agent（Pi SDK，`createAgentSession()`）
            → Pi SDK 内置 provider 目录
```

Employee 1 **用 Pi SDK 替代了 aioncore**，但 Pi SDK 的模型体系与 Employee 1 的用户自定义 provider 体系之间存在多个断层。

---

## 2. 根因分析

### 根因 1（P0）：HTTP 消息发送端点是存根，不触发 LLM

这是最直接的故障原因。

#### specai 流程

```
用户在输入框发送消息
  → AionrsSendBox → conversation.sendMessage.invoke()
    → ipcBridge.ts → HTTP POST /api/conversations/:id/messages
      → aioncore 接收消息 → 调用 LLM → 通过 WebSocket 流式返回
```

#### Employee 1 流程

相关代码：`src/specai/packages/desktop/src/process/services/employee1/routes/conversations.ts` 第 100-117 行

```typescript
// POST /api/conversations/:id/messages
const msgMatch = pathname.match(/^\/api\/conversations\/([a-f0-9-]+)\/messages$/);
if (req.method === 'POST' && msgMatch) {
  collectBody(req, res, (body) => {
    const msg = JSON.parse(body);
    conv.messages.push(message);
    res.writeHead(200);
    res.end(JSON.stringify({
      success: true,
      data: { role: 'assistant', content: 'Message received' }  // ← 硬编码假响应
    }));
  });
  return true;
}
```

**问题：** 这个 handler **只把用户消息存入内存数组，返回一个固定的假响应**，完全没有调用 LLM。specai 前端期望这个端点触发 LLM 并流式返回结果，但 Employee 1 的这个端点是空的。

Employee 1 的 LLM 调用在 **WebSocket 路径**上（`server.ts` 第 1193-1212 行）：

```typescript
ws.on('message', (raw) => {
  const msg = JSON.parse(raw.toString());
  if (msg.type === 'prompt' && msg.payload?.message) {
    await agentService.prompt(msg.payload.message);  // ← 真的调 LLM
  }
});
```

但 specai 前端通过 HTTP POST 发消息，不走 WebSocket 的 `prompt` 消息。**两条路径完全隔离。**

---

### 根因 2（P0）：WebSocket 自动初始化时的 ProviderPool 缺陷

代码：`server.ts` 第 1200-1207 行

```typescript
const state = agentService.getState();
if (!state.model) {
  // 第一次 prompt 时自动初始化
  const pool = new ProviderPool({ autoDetect: true });
  await pool.initialize();
  // ↑ pool 拿到了模型，但没传下去
  await agentService.initialize({ providerPool: { autoDetect: true } });
  // ↑ initialize() 内部又 new 了一个 ProviderPool，导致上面创建的 pool 被丢弃
}
```

**问题：**
1. 创建 `pool`，`initialize()` 从文件加载 providers，解析出 `currentModel`
2. `pool.getCurrentModel()` 有值，但**没有传给 `agentService.initialize()`**
3. `initialize()` 内部又 new 了一个 `ProviderPool` → 重新加载、解析
4. 两次初始化+两条解析路径，模型可能不一致或丢失

---

### 根因 3（P0）：模型解析键不匹配 — `candidate.provider` 是 UUID 而非平台名

你说得对，`deepseek-v4-flash` 和 `deepseek-v4-pro` 确实在 Pi SDK 的 `models.json` 中，provider 为 `"deepseek"`，环境变量为 `DEEPSEEK_API_KEY`。Pi SDK 端没问题。

问题出在 **Employee 1 的 `ProviderPool` 用错了字段去查询 Pi SDK**。

#### 数据流追踪

用户通过 UI 配置 provider 后，`employee1-providers.json` 中存储的内容大致如下：

```json
{
  "id": "p1",
  "name": "My DeepSeek",
  "platform": "deepseek",
  "api_key": "sk-...",
  "models": ["deepseek-v4-flash"]
}
```

`ProviderPool.loadFromStorage()`（`provider-pool.ts` 第 237-262 行）构建 `ModelInfo`：

```typescript
const models: ModelInfo[] = modelIds.map((id) => ({
  id,                                // "deepseek-v4-flash" ✓
  name: id,
  provider: String(entry.id ?? providerType),  // ← "p1"（UUID），不是 "deepseek"
}));
```

**`model.provider` 存的是 `entry.id`（UUID `"p1"`），而不是 `entry.platform`（`"deepseek"`）。**

然后 `initialize()` 第 136-137 行：

```typescript
const candidate = this._providers[0].models[0];
this.currentModel = safeGetModel(candidate.provider, candidate.id) ?? undefined;
//                              ^^^^^^^^^^^^^^^^^^
//                              candidate.provider = "p1"（UUID），不是 "deepseek"
```

进入 `safeGetModel`：

```typescript
export function safeGetModel(provider: string, modelId: string) {
  const piProvider = PLATFORM_TO_PI_PROVIDER["p1"] ?? "p1";
  //                ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^  undefined → fallback "p1"
  return getModel("p1", "deepseek-v4-flash");  // ← Pi SDK 不认识 provider "p1" → null
}
```

**模型解析在 `safeGetModel` 处静默返回 `null`。**

然后 fallback 到 Priority 2：

```typescript
const piProvider = PLATFORM_TO_PI_PROVIDER[this.options.defaultProvider] ?? this.options.defaultProvider;
//                                          "anthropic"
this.currentModel = safeGetModel("anthropic", "claude-sonnet-4-20250514") ?? undefined;
```

如果 Anthropic API key 没配，此处也能返回一个模型对象，但凭据（`ANTHROPIC_API_KEY`）不存在，**LLM 调用会在 API 认证时失败**。

#### 验证

Pi SDK `stream.ts` 第 200 行：`deepseek: "DEEPSEEK_API_KEY"`
Pi SDK `descriptors.ts` 第 196-199 行：`catalogDescriptor("deepseek", "deepseek-v4-pro", ...)`
Pi SDK `models.json`：`"deepseek-v4-flash"` 和 `"deepseek-v4-pro"` 均已注册

模型和 provider 名在 Pi SDK 中完全有效。只是 Employee 1 传递了 UUID 而不是 `"deepseek"`。

---

### 根因 4（P1）：`safeGetModel` 只认识 Pi 内置模型

代码：`provider-pool.ts` 第 30-48 行

```typescript
export function safeGetModel(provider: string, modelId: string): Model<string> | null {
  try {
    return getModel(provider, modelId);
  } catch {
    return null;
  }
}
```

`getModel` 来自 `@earendil-works/pi-ai`，它**只在 Pi 内置的 `models.json`（或 `models.generated.ts`）中查找**。如果用户添加的是：

- 自定义 OpenAI-compatible 端点（`type: "custom"`）
- Pi 目录中没有记录的模型（如 `glm-4-plus`、`moonshot-v1-8k` 等国产模型）
- 自定义命名的部署（如 `my-deployment/gpt-4`）

`safeGetModel` 返回 `null`，导致 `ProviderPool.getCurrentModel()` 为 `undefined`，最终 `createAgentSession` 只能用 fallback `claude-sonnet-4-20250514`。

而 specai 的 aioncore 直接支持任何 OpenAI-compatible API，不依赖任何内置目录。

---

### 根因 5（P1）：API Key 环境变量注入不完整

代码：`routes/services.ts` 第 317-342 行

```typescript
const PROVIDER_ENV_MAP = {
  openai: ['OPENAI_API_KEY'],
  anthropic: ['ANTHROPIC_API_KEY', 'ANTHROPIC_OAUTH_TOKEN'],
  deepseek: ['DEEPSEEK_API_KEY'],
  google: ['GEMINI_API_KEY'],
  groq: ['GROQ_API_KEY'],
  // ... 有限列表，仅 14 个主流 provider
};
```

**缺失的映射（到常见国产/亚洲 provider）：**

| 平台名 | 应映射到 | 实际 |
|--------|----------|------|
| `glm` / `zai` | `ZAI_API_KEY` | fallback `GLM_API_KEY`（Pi 不认识） |
| `moonshot` / `kimi` | `MOONSHOT_API_KEY` | fallback `MOONSHOT_API_KEY`（可能可用） |
| `minimax` | `MINIMAX_API_KEY` | 已有 |
| `qwen` | `QWEN_API_KEY` | 未映射 |
| `xiaomi` / `mino` | `XIAOMI_API_KEY` | 未映射 |
| `custom` | 无（不需要 env var） | fallback `CUSTOM_API_KEY`（空值可能干扰） |

对于未映射的平台，fallback 创建 `${PLATFORM}_API_KEY`，但 Pi SDK 期望的可能是不同名字，导致 LLM 调用因缺少凭据而失败。

---

### 根因 6（P2）：单一 AgentSession 不支持模型热切换

**specai：** 每个对话独立管理模型选择，切换模型时重新配置 aioncore 的会话。

**Employee 1：**
- `Employee1AgentService` 持有**唯一的** Pi `AgentSession`
- 模型在 `initialize()` 时设置，后续无法热切换
- `POST /api/conversations/:id/model` 是存根（`server.ts` 第 629-637 行）：

```typescript
if (req.method === 'GET') {
  res.end(JSON.stringify({ success: true, data: { model_info: null } }));
}
if (req.method === 'PUT') {
  res.end(JSON.stringify({ success: true, data: null }));
}
```

- 即使用户在 UI 中切换了模型，后端完全不响应，前端 `model_info` 永远为 `null`

---

### 根因 7（P2）：对话模式/初始化状态端点全是存根

`server.ts` 中的相关端点返回固定值：

| 端点 | 返回值 | 影响 |
|------|--------|------|
| `GET .../mode` | `{ mode: 'default', initialized: false }` | 前端认为未初始化，可能阻止发送 |
| `PUT .../mode` | `{ data: null }` | 切换模式不生效 |
| `GET .../model` | `{ model_info: null }` | 前端认为无模型可用 |
| `POST .../warmup` | `{ data: null }` | 预热不做事 |
| `GET .../slash-commands` | `{ data: [] }` | 斜杠命令列表空 |

前端依赖这些端点的返回值判断是否可以发送消息、显示当前模型信息。持续返回 `null` / `false` 可能导致前端处于禁用状态。

---

## 3. 对话数据流对比

### specai 的数据流

```
前端输入消息
  → conversation.sendMessage.invoke({ conversation_id, input, ... })
    → HTTP POST /api/conversations/:id/messages
      → aioncore 进程
        → 调用 LLM API（流式）
          → 通过 WebSocket 发回事件:
              - message.stream (start → content → finish)
              - conversation.artifact
              - turn.completed
      → 前端 MessageList 实时更新
```

### Employee 1 的实际数据流（断裂状态）

```
前端输入消息
  → conversation.sendMessage.invoke({ conversation_id, input, ... })
    → HTTP POST /api/conversations/:id/messages
      → Employee1Server
        → 消息存入内存数组
        → 返回固定响应 'Message received'
        → ❌ 不调用 LLM
```

期望的数据流（WebSocket 路径，但前端不走这条路）：

```
前端 → WebSocket { type: "prompt", payload: { message } }
  → Employee1Server → agentService.prompt()
    → Pi AgentSession → LLM API
    → 事件通过 agentService.subscribe → wsClients 广播
```

---

## 4. 根因总表

| 优先级 | 问题 | 影响 |
|--------|------|------|
| **P0** | **HTTP `POST .../messages` 端点是存根，不触发 LLM** | 前端发的消息没有 LLM 响应 |
| **P0** | **`candidate.provider` 是 UUID 而非平台名，`safeGetModel` 拿不到模型** | DeepSeek V4 Flash 配置正确也被静默丢弃，fallback 到 Claude（无 key） |
| **P0** | **WebSocket 自动初始化 `providerPool` 逻辑有缺陷，两次初始化覆盖** | 模型可能永远为 null |
| **P1** | `safeGetModel` 只认识 Pi 内置模型，用户自定义 provider 无法解析 | 非 Pi 内置模型全部失效 |
| **P1** | API Key env var 注入表不完整，Pi SDK 找不到凭据 | LLM 认证失败 |
| **P2** | 单一 AgentSession 不支持模型热切换 | UI 切换模型后不生效 |
| **P2** | 对话模式/初始化状态端点全是存根 | 前端可能处于禁用状态 |

## 5. 修复方向

### P0 修复：打通 HTTP 消息端点到 LLM

在 `routes/conversations.ts` 的 `POST .../messages` 中，收到消息后调用 `agentService.prompt()`：

```typescript
// conversations.ts POST handler
collectBody(req, res, async (body) => {
  const msg = JSON.parse(body);
  conv.messages.push(message);
  await agentService.prompt(msg.content || '');
  res.end(JSON.stringify({ success: true, data: { role: 'assistant', content: '' } }));
});
```

或者：让前端通过 WebSocket 发送 `prompt` 消息。

### P0 修复：修正模型解析键

`provider-pool.ts` `loadFromStorage()` 中，`ModelInfo.provider` 应使用平台名而不是 UUID：

```typescript
const models: ModelInfo[] = modelIds.map((id) => ({
  id,
  name: id,
  provider: providerType,  // ← 用 entry.platform/entry.type，不是 entry.id
}));
```

或者 `initialize()` 中查找模型时使用 provider 的 `type` 字段：

```typescript
const candidate = this._providers[0].models[0];
const providerType = this._providers[0].type;  // "deepseek"
this.currentModel = safeGetModel(providerType, candidate.id) ?? undefined;
```

### P0 修复：修正 ProviderPool 传递

```typescript
// server.ts WS handler
const pool = new ProviderPool({ autoDetect: true });
await pool.initialize();
const model = pool.getCurrentModel();
await agentService.initialize({
  model,  // ← 把模型传进去
  // providerPool: { autoDetect: true },  // ← 去掉这行，避免二次初始化
});
```

### P1 修复：扩展 safeGetModel 支持自定义 provider

在 `provider-pool.ts` 中，当 `getModel()` 失败时，对于 `PLATFORM_TO_PI_PROVIDER` 中标记为 `openai-compatible` 的 provider，手动构建一个 `Model` 对象。

### P1 修复：补全 PROVIDER_ENV_MAP

添加缺失的 provider env var 映射，特别是国产和亚洲 provider。

### P2 修复：支持模型热切换

`PUT .../conversations/:id/model` 不再返回存根，而是真正调用 `agentService` 切换模型。

---

## 6. 关键文件对照

| 功能 | specai | Employee 1（问题文件） |
|------|--------|----------------------|
| 后端入口 | aioncore 二进制 | `server.ts` |
| 对话 API | aioncore 内置 | `routes/conversations.ts`（断） |
| Provider 管理 | aioncore 内置 | `provider-pool.ts`（模型键用 UUID） |
| LLM 调用 | aioncore 直接处理 | `agent-service.ts` → Pi SDK |
| API Key 注入 | aioncore 直接管理 | `routes/services.ts:injectProviderEnv`（不全） |
| 前端 LLM 通信 | `ipcBridge.ts` → aioncore HTTP | `ipcBridge.ts` → Employee1Server HTTP（断） |
| 模型目录 | aioncore 动态发现 | Pi SDK `models.generated.ts`（静态） |
