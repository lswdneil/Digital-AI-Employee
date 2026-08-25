# 待办事项（Backlog）

> 待办跟踪文件。条目完成时移入 `docs/` 对应设计稿或删除，并在 commit message 中注明。
> 编码：UTF-8。新增条目时追加到 `## 待办` 段顶部。

## 待办

### 1. [PENDING] 本地 CLI Agent 多 Agent 对话（ACP 同屏对比）P2/P3  <!-- 用户 2026-08 要求：先记录，后续提醒 -->

**状态**：P1（单 Agent ACP 通路）已完成并提交（`routes/acp-client.ts`，commit 已入库：`spawn agent ACP server → SDK initialize/newSession/prompt → 流式 text chunk → message.stream 广播`；`smokeTestCli` 标记坏安装不可用；nanobot 已 available=false）。**下一步**：用户主动要求继续时，从 P2 开始。

**任务来源**：用户核心诉求——"同一问题/需求在同一窗口看到不同 agent 的回复和建议，不用开很多窗口交互，解决人类和 AGENT 交流注意力不集中的问题"。设计方向为 AI-native：一条消息喂多个本地 CLI agent（opencode/codex/claude 等，均走 ACP），同屏分栏对比。

**P2 — 多 Agent 并行 + 同屏分栏**：
- 会话模型支持 `type: 'acp-multi'`，`extra` 记录参与的 agent 列表
- 主进程按 agent 建 ACP session，并行 `runAcpPrompt`（复用 P1 的 `acp-client.ts`），逐条 stream 广播（每个 agent 独立 msg_id）
- renderer 分栏渲染：问题置顶，每个 agent 一栏（头像+名字+流式回复），横向滚动或网格布局；复用现有 `MessageAcpToolCall`/`MessageAcpPermission` 组件
- 会话持久化：各 agent 回复合并存为多条 assistant 消息（带 sender backend 标记，参考现有 `teammate_message` 结构）

**P3 — 对比体验产品化**：
- 每栏显示 agent 名 / 模型 / 耗时 / 成本
- "采纳"按钮：把某 agent 的回复设为主对话继续追问
- 差异高亮：标记某 agent 独有的洞见/方案（跨 agent diff）
- 会话恢复：ACP session 持久化（`acp_session` 表已存在，migration v26），断线/重启后 resume

**质量门禁**：tsc + employee1 vitest（新增 acp-multi 编排单测：并行失败隔离/msg_id 独立/持久化）+ CDP 端到端验证；不引入新依赖；i18n 新文案走 check-i18n；UI 遵循系统规则（语义 token/Arco/i18n）。

---

### 2. [PENDING] 移植 DSH 顶部状态栏：子 agent 状态 + 任务执行情况  <!-- 用户 2026-08 要求：先记录，暂不执行，后续提醒 -->

**状态**：方案已确认（2026-08 会话中完整评审，用户批准方案但要求暂不执行）。**下一步**：用户主动要求继续时，从 P1 开始。

**任务来源**：学习 `C:\Users\wd_al\work\github.important.download\deepseek-harness`（DSH）的顶部状态栏功能——显示"子 agent 的状态"和"任务执行情况"，移植到 1 号员工项目。

**方案摘要**（完整方案见本会话对话记录；要点如下）：

- **数据层（主进程）**：新增 `process/services/employee1/runtime-status/job-registry.ts`（轻量 JobRegistry，仿 DSH `packages/jobs/`）
  - `JobStatus = running | stopping | completed | killed | failed`；`JobView { id, kind, label, status, detail?, startedAt, finishedAt?, sessionId?, parentId? }`
  - 事件源接入四处：`agent-service.ts`（会话 run/stop → kind:'agent'）、`cron-scheduler`（→ kind:'cron'）、`conversations.ts` CLI spawn（→ kind:'cli'）、pi-multi-agent workflow `agent()` spawn（→ kind:'subagent' + parentId）
  - 变更广播复用现有 `Employee1AgentService.wsBroadcast`（全量快照 last-wins，仿 DSH `session/jobs` 帧）
- **传输**：基线 `GET /api/runtime/status`（registerHandler + JWT）+ WS `runtime.status` 增量；前端 `useRuntimeStatus()` hook（基线 + WS 订阅，无 WS 时 5s 轮询降级）
- **UI**：
  - `StateDot` 组件（`components/base/StateDot/`，四态：done/warning/ongoing/error，D+B token，ongoing 像素动画，respect reduced-motion）
  - `RuntimeStatusBadge` → **Titlebar 右侧**（theme 按钮旁）：运行中 agent 数 + live 任务数 badge + hover 面板
  - `TaskListAction`（仿 DSH `ui-jobs/JobListAction`）→ 会话头部下拉任务列表（1s 时钟计时）
  - 可选 P2：Sider 会话行状态点（仿 DSH `ui-workspace/Rows` 状态优先级）
  - 可选 P3：子 agent 目录树（仿 DSH `ui-subagent/SubagentCatalogAction`）
- **阶段**：P1 = registry + 基线 API + wsBroadcast + StateDot + Titlebar badge；P2 = 会话头部 TaskListAction + 任务中心页接入实时状态；P3（可选）= 会话行状态点 + 子 agent 树
- **待用户确认的 4 点**（确认后即可开工）：
  1. 子 agent 范围：仅 pi-multi-agent workflow subagent，还是也含 MCP/CLI agents（推荐：P1 先 workflow subagent + 运行中 agent 会话）
  2. 顶部栏形态：Titlebar 右侧紧凑 badge（推荐）vs 独立一栏
  3. 任务范围：agent 会话 + cron + CLI 是否够，是否加文件转换/officecli
  4. 推送方式：WS 全量快照（推荐，复用现有通道）vs 轮询

**质量门禁**（沿用既有流程）：tsc + employee1 vitest（新增 job-registry 单测：状态机/owner 隔离/last-wins）+ CDP 验证；时钟组件仅面板打开时运行；不引入新依赖；i18n 新文案走 check-i18n。
