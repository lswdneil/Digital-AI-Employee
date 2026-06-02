# Employee #1 Bug 排查经验与方法

**日期**: 2026-06-02
**适用**: Employee1 后端服务（TypeScript 实现）的调试

---

## 1. 核心排查原则

### 1.1 分层隔离法

每次只测一个「层」，不要跨层测试：

```
前端 UI 层     (React/Vue)
  ↓
HTTP API 层     (res.writeHead / res.end)
  ↓
服务逻辑层     (ProviderPool, agentService)
  ↓
SDK/外部层    (Pi SDK, LLM API)
```

**排查顺序**：从 SDK 层向上，或从 UI 层向下。永远先确认「下一层输出了什么」，再查「本层为什么没收到」。

**实战案例**：先测 `agentService.prompt()` 直接调用 Pi SDK（L4），确认 Pi SDK 能调通 DeepSeek。再测 HTTP → Server → Pi SDK 全链路（L5）。发现 L4 通、L5 不通，证明问题在 HTTP 或 Server 层。

### 1.2 黄金三问

遇到 Bug 时先问三个问题：

1. **数据到了吗？** — 检查 HTTP 响应状态码、响应体、`Content-Type`
2. **格式对吗？** — 检查响应结构与前端期望的结构是否一致
3. **前端认吗？** — 检查前端代码对响应字段的引用方式（是否用可选链？）

**实战案例**：`GET /api/conversations/:id` 返回 200 且 JSON 正确，但前端 `data = undefined`。追问格式发现 `Content-Type` 缺了 → `httpBridge` 返回 `undefined`。

### 1.3 对比测试法

当某个功能在参考项目（aioncore）正常但 Employee1 异常时：

1. 抓取参考项目的 HTTP 响应（用 `curl` 或浏览器 DevTools Network 面板）
2. 对比 Employee1 的同路径响应
3. 找出差异点（字段名、格式、Header）

**实战案例**：aioncore 的 `POST /messages` 返回 `{ msg_id }`，Employee1 返回 `{ role, content }` → 差异点就是 Bug。

---

## 2. 排查工具链

### 2.1 单元测试（vitest）— 逐层验证

```typescript
// L1: 模型解析
safeGetModel('deepseek', 'deepseek-v4-flash') → Model | null

// L2: API 可达
fetch('https://api.deepseek.com/v1/models', { headers: { Authorization } }) → 200

// L3: Pi SDK 模型注册
getModel('deepseek', 'deepseek-v4-flash') → Model { provider, api, baseUrl }

// L4: agentService 直接调用 (不经过 HTTP)
svc.initialize({ model })
svc.prompt('hello')
→ wsBroadcast 收到事件 ≥ 1

// L5: HTTP 全链路 (经过 HTTP + 自动初始化)
POST /api/conversations → 201
POST /api/conversations/:id/messages → 200 { msg_id }
WebSocket → message.stream → { type: 'text', data: '...' }
```

### 2.2 Playwright E2E — 真实环境验证

```
启动 Electron 应用 → 操作 UI → 检查 DOM 渲染 → 检查 console 错误
```

关键配置：
- `page.on('pageerror', ...)` — 捕获 React 崩溃
- `page.on('console', ...)` — 捕获 console.error
- `await page.screenshot()` — 白屏时截图留存
- `locator.waitFor({ state: 'visible' })` — 等待元素渲染

### 2.3 网络拦截调试

在 Playwright 测试中拦截 API 请求，验证请求/响应：

```typescript
page.route('**/api/**', (route) => {
  const req = route.request();
  console.log(`[${req.method()}] ${req.url()}`);
  route.continue();
});
```

---

## 3. 已发现的 Bug 模式

### 模式 A：Content-Type 缺失（影响范围最大）

**症状**：HTTP 200 OK，JSON 体正常，但前端收到 `undefined`

**根因**：`res.writeHead(200)` 没加 `{ 'Content-Type': 'application/json' }`

**排查方法**：
```typescript
// 在 Playwright 中拦截看实际响应头
const resp = await page.request.get(url);
console.log(resp.headers()['content-type']); // 应为 'application/json'
```

**修复**：所有 JSON 响应都加 header。

**涉及文件**：`routes/conversations.ts`、`routes/agents.ts`、`routes/providers.ts` 等所有 route 文件。

### 模式 B：ID 跨系统不匹配

**症状**：后端正常处理、前端也在监听，但数据就是不过滤

**根因**：两个系统使用不同的 ID（Pi SDK sessionId vs HTTP conversationId）

**排查方法**：抓取后端发送的 WebSocket 消息，检查 `conversation_id` 字段值，与前端 URL 中的 ID 对比。

**修复**：始终使用 HTTP 层面的 ID，不做内部 ID 映射。

### 模式 C：响应格式与前端期望不符

**症状**：HTTP 200，JSON 体有数据，但前端渲染异常

**根因**：返回的 JSON 结构与前端的类型定义不符（缺字段、多字段、字段类型不同）

**排查方法**：
```typescript
// 对比前端期望的类型和前端的响应
interface ISendMessageResult { msg_id: string }
// Employee1 返回: { role: 'assistant', content: '' }  ← 缺 msg_id
```

**修复**：以 aioncore 的响应格式为基准，逐字段对齐。

### 模式 D：静默吞错误

**症状**：功能完全不通，但没有任何错误提示

**根因**：`try { ... } catch (err) { console.error(err) }` 后没有向 UI 层传播

**排查方法**：搜索所有 `catch` 块，检查是否只是 `console.error` 而没有 UI 反馈。

**修复**：失败的 LLM 调用必须发 `type:'error'` 事件到 wsBroadcast。

### 模式 E：数据源优先级错误

**症状**：配置了数据但系统读不到

**根因**：多数据源时，空数据（`[]`）被认为「有效」→ 跳过实际有数据的回退源

**排查方法**：追踪数据读取路径，检查每个条件判断是否有「空值被当作有效值」的情况。

**修复**：`if (Array.isArray(data) && data.length > 0)` 而非 `if (Array.isArray(data))`。

### 模式 F：状态依赖阻塞

**症状**：组件渲染正常但无法交互

**根因**：某个前置状态（如 model 选择）被设计为「必须」但实际上「可选」

**排查方法**：检查 `disabled`、`loading`、`if (!x) return` 等条件判断，确认该条件在当前场景下是否真的必要。

**修复**：对非必需的前置条件降级为 warn 而非 block。

---

## 4. 检查清单

对任何一个新实现的 API 端点，逐项检查：

- [ ] HTTP 状态码是否正确（200/201/404/500）
- [ ] `Content-Type: application/json` 是否设置
- [ ] 响应结构是否与前端 `interface` / `type` 匹配
- [ ] 返回的 ID 与前端使用的 ID 是否同一个体系
- [ ] 失败路径是否向 UI 层传播错误（不是只 console.error）
- [ ] 数据持久化是否在热重载后仍然存在
- [ ] 多数据源时空值是否被正确处理
- [ ] 前端组件的前置条件是否真的是「必须」
- [ ] WebSocket 事件的事件名、字段名是否与前端监听器匹配
- [ ] 对比 aioncore 同一端点的响应格式
