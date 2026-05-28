# 10 — AionUi 参考项目 vs OPC Employee #1 v3 全面对比分析

**版本**: 0.1.0  
**日期**: 2026-05-29  
**参考项目**: `C:\Users\wd_al\work\github.important.download\AionUi` (v2.1.5)  
**当前项目**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3`  
**审核 commit**: `a5210d7`

---

## 1. 架构哲学差异

| 维度 | AionUi（参考） | OPC Employee #1（当前项目） |
|------|---------------|--------------------------|
| **智能体核心** | `aionrs` — 外部二进制进程，通过 HTTP REST + WebSocket 通信 | Pi SDK — **进程内嵌入**的 AgentSession，零 IPC 开销 |
| **后端定位** | aioncore 是 **必选项**，应用围绕它构建 | aioncore 是 **可选项**，Employee #1 作为降级兜底 |
| **通信模式** | 渲染器 ↔ IPC ↔ 主进程 ↔ HTTP/WS ↔ aionrs 二进制 | 渲染器 ↔ IPC ↔ 主进程 ↔ **直接函数调用** (Pi SDK) |
| **LLM 管理** | 由 aionrs 后端管理 | 由 ProviderPool (TypeScript) 直接管理 |
| **扩展方式** | ACP 协议 + 扩展系统 | Pi SDK 工具 + MCP 客户端 + Skill 系统 |
| **多智能体** | 无内置编排（依赖外部 ACP 智能体） | 内置编排层：AgentTeamEngine + MessageBus + SubAgentSession |
| **默认代理** | aionrs（子进程） | employee1（进程内） |

---

## 2. 文件变更清单

### 2.1 完全相同的文件（~631 个，约占 97%）

AionUi 参考项目中 `packages/desktop/src/` 下除以下列出的文件外，**所有文件在 Employee1 项目中完全相同**。这包括：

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

## 3. 运行时 API 端点覆盖矩阵

### 3.1 数据流

```
用户 GUI 操作
    │
    ├─ IPC 通道（Electron native）→ ✅ 正常（窗口/对话框/通知/宠物/更新/WebUI）
    └─ HTTP REST API → ⚠️ 取决于 server.ts 实现
         │
         └─ httpBridge.ts → http://127.0.0.1:{port}/api/*
              │
              ├─ aioncore 模式: ✅ 100+ 端点全部可用
              └─ Employee1 模式: ⚠️ server.ts 仅 ~35 端点
```

### 3.2 端点覆盖详情

#### Agent 端点（`/api/agents/*`）— ✅ 基本完整

| 端点 | server.ts | 备注 |
|------|-----------|------|
| `GET /api/agents` | ✅ 200 | 返回 Employee1 + 自定义列表 |
| `POST /api/agents/custom` | ✅ | CRUD |
| `PUT /api/agents/custom/:id` | ✅ | — |
| `DELETE /api/agents/custom/:id` | ✅ | — |
| `PATCH /api/agents/:id/enabled` | ✅ | — |
| `POST /api/agents/health-check` | ✅ | 200 OK |

#### 提供商端点（`/api/providers/*`）— ✅ 基本完整

| 端点 | server.ts | 备注 |
|------|-----------|------|
| `GET /api/providers` | ✅ | 内存列表 |
| `POST /api/providers` | ✅ | CRUD |
| `PUT /api/providers/:id` | ✅ | — |
| `DELETE /api/providers/:id` | ✅ | — |
| `POST /api/providers/fetch-models` | ✅ | 硬编码模型列表 |
| `POST /api/providers/detect-protocol` | ✅ | 固定返回 openai |

#### 对话端点（`/api/conversations/*`）— 🟡 核心工作，部分缺失

| 端点 | server.ts | 状态 |
|------|-----------|------|
| `POST /api/conversations` | ✅ | — |
| `GET /api/conversations` | ✅ | 全部列表（无分页） |
| `GET /api/conversations/:id` | ✅ | — |
| `PATCH /api/conversations/:id` | ✅ | — |
| `DELETE /api/conversations/:id` | ✅ | — |
| `POST /api/conversations/:id/messages` | ✅ | **核心聊天** |
| `GET /api/conversations/:id/messages?page=` | ❌ **404** | 历史消息翻页 |
| `GET /api/conversations?cursor=&limit=` | ❌ **404** | 对话列表翻页 |
| `GET /api/conversations/:id/mode` | ❌ **404** | 模式切换 |
| `PUT /api/conversations/:id/mode` | ❌ **404** | 模式设置 |
| `GET /api/conversations/:id/model` | ❌ **404** | 模型切换 |
| `PUT /api/conversations/:id/model` | ❌ **404** | 模型设置 |
| `GET /api/conversations/:id/workspace` | ❌ **404** | 工作区文件树 |
| `GET /api/conversations/:id/slash-commands` | ❌ **404** | Slash 命令列表 |

#### 🔴 文件系统端点（`/api/fs/*`）— 全部缺失

约 **25 个端点**全部返回 404：
`/api/fs/dir`, `/api/fs/list`, `/api/fs/read`, `/api/fs/write`, `/api/fs/copy`, `/api/fs/remove`, `/api/fs/rename`, `/api/fs/metadata`, `/api/fs/image-base64`, `/api/fs/zip`, `/api/fs/watch/*`, `/api/fs/snapshot/*`, `/api/fs/office-watch/*`

#### 🔴 技能端点（`/api/skills/*`）— 全部缺失

约 **20 个端点**全部返回 404

#### 🔴 Cron 端点（`/api/cron/*`）— 全部缺失

约 **10 个端点**全部返回 404

#### 🟡 MCP 端点（`/api/mcp/*`）— 大部分缺失

| 端点 | server.ts |
|------|-----------|
| `GET /api/mcp/servers` | ✅ 空数组 |
| `POST /api/mcp/servers` | ❌ |
| `PUT/DELETE /api/mcp/servers/:id` | ❌ |
| `/api/mcp/test-connection` | ❌ |
| `/api/mcp/oauth/*` | ❌ |

#### 🟡 其他缺失端点

- `/api/shell/*`（5个）— 文件操作
- `/api/stt` — 语音转文字
- `/api/ppt-preview/*`, `/api/word-preview/*`, `/api/excel-preview/*` — Office 预览
- `/api/preview-history/*` — 预览历史
- `/api/document/convert` — 文档转换
- `/api/webui/change-password` — WebUI 密码修改

---

## 4. GUI 功能影响评估

| 严重程度 | GUI 区域 | 具体表现 |
|---------|---------|---------|
| 🔴 完全不可用 | 工作区文件树 | workspace 面板空白 |
| 🔴 完全不可用 | 文件快照/撤销 | 无法撤销 agent 文件修改 |
| 🔴 完全不可用 | Cron 定时任务 | Cron 页面报错 |
| 🔴 完全不可用 | 技能商城 | SkillsHub 页面空白 |
| 🔴 完全不可用 | 文件预览 | 无法读取文件内容 |
| 🔴 完全不可用 | 文件编辑器 | 无法读取工作区文件 |
| 🔴 完全不可用 | 消息搜索 | 搜索对话消息 404 |
| 🔴 完全不可用 | 助手规则编辑 | 设置页规则编辑器不工作 |
| 🟡 功能有限 | MCP 管理 | 可看列表，不可 CRUD |
| 🟡 功能有限 | 远程智能体 | 列表可见，不可编辑/删除/测试 |
| 🟡 功能有限 | 对话模式/模型切换 | 每个对话切换不工作 |
| 🟡 功能有限 | Slash 命令 | 菜单不显示列表 |
| 🟡 功能有限 | 历史翻页 | 加载更多不工作 |
| 🟡 功能有限 | 提供商模型列表 | 仅硬编码模型 |
| ✅ 正常 | 基础对话 | 发送消息→Pi SDK→流式显示 |
| ✅ 正常 | 智能体选择 | GUID 页面 |
| ✅ 正常 | 提供商 CRUD | 设置页面 |
| ✅ 正常 | 助手 CRUD | 设置页面 |
| ✅ 正常 | 自定义智能体 | 设置页面 |
| ✅ 正常 | Electron 原生功能 | 窗口/对话框/通知/WebUI |

---

## 5. 修复优先级

| 优先 | 修复项 | 复杂度 | 影响范围 |
|------|--------|--------|---------|
| P0 | `ICreateConversationParams.type` 添加 `'employee1'` | 低 | 对话创建流程 |
| P0 | server.ts 添加 GET conversations paginated | 中 | 历史对话加载 |
| P0 | server.ts 添加 conversation mode/model API | 中 | 模式/模型切换 |
| P1 | server.ts 添加 `/api/fs/read`, `/api/fs/dir`, `/api/fs/write` | 中 | 文件操作基本能力 |
| P1 | server.ts 添加 Cron CRUD | 高 | 定时任务 |
| P1 | server.ts 添加 MCP 服务器 CRUD | 中 | MCP 管理 |
| P2 | server.ts 添加 Skill 端点 | 高 | 技能系统 |
| P2 | server.ts 添加文件预览端点 | 中 | Office/PDF 预览 |
| P3 | 语音/Shell/文档转换等次要端点 | 低 | 边缘功能 |

---

## 6. 代码对比统计

| 指标 | AionUi 参考 | Employee #1 v3 | 差异 |
|------|------------|----------------|------|
| desktop/src 源文件数 | ~638 | ~651 | +13 新增 |
| 完全相同文件数 | — | ~631 | 97% 继承率 |
| 修改文件数 | — | 8 | ~1% 修改率 |
| 新增文件数 | — | 13 | ~2% 新增率 |
| 核心差异 | aionrs 子进程 | Pi SDK 进程内 | 架构替换 |
| 独有能力 | 16 通道/移动端/成熟测试 | 编排层/ProviderPool/Skill 规划 | 非对称 |
