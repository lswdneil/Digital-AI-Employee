# Employee #1 — Settings UI + WebUI 实现清单

## 背景

specai 原生的 Settings UI 和 WebUI 已经存在，它们通过 HTTP 连接 backend（Employee #1 server）。目前 Employee #1 server 有 14 个 stub 路由，Settings 页面能打开但 CRUD 操作会 404。

## 需要实现的 API 路由

### P0 — Provider 管理（Settings → Provider 配置页可用）

| # | 路由 | 方法 | 说明 |
|---|------|------|------|
| 1 | `POST /api/providers` | POST | 创建 provider→ `IProvider` |
| 2 | `PUT /api/providers/:id` | PUT | 更新 provider |
| 3 | `DELETE /api/providers/:id` | DELETE | 删除 provider |
| 4 | `GET /api/providers/:id/models` | GET | 列出 provider 的模型 |

### P1 — Provider 高级功能

| # | 路由 | 方法 | 说明 |
|---|------|------|------|
| 5 | `POST /api/providers/fetch-models` | POST | 通过 API 拉取远程模型列表 |
| 6 | `POST /api/providers/detect-protocol` | POST | 自动检测 API 协议 |

### P2 — Assistant 管理（Settings → Assistant 配置页可用）

| # | 路由 | 方法 | 说明 |
|---|------|------|------|
| 7 | `POST /api/assistants` | POST | 创建 assistant |
| 8 | `PUT /api/assistants/:id` | PUT | 更新 assistant |
| 9 | `DELETE /api/assistants/:id` | DELETE | 删除 assistant |
| 10 | `PATCH /api/assistants/:id/state` | PATCH | 启用/禁用 |
| 11 | `POST /api/assistants/import` | POST | 批量导入 |

### P3 — Custom Agent 管理（AgentSettings 页面可用）

| # | 路由 | 方法 | 说明 |
|---|------|------|------|
| 12 | `POST /api/agents/custom` | POST | 创建自定义 agent |
| 13 | `PUT /api/agents/custom/:id` | PUT | 更新自定义 agent |
| 14 | `DELETE /api/agents/custom/:id` | DELETE | 删除自定义 agent |
| 15 | `POST /api/agents/custom/try-connect` | POST | 测试连接 |
| 16 | `POST /api/agents/refresh` | POST | 刷新自定义 agent 列表 |
| 17 | `PATCH /api/agents/:id/enabled` | PATCH | 启用/禁用 agent |
| 18 | `POST /api/agents/health-check` | POST | 健康检查 |

### P4 — WebUI 启动（WebUI Settings 页面 → 点击 Enable）

| # | 路由 | 方法 | 说明 |
|---|------|------|------|
| 19 | `POST /api/webui/reset-password` | POST | 首次启用时生成初始密码 |
| 20 | `GET /api/auth/internal/users/system` | GET | 获取 admin 用户名 |
| 21 | `POST /api/auth/login` | POST | WebUI 浏览器模式登录 |

### P5 — Conversation 完整 CRUD（现有6个路由，需要补充）

| # | 路由 | 方法 | 说明 |
|---|------|------|------|
| 22 | `PATCH /api/conversations/:id` | PATCH | 更新会话（标题等） |
| 23 | `DELETE /api/conversations/:id` | DELETE | 删除会话 |
| 24 | `POST /api/conversations/:id/reset` | POST | 重置会话 |
| 25 | `POST /api/conversations/:id/cancel` | POST | 取消当前回复 |
| 26 | `POST /api/conversations/clone` | POST | 克隆会话 |
| 27 | `GET /api/conversations/:id/confirmations` | GET | 列出待确认项 |
| 28 | `POST /api/conversations/:id/confirmations/:call_id/confirm` | POST | 确认操作 |

### P6 — MCP + Remote Agents（锦上添花）

| # | 路由 | 方法 | 说明 |
|---|------|------|------|
| 29 | `POST /api/mcp/sync-to-agents` | POST | 同步 MCP 到 agents |
| 30 | `POST /api/mcp/remove-from-agents` | POST | 从 agents 移除 MCP |
| 31 | `GET /api/remote-agents` | GET | 列出远程 agents |
| 42 | `POST /api/remote-agents` | POST | 创建远程 agent |

## 推荐迭代顺序

```
Iteration 1 (P0):  Provider CRUD (4 routes)
   → Settings > Provider 页面可以新建/编辑/删除 provider ✓

Iteration 2 (P2):  Assistant CRUD (5 routes)
   → Settings > Assistant 页面可以新建/编辑/删除 assistant ✓

Iteration 3 (P3):  Custom Agent CRUD (7 routes)
   → AgentSettings > LocalAgents 页面可以管理自定义 agent ✓

Iteration 4 (P4):  WebUI 启动 (3 routes)
   → Settings > WebUI 点 Enable 可以启动 ✓

Iteration 5 (P1+P5): Provider 高级 + Conversation 增强 (10 routes)
   → 完整功能覆盖 ✓

Iteration 6 (P6):  MCP + Remote Agents (4 routes)
   → 锦上添花 ✓
```

## 存储策略

沿用 Phase 1 确定的 JSON 方式（不迁移 SQLite）：

- `{dataDir}/employee1-providers.json` — provider 配置
- `{dataDir}/employee1-assistants.json` — assistant 配置
- `{dataDir}/employee1-custom-agents.json` — 自定义 agent 配置
- `{dataDir}/employee1-conversations.json` — 会话数据
- 内存中 `settingsStore` — settings/client（已存在）
