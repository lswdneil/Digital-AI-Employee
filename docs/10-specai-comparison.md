# 10 — 1号员工 vs specai 全面对比分析（已更新）

**版本**: 1.0.0  
**最后更新**: 2026-05-30  
**参考项目**: [iOfficeAI/specai](https://github.com/iOfficeAI/specai) (v2.1.5)  
**当前项目**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3` (1号员工)

---

## 1. 架构哲学差异

| 维度 | specai（参考） | OPC Employee #1（当前项目） |
|------|---------------|--------------------------|
| **智能体核心** | `aionrs` — 外部二进制进程，通过 HTTP REST + WebSocket 通信 | Pi SDK — **进程内嵌入**的 AgentSession，零 IPC 开销 |
| **后端定位** | aioncore 是 **必选项**，应用围绕它构建 | aioncore 已完全移除，**1号员工 = 唯一后端** |
| **通信模式** | 渲染器 ↔ IPC ↔ 主进程 ↔ HTTP/WS ↔ aionrs 二进制 | 渲染器 ↔ IPC ↔ 主进程 ↔ **直接函数调用** (Pi SDK) |
| **LLM 管理** | 由 aionrs 后端管理 | 由 ProviderPool (TypeScript) 直接管理 |
| **扩展方式** | ACP 协议 + 扩展系统 | Pi SDK 工具 + MCP 客户端 + Skill 系统 |
| **多智能体** | 无内置编排（依赖外部 ACP 智能体） | 内置编排层：AgentTeamEngine + MessageBus + SubAgentSession |
| **默认代理** | aionrs（子进程） | employee1（进程内） |

---

## 2. 文件变更清单

### 2.1 完全相同的文件（~631 个，约占 97%）

specai 参考项目中 `packages/desktop/src/` 下除以下列出的文件外，**所有文件在 Employee1 项目中完全相同**。这包括：

- `common/adapter/` — 全部 11 个文件
- `common/api/` — 全部 10 个文件
- `common/chat/` — 全部 12 个文件
- `common/config/` — 全部 10 个文件
- `common/types/` — 除 `detectedAgent.ts` 和 `agentModes.ts` 外全部 18 个文件
- `common/utils/` — 全部 12 个文件
- `common/platform/` — 全部 5 个文件
- `preload/` — 全部 4 个文件
- `process/backend/` — 除 `binaryResolver.ts` 外全部 2 个文件
- `process/bridge/` — 除 `index.ts` 外全部 10 个文件（`employee1Bridge.ts` 为新增）
- `process/feedback/` — 1 个文件
- `process/pet/` — 全部 6 个文件
- `process/resources/` — 全部 2 个文件
- `process/services/` — 除 `employee1/` 新增模块外全部 8 个文件
- `process/startup/` — 全部 3 个文件
- `process/utils/` — 全部 21 个文件
- `renderer/` — 除 5 个已修改文件外约 550 个文件全部相同

### 2.2 已修改的文件（6 个）

| 文件 | 变更内容 |
|------|---------|
| `index.ts` | 新增 `Employee1AgentService`, `startEmployee1Server`, `initEmployee1Bridge` 导入；handleAppReady 中 Employee1 初始化逻辑 + aioncore 降级启动 |
| `common/types/agent/detectedAgent.ts` | `DetectedAgentKind` 新增 `'employee1'`；新增 `KindFields['employee1']`（version, model, status） |
| `common/types/agent/agentModes.ts` | `FULL_AUTO_MODE` 新增 `employee1: 'yolo'` |
| `process/backend/binaryResolver.ts` | aioncore 设为可选 (`exitOnFailure: false`) |
| `renderer/utils/model/agentLogo.ts` | `AGENT_LOGO_PATH_MAP` 新增 `employee1: 'brand/employee1.svg'` |
| `renderer/utils/model/agentTypes.ts` | `AgentType` 新增 `'employee1'`；`fetchDetectedAgents()` 中 Employee1 兜底逻辑 |
| `renderer/utils/model/agentModes.ts` | `AGENT_MODES` 新增 `employee1: [{default}, {auto_edit}, {yolo}]` |
| `renderer/pages/guid/hooks/useGuidAgentSelection.ts` | 默认选中智能体从 `'aionrs'` 改为 `'employee1'` |

### 2.3 新增的文件（13 个）

| 文件 | 行数 | 功能 |
|------|------|------|
| `process/bridge/employee1Bridge.ts` | 93 | Employee1 IPC 桥定义 + `getAgentService()` 导出 + `initEmployee1Bridge()` 注册 |
| `process/services/employee1/agent-service.ts` | 475 | Pi SDK AgentSession 封装：生命周期/会话持久化/事件转发/Channel 初始化/Cron |
| `process/services/employee1/provider-pool.ts` | 211 | 多 LLM 提供商池：13 平台映射/存储加载/运行时模型切换 |
| `process/services/employee1/server.ts` | 1537 | HTTP+WS 服务器：约 35 个 REST 端点 / WebSocket 推送 |
| `process/services/employee1/channels/channel-plugin.ts` | — | 通道插件抽象接口 |
| `process/services/employee1/channels/cron-scheduler.ts` | — | Cron 调度器 |
| `process/services/employee1/channels/telegram.ts` | — | Telegram 通道实现 |
| `process/services/employee1/orchestration/agent-team-engine.ts` | 105 | 编排引擎入口：策略选择/Agent 创建/结果汇总 |
| `process/services/employee1/orchestration/team-strategy.ts` | 254 | 3 种策略（Sequential/Parallel/Review）+ 拓扑排序 |
| `process/services/employee1/orchestration/message-bus.ts` | 135 | JSONL 文件收件箱 + Protocol |
| `process/services/employee1/orchestration/sub-agent-session.ts` | 109 | Pi SDK SubAgentSession 封装器 |
| `renderer/assets/logos/brand/employee1.svg` | — | Employee1 SVG 图标 |
| `renderer/assets/logos/brand/employee1.png` | — | Employee1 PNG 图标 |

---

## 3. 运行时 API 端点覆盖矩阵（已更新 2026-05-30）

### 3.1 数据流

```
用户 GUI 操作
    │
    ├─ IPC 通道（Electron native）→ ✅ 正常
    └─ HTTP REST API → 1号员工 server.ts 实现
         │
         └─ httpBridge.ts → http://127.0.0.1:{port}/api/*
              │
              └─ 1号员工模式: server.ts ~75 端点（覆盖率 ~75%）
```

### 3.2 端点覆盖详情

#### Agent 端点（`/api/agents/*`）— ✅ 完整

| 端点 | 状态 |
|------|------|
| `GET /api/agents` | ✅ Employee1 + 自定义列表 |
| `POST /api/agents/custom/try-connect` | ✅ |
| `POST /api/agents/custom` | ✅ CRUD |
| `PUT /api/agents/custom/:id` | ✅ |
| `DELETE /api/agents/custom/:id` | ✅ |
| `PATCH /api/agents/:id/enabled` | ✅ |
| `POST /api/agents/health-check` | ✅ |

#### 提供商端点（`/api/providers/*`）— ✅ 完整

| 端点 | 状态 |
|------|------|
| `GET /api/providers` | ✅ 自动认证 |
| `POST /api/providers` | ✅ CRUD |
| `PUT /api/providers/:id` | ✅ |
| `DELETE /api/providers/:id` | ✅ |
| `POST /api/providers/fetch-models` | ✅ |
| `POST /api/providers/detect-protocol` | ✅ |

#### 对话端点（`/api/conversations/*`）— ✅ 核心完整

| 端点 | 状态 |
|------|------|
| `POST /api/conversations` | ✅ |
| `GET /api/conversations` | ✅ 有分页参数 |
| `GET /api/conversations/active-count` | ✅ |
| `POST /api/conversations/clone` | ✅ |
| `GET /api/conversations/:id` | ✅ |
| `PATCH /api/conversations/:id` | ✅ |
| `DELETE /api/conversations/:id` | ✅ |
| `POST /api/conversations/:id/messages` | ✅ **核心聊天** |
| `GET /api/conversations/:id/messages` | ✅ **分页消息** |
| `POST /api/conversations/:id/reset` | ✅ |
| `POST /api/conversations/:id/cancel` | ✅ |
| `GET /api/conversations/:id/mode` | ✅ |
| `PUT /api/conversations/:id/mode` | ✅ |
| `GET /api/conversations/:id/model` | ✅ |
| `PUT /api/conversations/:id/model` | ✅ |
| `POST /api/conversations/:id/warmup` | ✅ |
| `GET /api/conversations/:id/slash-commands` | ✅ 返回空列表 |
| `GET /api/conversations/:id/confirmations` | ✅ |
| `POST /api/conversations/:id/confirmations/:call_id/confirm` | ✅ |
| `GET /api/conversations/:id/approvals/check` | ✅ |
| `POST /api/conversations/:id/side-question` | ✅ |

#### 文件系统端点（`/api/fs/*`）— ✅ 基本完整

| 端点 | 状态 | 说明 |
|------|------|------|
| `POST /api/fs/dir` | ✅ | `fs.readdirSync` |
| `POST /api/fs/list` | ✅ | 递归遍历 |
| `POST /api/fs/read` | ✅ | `fs.readFileSync` |
| `POST /api/fs/read-buffer` | ✅ | base64 |
| `POST /api/fs/write` | ✅ | `fs.writeFileSync` + mkdirp |
| `POST /api/fs/copy` | ✅ | `fs.copyFileSync` |
| `POST /api/fs/remove` | ✅ | `fs.unlinkSync` / `rmSync` |
| `POST /api/fs/rename` | ✅ | `fs.renameSync` |
| `POST /api/fs/metadata` | ✅ | `fs.statSync` |
| `POST /api/fs/temp` | ✅ | `os.tmpdir()` |
| `POST /api/fs/image-base64` | ✅ | data URI + MIME |
| `POST /api/fs/fetch-remote-image` | ✅ | HTTP fetch |
| `POST /api/fs/zip` | 🟡 stub | 需要 archiver |
| `POST /api/fs/snapshot/*` (5个) | ❌ | 文件快照系统 |
| `POST /api/fs/watch/*` (3个) | ❌ | 文件监听 |
| `POST /api/fs/office-watch/*` (2个) | ❌ | Office 文件监听 |

#### Shell 端点（`/api/shell/*`）— ✅ 完整

| 端点 | 状态 |
|------|------|
| `POST /api/shell/open-file` | ✅ `start`/`open` |
| `POST /api/shell/show-item-in-folder` | ✅ explorer / open -R |
| `POST /api/shell/open-external` | ✅ 浏览器打开 |
| `POST /api/shell/check-tool-installed` | ✅ `where`/`which` |
| `POST /api/shell/open-folder-with` | ✅ `"\${app}" "\${folder}"` |

#### 技能端点（`/api/skills/*`）— 🟡 stub

| 端点 | 状态 |
|------|------|
| `GET /api/skills/paths` | ✅ stub |
| `GET /api/skills/builtin-auto` | ✅ stub |
| `POST /api/skills/builtin-rule` | ✅ stub |
| `POST /api/skills/builtin-skill` | ✅ stub |
| `POST /api/skills/assistant-rule/read` | ✅ stub |
| `POST /api/skills/assistant-rule/write` | ✅ stub |

#### MCP 端点（`/api/mcp/*`）— ✅ 基本完整

| 端点 | 状态 |
|------|------|
| `GET /api/mcp/servers` | ✅ 内存存储 |
| `GET /api/mcp/servers/:id` | ✅ CRUD by ID |
| `POST /api/mcp/servers` | ✅ |
| `PUT /api/mcp/servers/:id` | ✅ |
| `DELETE /api/mcp/servers/:id` | ✅ |
| `POST /api/mcp/servers/import` | ✅ 批量导入 |
| `POST /api/mcp/test-connection` | ✅ |
| `POST /api/mcp/sync-to-agents` | ✅ |
| `POST /api/mcp/remove-from-agents` | ✅ |
| `GET /api/mcp/agent-configs` | ✅ |
| `GET /api/mcp/oauth/*` | ✅ |

#### Cron 端点（`/api/cron/*`）— ✅ 基本完整

| 端点 | 状态 |
|------|------|
| `GET /api/cron/jobs` | ✅ |
| `POST /api/cron/jobs` | ✅ |
| `PUT /api/cron/jobs/:id` | ✅ |
| `DELETE /api/cron/jobs/:id` | ✅ |

#### 远程智能体端点（`/api/remote-agents/*`）— ✅ 完整

| 端点 | 状态 |
|------|------|
| `GET /api/remote-agents` | ✅ |
| `POST /api/remote-agents` | ✅ CRUD |
| `GET /api/remote-agents/:id` | ✅ |
| `PUT /api/remote-agents/:id` | ✅ |
| `DELETE /api/remote-agents/:id` | ✅ |
| `POST /api/remote-agents/:id/handshake` | ✅ |
| `POST /api/remote-agents/test-connection` | ✅ |

#### 助手端点（`/api/assistants/*`）— ✅ 完整

| 端点 | 状态 |
|------|------|
| `GET /api/assistants` | ✅ 21个内置助手 |
| `POST /api/assistants` | ✅ CRUD |
| `POST /api/assistants/import` | ✅ |
| `PUT /api/assistants/:id` | ✅ |
| `DELETE /api/assistants/:id` | ✅ |
| `PATCH /api/assistants/:id/state` | ✅ |

#### 认证端点（`/api/auth/*`）— ✅ Desktop 自动认证

| 端点 | 状态 |
|------|------|
| `POST /api/auth/login` | ✅ JWT |
| `POST /api/auth/refresh` | ✅ |
| `POST /api/auth/logout` | ✅ |
| `GET /api/auth/user` | ✅ |
| `POST /api/auth/setup` | ✅ |
| `GET /api/auth/status` | ✅ |

#### 其他端点

| 端点 | 状态 |
|------|------|
| `GET /api/settings/client` | ✅ |
| `PUT /api/settings/client` | ✅ |
| `GET /api/system/info` | ✅ |
| `GET /api/employee1/stats` | ✅ |
| `POST /api/webui/change-password` | ✅ |
| `POST /api/webui/change-username` | ✅ |
| `POST /api/webui/generate-qr-token` | ✅ |
| `POST /api/webui/reset-password` | ✅ |
| `GET /api/extensions` (5个) | ✅ stub |
| `GET /api/hub` (4个) | ✅ stub |
| `GET /api/channel/*` (10个) | ✅ stub |
| `/api/star-office/detect` | 🟡 stub `{ installed: false }` |
| `/api/stt` | 🟡 stub |
| `/api/ppt-preview/*` | ❌ 缺失 |
| `/api/word-preview/*` | ❌ 缺失 |
| `/api/excel-preview/*` | ❌ 缺失 |
| `/api/preview-history/*` | ❌ 缺失 |
| `/api/document/convert` | ❌ 缺失 |

---

## 4. GUI 功能影响评估（已更新 2026-05-30）

| 严重程度 | GUI 区域 | 状态 | 说明 |
|---------|---------|------|------|
| 🔴 不可用 | 文件快照/撤销 | ❌ | 需要 `/api/fs/snapshot/*` |
| 🔴 不可用 | 文件监听 | ❌ | 需要 `/api/fs/watch/*` |
| 🔴 不可用 | Office 预览 | ❌ | 需要 `/api/*-preview/*` |
| 🔴 不可用 | 技能商城 | 🟡 | Skills 端点 stub，需填充内容 |
| 🔴 不可用 | 助手规则编辑 | 🟡 | Skills 端点 stub |
| 🟡 有限 | 对话列表翻页 | 🟡 | 返回全部，缺 cursor/limit |
| 🟡 有限 | 提供商模型列表 | 🟡 | 硬编码模型 |
| 🟡 有限 | MCP 管理 | 🟡 | 运行时内存存储，不持久 |
| ✅ 正常 | 智能体选择 | ✅ | 21个助手正常加载 |
| ✅ 正常 | 基础对话 | ✅ | Pi SDK 流式对话 |
| ✅ 正常 | 文件操作 | ✅ | 读写复制重命名删除 |
| ✅ 正常 | 提供商/助手 CRUD | ✅ | 设置页面完整 |
| ✅ 正常 | 对话模式/模型切换 | ✅ | GET/PUT 端点完备 |
| ✅ 正常 | Slash 命令 | ✅ | 返回空列表，不报错 |
| ✅ 正常 | 历史消息 | ✅ | 分页端点可用 |
| ✅ 正常 | Cron 定时任务 | ✅ | 完整 CRUD |
| ✅ 正常 | 远程智能体 | ✅ | 完整 CRUD + handshake |
| ✅ 正常 | 自定义智能体 | ✅ | 完整 CRUD |
| ✅ 正常 | MCP 管理 | ✅ | 列表/CRUD/导入 |
| ✅ 正常 | WebUI 密码管理 | ✅ | 修改密码/用户名/二维码 |
| ✅ 正常 | Electron 原生功能 | ✅ | 窗口/对话框/通知/更新 |
| 🆕 新增 | Office 文档生成 | ✅ | 11个 OfficeCLI 技能 |
| 🆕 新增 | 21个内置助手 | ✅ | 与AionCore一致 |

---

## 5. 修复状态（2026-05-30）

### ✅ 本次 session 已完成

| 修复项 | 说明 |
|--------|------|
| 白屏修复 | 端口传递 + preload + renderer 构建 |
| 桌面模式认证 | `requireAuth` 自动通过 Electron 请求 |
| 文件系统端点 | 14个 `/api/fs/*` 真实实现 |
| Shell 端点 | 5个 `/api/shell/*` 真实实现 |
| MCP CRUD | GET/PUT/DELETE by ID |
| MCP 批量导入 | 返回服务器数组而非统计对象 |
| 助手列表 | 从6个扩展到21个（匹配 AionCore） |
| Office 技能 | 11个 OfficeCLI SKILL.md 加载 |
| OfficeCLI 打包 | postinstall + build pipeline + afterPack |
| 测试修复 | `ClientFactory.test.ts` mock 路径 |
| Logo | 替换为 1号员工 logo |

### 🔲 仍待修复（按优先级）

| 优先级 | 修复项 | 依赖 |
|--------|--------|------|
| P1 | 文件快照/撤销系统 (`/api/fs/snapshot/*`) | 需要工作区快照逻辑 |
| P1 | 文件监听 (`/api/fs/watch/*`) | 需要 `fs.watch` 集成 |
| P1 | 对话列表翻页 (`cursor&limit`) | 需要分页查询实现 |
| P2 | Skills 端点完整实现 | 需要从 assets 加载 SKILL.md |
| P2 | Office 文件预览 | 需要集成预览引擎 |
| P2 | 助手规则编辑 | 需要 rules/*.md 加载 + API |
| P3 | 语音转文字 | 边缘功能 |
| P3 | 文档格式转换 | 边缘功能 |
| P3 | aioncore 残留清理 | `BackendLifecycleManager` 等 |

---

## 6. 代码对比统计

| 指标 | specai 参考 | Employee #1 v3 | 差异 |
|------|------------|----------------|------|
| desktop/src 源文件数 | ~638 | ~651 | +13 新增 |
| 完全相同文件数 | — | ~631 | 97% 继承率 |
| 修改文件数 | — | 8 | ~1% 修改率 |
| 新增文件数 | — | 13 | ~2% 新增率 |
| 核心差异 | aionrs 子进程 | Pi SDK 进程内 | 架构替换 |
| 独有能力 | 16 通道/移动端/成熟测试 | 编排层/ProviderPool/Skill 规划 | 非对称 |
