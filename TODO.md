# 待办事项（Backlog）

> 待办跟踪文件。条目完成时移入 `docs/` 对应设计稿或删除，并在 commit message 中注明。
> 编码：UTF-8。新增条目时追加到 `## 待办` 段顶部。

## 待办

### 1. [PENDING] 移植 DSH 顶部状态栏：子 agent 状态 + 任务执行情况  <!-- 用户 2026-08 要求：先记录，暂不执行，后续提醒 -->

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
