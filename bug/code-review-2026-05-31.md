# 1号员工代码审查报告

**日期**: 2026-05-31  
**审查范围**: Employee #1 核心后端 (`server.ts`, `agent-service.ts`, `message-bus.ts`, `sub-agent-session.ts`, `team-strategy.ts`, `provider-pool.ts`, auth 模块)  
**审查工具**: Compound Engineering ce-code-review 方法论  
**总代码量**: ~7,500 行 TypeScript (Employee1 模块)

---

## 🔴 严重问题

### R1. server.ts 3000+ 行，严重违反单一职责

`server.ts` = HTTP 路由 + WebSocket 服务 + 认证 + 业务逻辑 + 数据持久化 + 文件系统代理 = **3,484 行**。

```typescript
// 同一个文件里有：
- Logo 服务 (findLogosDir, serveLogo)         ← 30 行
- 文件系统代理 (handleFsEndpoint)               ← 210 行  
- Shell 代理 (handleShellEndpoint)              ← 80 行
- 数据初始化 (loadProviders, loadAssistants)     ← 100 行
- HTTP 路由（约 60 个端点）                     ← ~2000 行
- WebSocket 服务                               ← ~200 行
- AI Agent 编排                                ← ~100 行
```

**影响**: 任何修改都需要理解 3000+ 行的上下文，容易引入回归。新增端点容易复制粘贴已有模式，导致技术债务积累。

**建议**: 拆分为多个模块：
- `routes/providers.ts`, `routes/conversations.ts`, `routes/agents.ts`, `routes/auth.ts`, `routes/mcp.ts`
- `services/logo-service.ts`, `services/fs-service.ts`, `services/shell-service.ts`

### R2. 25 处 `req.on('data')` 重复模式，但已有 collectBody 工具函数

```typescript
// ❌ 重复模式（出现 25 次）
let body = '';
req.on('data', (chunk) => {
  body += chunk;
  if (Buffer.byteLength(body, 'utf-8') > MAX_BODY_SIZE) { req.destroy(); ... }
});
req.on('end', () => {
  try { JSON.parse(body); ... } catch { res.writeHead(400); ... }
});

// ✅ 已存在 collectBody 工具，但仅 4 处使用
collectBody(req, res, (body) => { ... });
```

**影响**: ~300 行重复的样板代码，新端点容易遗漏 MAX_BODY_SIZE 检查或错误处理。

**建议**: 全部替换为 `collectBody`。

### R3. `child_process.exec` 字符串拼接可能存在命令注入

```typescript
// server.ts:472
require('child_process').exec(`${process.platform === 'win32' ? 'start' : 'open'} "${url}"`);
```

从请求 JSON 中提取的 `url` 直接拼接到 shell 命令中。虽然 JSON 解析限制了攻击面，但 `url` 包含 `"` 时仍可逃逸。

**影响**: 如果攻击者能控制请求体，可通过 `"` 注入任意命令。

**建议**: 
- 使用 `execFile` 替代 `exec`（不经过 shell）
- 或剥离所有非 URL 字符前传给系统命令

---

## 🟡 中等问题

### Y1. ProviderPool 不支持运行时刷新

`ProviderPool` 在 `agent-service.initialize()` 时加载一次，之后用户在 UI 新增/修改 Provider 后，Pi SDK 不会感知到变化。虽然 `injectProviderEnv()` 在创建时设置了环境变量，但已有 session 不会重新加载。

**影响**: 用户在设置中添加新 Provider 后，需要重启应用才能生效。

**建议**: 添加 `reload()` 方法，重新扫描环境变量和存储中的 providers。

### Y2. handoff 实现缺失自定义 Tool

`agent-service.ts` 的 `getHandoffTargets()` 和 `buildHandoffSystemPrompt()` 在每次 prompt 时注入助手列表给 AI，但**没有注册为真正的 Pi SDK tool**。AI 只能通过系统提示看到可用助手，不能用标准 tool call 语法调用。

```typescript
// 当前：提示词注入
const handoffPrompt = this.buildHandoffSystemPrompt()  // 文本描述

// 需要：注册为 tool
customTools: [createHandoffTool(this)]
```

**影响**: AI 无法通过 tool call 机制调用 handoff，只能通过文本提示。可靠性不如原生 tool。

**建议**: 参考 `createBashTool` 的模式，创建一个 `createHandoffTool` 注册为 Pi SDK 的 custom tool。

### Y3. MessageBus 持久化路径依赖 `teamDir`

MessageBus 的 JSONL 文件存放在 `{teamDir}/mailboxes/`，完全耦合于团队编排场景。单人对话场景（主聊天界面）不使用 MessageBus，但未来如果通用化会受限于此路径结构。

**影响**: 非团队场景下无法使用 MessageBus 的订阅/通知机制。

**建议**: 允许构造函数传入可选的 `mailDir` 参数，默认值保持不变。

### Y4. 部分端点缺少 requireAuth

`/api/settings/client` GET/PUT 没有 `requireAuth` 调用（已注释说明"不需要"），但 POST 操作的 `/api/providers` 等有 auth。认证策略不一致，容易在新端点中忘记加 auth。

**影响**: 安全问题 — 部分敏感操作可能无意中暴露。

**建议**: 使用 express-like 中间件模式统一认证，而不是每个端点手动调用。

---

## 🔵 轻微问题

### G1. 多处使用 `any` 类型

```typescript
const agents: any[] = [{}];     // server.ts:955
const settingsStore: Record<string, any> = {};  // server.ts:590
(process as any).resourcesPath;                  // server.ts:672
(err: any) => ...                                // server.ts:2164
```

**影响**: 丧失 TypeScript 类型保护，潜在运行时错误。

**建议**: 定义明确的接口类型。

### G2. 非阻塞错误没有 logging 级别区分

```typescript
console.error('[MessageBus] persist error:', err);   // 只是 persist 失败，不是应用崩溃
console.log('[Employee1Server] Loaded 11 builtin skills');  // 正常启动日志
```

所有日志都用 `console.error` 或 `console.log`，没有区分 WARN / INFO / DEBUG 级别。

**影响**: 错误日志中混杂正常信息，问题排查困难。

**建议**: 引入简单的日志级别（console.warn / console.info / console.debug）。

### G3. 部分函数缺少 JSDoc 注释

`serveLogo()`, `injectProviderEnv()`, `handleFsEndpoint()`, `handleShellEndpoint()` 等较复杂的函数缺少文档说明。

**影响**: 新开发者需要阅读完整实现才能理解用途。

### G4. seedBuiltinAssistants 数据内联，不可配置

```typescript
async function seedBuiltinAssistants(): void {
    const builtins: IAssistant[] = [
      { id: 'word-creator', ... },  // 21 个助手全部内联
    ];
}
```

21 个助手的定义全部写在代码里，改一个助手描述 / icon / 启用技能都要改 TS 代码。

**影响**: 非开发者无法自定义助手列表。

**建议**: 改为 JSON 数据文件（如 `assets/builtin-assistants.json`），代码只负责加载。

---

## 问题统计

| 严重程度 | 数量 | 编号 |
|---------|------|------|
| 🔴 严重 | 3 | R1, R2, R3 |
| 🟡 中等 | 4 | Y1, Y2, Y3, Y4 |
| 🔵 轻微 | 4 | G1, G2, G3, G4 |
| **总计** | **11** | |

---

## 修复优先级建议

| 优先级 | 编号 | 修复项 | 预估工时 |
|--------|------|--------|---------|
| P0 | R1 | server.ts 拆分 | 高（需架构评审） |
| P0 | R2 | collectBody 替换 25 处 req.on | 中 |
| P1 | R3 | exec 注入修复 | 低 |
| P1 | Y2 | handoff 注册为 custom tool | 中 |
| P2 | Y1 | ProviderPool 运行时刷新 | 低 |
| P2 | Y4 | 认证中间件化 | 中 |
| P3 | G1-G4 | 清理 | 低 |
