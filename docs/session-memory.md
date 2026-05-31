# 1号员工 — Session Memory

**日期**: 2026-05-31  
**项目路径**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3`  
**子模块路径**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi`  
**项目原名**: AionUi → 已更名 **1号员工 / SPEC.AI**

---

## 最后状态

- `npm run dev` 可正常启动，162 测试全过
- 在桌面终端运行，非 headless 环境
- 当前在 `main` 分支，领先 origin 82 commits
- 父仓库在 `master` 分支

---

## 架构变更

### server.ts 拆分 (R1) — 已完成

原始 3380 行 → 当前 1171 行 (-65%)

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
| `registry.ts` | 46 | 路由注册 + 分发机制 |

**提取模式**: `registerHandler()` → 模块加载时自动注册 → `dispatchHandlers()` 依次调用

### 核心服务 (非 routes/)

| 文件 | 行数 | 功能 |
|------|------|------|
| `server.ts` | 1171 | 入口 + WebSocket + 启动逻辑 |
| `agent-service.ts` | 678 | Pi SDK 封装 + Handoff |
| `provider-pool.ts` | 237 | LLM 提供商池 |
| `message-bus.ts` | 370 | 内存队列 + JSONL 持久化 |
| `sub-agent-session.ts` | 406 | Agent 生命周期 (alive 模式) |

---

## 已解决的 Bug

| # | 问题 | 修复 |
|---|------|------|
| R1 | server.ts 3000+ 行 | 拆为 12 模块 |
| R2 | 25处 req.on('data') 重复 | 替换为 collectBody |
| R3 | exec 命令注入 | sanitizePath + execFile/spawn |
| Y1 | ProviderPool 不刷新 | reload() + CRUD 集成 |
| Y2 | Handoff 无 custom tool | buildHandoffToolDefinitions() |
| G1 | any 类型滥用 | 明确接口 |
| G4 | 助手数据硬编码 | JSON 文件加载 |
| | Logo 路由丢失 | 新增 logo.ts (registry) |
| | mcp.ts 未导入 handleSystemRoutes | 修复导入 |

## 待办

### 代码审查未解决 (低优先级)
- MessageBus 路径耦合 (Y3)
- 认证中间件化 (Y4)
- 日志级别区分 (G2)
- JSDoc 注释 (G3)

### 架构待决策 (记录在 agent-architecture-pending.md)
- 内联路由深度耦合闭包，需要 RouteContext 注入模式
- Agent 协作完善 (自定义 tool + 跨助手上下文)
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
