# 1号员工 — Session Memory

**日期**: 2026-05-31  
**项目路径**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3`  
**子模块路径**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi`  
**项目原名**: AionUi → 已更名 **1号员工 / SPEC.AI**

---

## 最后状态

- `npm run dev` 可正常启动，97/116 测试通过（19 个预存失败，非本次引入）
- 当前在 `main` 分支，领先 origin 85 commits
- 父仓库在 `master` 分支

---

## 最新变更 (2026-05-31)

### 代码审查修复 (C1-C4, G1-G3)

| # | 问题 | 修复 |
|---|------|------|
| C1 | `collectBody` 5处重复定义 | 移除 agents/assistants/auth/conversations/providers 中的本地定义，统一使用 `utils.ts` 导入 |
| C2 | `auth.ts` 的 `getUserFromRequest` 与 `server.ts` 重复 | 使用 `ctx.getUserFromRequest` 替代本地定义 |
| C3 | `services.ts` fetch 异步未等待 | 代码已修复（已有 `await`） |
| C4 | `RouteCtx` 大量使用 `any` | 替换为具体类型（Employee1AgentService, UserStore, IProvider 等），删除未使用的 `ctx.ts` |
| G1 | `sub-agent-session.ts` 引用了不存在的 `getLastAssistantText()` | 代码已修复（无此引用） |
| G2 | 硬编码 `http://localhost` | 标准 URL 解析用法，安全无影响 |
| G3 | 部分 catch 块为空 | 添加 `console.error`/`console.warn` 日志到 shell handler 和 execShellCmd |

### Phase 4 — Agent Collaboration (v3.0) 实现

| 功能 | 状态 | 说明 |
|------|------|------|
| Handoff tool (`handoff_to_agent`) | ✅ 已有 | `agent-service.ts` 中的 `buildHandoffToolDefinitions()` |
| Agent-as-Tool registry | ✅ 已有 | 21 个助手自动注册为 tool |
| Capability discovery | ✅ 已有 | `getHandoffTargets()` + 系统 prompt 注入 |
| **Cross-assistant context relay** | 🆕 **已实现** | `executeHandoff()` 自动传递最近 5 轮对话上下文 |
| **Input guardrails** | 🆕 **已实现** | 敏感信息检测、禁止主题拦截、消息长度限制 |
| **Output guardrails** | 🆕 **已实现** | 响应长度校验 |
| **Tracing** | 🆕 **已实现** | 完整调用链追踪（prompt/tool/handoff），含 timing + tokens |
| Tracing UI (DevTools panel) | ⏳ | 待开发 |

#### 新增文件

| 文件 | 行数 | 说明 |
|------|------|------|
| `guardrails.ts` | ~180 | 输入/输出护栏系统，含 4 个内置规则 |
| `tracing.ts` | ~200 | 调用链追踪，环形缓冲区保存最近 1000 个 span |

#### 新增 API 端点

| 端点 | 方法 | 说明 |
|------|------|------|
| `/api/employee1/traces` | GET | 获取 trace 摘要（总 span 数、错误数、平均耗时） |
| `/api/employee1/traces/:id` | GET | 获取指定 span 的完整调用链 |
| `/api/employee1/guardrails` | GET | 获取所有 guardrail 状态 |
| `/api/employee1/guardrails/:name` | PUT | 启用/禁用指定 guardrail |

---

## 架构变更

### server.ts 拆分 (R1) — 已完成

原始 3380 行 → 当前 1220+ 行

**routes/ 模块 (12个, ~1900行):**

| 模块 | 行数 | 功能 |
|------|------|------|
| `agents.ts` | 210 | Agent 检测 + CRUD (registry) |
| `assistants.ts` | 189 | 助手 CRUD (registry) |
| `auth.ts` | 166 | JWT 认证 (registry) |
| `conversations.ts` | 209 | 对话 CRUD + 消息 + 设置 (registry) |
| `mcp.ts` | 79 | MCP 管理 (registry) |
| `cron.ts` | 81 | 定时任务 (registry) |
| `providers.ts` | 92 | 提供商 CRUD (registry) |
| `system.ts` | 65 | 系统信息 + 统计 (registry) |
| `logo.ts` | 16 | Logo 服务 (registry) |
| `stubs.ts` | 121 | 扩展/频道/Hub/Skills/WebUI |
| `services.ts` | 322 | Logo/FS/Shell/Env/CLI 服务 |
| `registry.ts` | 60 | 路由注册 + 分发机制（已类型化） |

**提取模式**: `registerHandler()` → 模块加载时自动注册 → `dispatchHandlers()` 依次调用

### 核心服务 (非 routes/)

| 文件 | 行数 | 功能 |
|------|------|------|
| `server.ts` | 1220+ | 入口 + WebSocket + 启动逻辑 + v3.0 API |
| `agent-service.ts` | 750+ | Pi SDK 封装 + Handoff + Tracing + Guardrails |
| `provider-pool.ts` | 237 | LLM 提供商池 |
| `message-bus.ts` | 370 | 内存队列 + JSONL 持久化 |
| `sub-agent-session.ts` | 406 | Agent 生命周期 (alive 模式) |
| `guardrails.ts` | ~180 | 输入/输出护栏 (NEW) |
| `tracing.ts` | ~200 | 调用链追踪 (NEW) |

---

## 已解决的 Bug

| # | 问题 | 修复 |
|---|------|------|
| R1 | server.ts 3000+ 行 | 拆为 12 模块 |
| R2 | 25处 req.on('data') 重复 | 替换为 collectBody |
| R3 | exec 命令注入 | sanitizePath + execFile/spawn |
| Y1 | ProviderPool 不刷新 | reload() + CRUD 集成 |
| Y2 | Handoff 无 custom tool | buildHandoffToolDefinitions() |
| C1 | collectBody 5处重复定义 | 统一使用 `utils.ts` 导入 |
| C2 | auth.ts getUserFromRequest 重复 | 使用 ctx 版本 |
| C4 | RouteCtx 大量 any 类型 | 替换为具体类型接口 |
| G3 | 空 catch 块 | 添加错误日志 |
| | Logo 路由丢失 | 新增 logo.ts (registry) |
| | mcp.ts 未导入 handleSystemRoutes | 修复导入 |
| | ctx.ts 未使用 | 已删除 |

## 待办

### 代码审查未解决 (低优先级)
- MessageBus 路径耦合 (Y3)
- 认证中间件化 (Y4)
- 日志级别区分 (G2)
- JSDoc 注释 (G3)

### 架构待决策 (记录在 agent-architecture-pending.md)
- 内联路由深度耦合闭包，需要 RouteContext 注入模式
- Tracing UI (DevTools panel)
- CI/CD pipeline
- 生产打包测试

---

## 已知关键文件

| 文件 | 说明 |
|------|------|
| `PRD.md` | v3.0.0 — 产品需求文档 |
| `docs/10-aionui-comparison.md` | vs AionUI 对比 |
| `docs/agent-architecture-pending.md` | 架构待决策 |
| `HANDOFF.md` | 交接文档 |
| `CLAUDE.md` | 项目上下文 |
| `bug/code-review-2026-05-31.md` | 最新代码审查报告 |
