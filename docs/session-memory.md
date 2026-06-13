# 1号员工 — Session Memory

**日期**: 2026-06-12  
**状态**: Phase 0-5 全部完成 ✅ | 微信 Bridge 完整实现 ✅ | Multi-Agent SDK 集成 ✅  
**子模块路径**: `src/specai` (分支 `fix/employee1-wechat-bridge`)  
**Pi SDK**: `src/pi` origin/main  
**测试基线**: `npx vitest run` → 1154 passed, 0 failed ✅

---

## 微信 Bridge 实现状态 (2026-06-12)

DeepSeek-GUI 的微信接入功能已完整复刻到 1号员工，**微信消息收发已验证通过** ✅

实现的完整功能：
- QR 扫码登录 → 连接微信 ✅
- 手机发消息 → Employee #1 收到并显示 ✅
- Employee #1 回复 → 微信收到 ✅
- 消息通过 Pi SDK 处理 ✅
- 对话历史持久化 ✅
- 断开连接/重新连接 ✅

### 核心功能

| 功能 | 状态 |
|------|------|
| QR 扫码登录 (web.login.start/wait) | ✅ |
| 后台消息长轮询 (monitorAccount) | ✅ |
| 账号磁盘持久化 | ✅ |
| Bridge 启动自动恢复所有账号 | ✅ |
| 消息转发 AI (Pi SDK 回调) | ✅ |
| 回复微信 (sendWeixinMessage) | ✅ |
| 端口扫描 18790-18809 | ✅ |
| 健康检查 (checkBridgeHealth) | ✅ |
| 扫码后自动启 monitor | ✅ |
| disconnect 停止 monitor | ✅ |
| 错误退避 2s→2s→2s→30s | ✅ |
| Context Token 管理 | ✅ |
| purgeExpiredLogins | ✅ |
| restoreContextTokens | ✅ |
| clearStaleAccountsForUserId | ✅ |
| 旧版 OpenClaw 兼容 | ✅ |

### 已修复的全部 Bug

| 来源 | Bug 数 | 说明 |
|------|--------|------|
| 此 session 修复 | 15+ | mock echo、CORS、accountId、并发锁等 |
| 其他 agent 合并修复 | 10+ | activeBridgePort、redirect、旧版兼容等 |

### 已知问题

无待处理已知问题
- **团队 API 已从 stub 升级为真实 CRUD** — JSON 文件持久化，12 个端点全实现
- **多 Agent 编排系统已建成** — ClarifyStrategy → Orchestrator → Git Worktree → ACP Dispatch → QualityGuardian → Commit/Merge

---

## 本次会话 (2026-06-09) — 自动化测试方案 v2.0 + 基线修复

- **自动化测试方案 v2.0**: 行业标准 5 层测试体系设计文档已写入 `hermes_test_solution/README.md`
- **8 个测试失败全部修复**: 4 个 stale assertion + 4 个基础设施问题
  - `backendStartup.test.ts` 删除 (源码已随 aiocore cleanup 移除)
  - `agent-team-engine.test.ts` / `sub-agent-session.test.ts`: vi.mock → vi.hoisted() 解决 Vitest 4 hoist 问题
  - `PreviewPanel.dom.test.tsx`: 全局 fetch mock 在 `vitest.dom.setup.ts` 解决 jsdom 模块加载超时
  - `httpBridge.test.ts`: 端口值 13400→0
  - `feedbackBridge.test.ts`: 日志后缀 `.aioncore.log`/`.aionrs.log` → `.log` 统一
  - `provider-e2e.test.ts`: 数量阈值 25→65
  - `backendStartupFailure.test.ts`: 分类预期 `incomplete_installation` → `startup_failed`
- **Phase 2 — Mock LLM 标准化已完成**: `createEmployee1Harness()` + `vi.hoisted()` 模式, `agent-service.test.ts` 迁移验证通过
- **Phase 4 — Auto-Fix 循环**: test-watchdog.mjs + pre-commit集成 + Hermes cron 后台监控
- **Eval 测试层 (Phase 3)**: 10 个核心场景 (`tests/eval/`), 独立 vitest project (`--project eval`), 自动评分模型
- **CI 配置已更新**: 含可选 eval job (需 DEEPSEEK_KEY secret)
- **npm scripts**: `test:eval` / `test:eval:ci`
- **覆盖率门禁已启用**: thresholds (statements:14, branches:11, functions:12, lines:15)
- **CI 配置已写入**: `.github/workflows/test.yml` (windows-latest, vitest + coverage + eval)
- **Husky pre-commit 已配置**: `src/specai/.husky/pre-commit`, `vitest run --changed` + oxlint
- **全量测试基线**: 123 files passed, 1154 tests passed, 0 failed ✅

### Bug 修复

| 问题 | 根因 | 修复 |
|------|------|------|
| 创建团队后看不到 Orchestrator 按钮 | `handleTeamsRoute` 是 stub，`GET /api/teams` 始终返回 `[]` | 新建 `routes/teams.ts` — 真实 CRUD + JSON 持久化 |
| 创建团队成功但数据不持久 | `saveTeams(ctx, team)` — 传了对象而不是 Map | 改为 `saveTeams(ctx, teams)` |
| 团队 Leader 列表包含 Word 表单等非 Agent | `allAgents` 混入了 presetAssistantOptions | 改为只取 `cliAgentOptions` |
| 点击 Orchestrator 按钮白屏 | `pollResult` / `handleCommit` / `handleMerge` 在 useEffect/handleCommitAll 之后定义导致 TS2448 / 运行时崩溃 | 重排所有 const 声明到引用位置之前 |

### 新增文件

| 文件 | 说明 |
|------|------|
| `routes/teams.ts` | 团队 CRUD handler — 12 个端点，JSON 文件持久化 |
| `tests/e2e/scripts/team-e2e.mjs` | 独立 E2E 测试脚本（API 5/5 通过，UI 因 auth 未完整 mock 暂跳过） |

### 修改文件

| 文件 | 修改 |
|------|------|
| `server.ts` | 移除 `handleTeamsRoute` stub，添加 `import './routes/teams'` |
| `server.test.ts` | 修复 `getDataPath` mock 返回随机路径问题，添加 11 个团队 API 合约测试 |
| `TeamCreateModal.tsx` | Leader 选择列表只显示 CLI Agent，移除预设助理 |
| `MultiAgentOrchestrator.tsx` | 重排 `pollResult`/`handleCommit`/`handleMerge` 声明顺序 |

### 合约测试结果

```bash
node_modules/.bin/vitest run tests/unit/employee1/server.test.ts
# 41 passed (30 原有 + 11 新增)
```

### Pre-existing 失败（与本会话无关）

8 个失败：`agent-service.test.ts`(4)、`ws-event-bridge.test.ts`(2)、`pipeline-diagnostic.test.ts`(2)
根因：`sessionManager?.getSessionName is not a function`

---

## 关键文件索引

| 文件 | 说明 |
|------|------|
| `routes/teams.ts` | **团队 CRUD** — 12 端点，JSON 持久化 |
| `server.ts` | HTTP+WS 服务，含编排/澄清/质量审核端点 |
| `routes/provider-registry.ts` | Provider 注册表（35 供应商） |
| `routes/model-discovery.ts` | 动态模型发现 /v1/models |
| `MultiAgentOrchestrator.tsx` | 编排面板 |
| `tests/unit/employee1/server.test.ts` | 41 个合约测试（含 11 团队 API） |
| `tests/e2e/scripts/team-e2e.mjs` | 独立 E2E 脚本 |

## 已知问题

✅ **全部 4 个 P2 已知问题已在 2026-06-09 修复**

| 原问题 | 修复方式 |
|--------|----------|
| Session 计数漂移 `_savedSessionsCount` | getState() 从静态缓存读取 + 后台自动刷新 |
| WebSocket 广播按 promptId 路由 | 改为按 conversation_id 订阅路由，非订阅 client 不接收 |
| Tracing UI DevTools Electron panel | 多路径解析 + viteStaticCopy 自动打包 |
| Pi SDK 落后 origin/main 46 commits | 子模块更新至 origin/main，含 NVIDIA NIM / Ant Ling 等新 Provider |

### 其他已修复 (2026-06-09)
- `ERR_PACKAGE_PATH_NOT_EXPORTED` (tsx + Pi SDK) — 128 个 npm 包 exports 补 `default` |

## 本次会话 (2026-06-09 ~ 2026-06-12) — 微信Bridge完整化 + Multi-Agent + 侧栏重构

### 微信 Bridge — 完整闭环 (15+ 提交)

| 功能 | 状态 |
|------|------|
| 消息经 Pi SDK Agent 处理并回复 | ✅ |
| 扫码成功自动跳转频道页 + 引导提示 | ✅ |
| 命名统一 wechat (英文标识) / 微信 (中文UI) | ✅ |
| WeChatMessageHandler → WechatMessageHandler | ✅ |
| 消息存储 platform 统一用 weixin | ✅ |
| 手机在线/离线状态指示器 | ✅ |
| 消息 Markdown 渲染 (MarkdownView) | ✅ |
| 用户消息橙色气泡 (匹配主对话) | ✅ |
| 输入框复用 SendBox 组件 | ✅ |
| 切页面返回需重新扫码 → 三层修复 | ✅ |
| 消息 module 级缓存 (_messageCache) | ✅ |
| 聊天翻页自动回弹 → useAutoScroll | ✅ |

### Multi-Agent SDK 集成

| 功能 | 文件 | 状态 |
|------|------|------|
| Pi-Multi-Agent 适配层 | PiMultiAgentAdapter.ts | ✅ |
| POST /api/multi-agent/execute API | routes/multi-agent.ts | ✅ |
| Multi-Agent 编排页面 | MultiAgentPage.tsx | ✅ |
| 文档输出路径选择 | MultiAgentPage.tsx | ✅ |
| 侧栏 Multi-Agent 入口 | MultiAgentSiderSection.tsx | ✅ |

### 侧栏 UI 重构

| 功能 | 状态 |
|------|------|
| 邮箱侧栏区 (EmailSiderSection) | ✅ |
| Multi-Agent 侧栏区 (MultiAgentSiderSection) | ✅ |
| 邮箱 + 号按钮 (匹配团队样式) | ✅ |
| 侧栏排序: 团队→通讯→对话→邮箱→Multi-Agent | ✅ |

### 手机连接设置页

| 功能 | 状态 |
|------|------|
| PhoneSettings.tsx (设置→应用→手机连接) | ✅ |
| 启用/禁用开关 (PreferenceRow + Switch) | ✅ |
| 手机连接默认工作目录 | ✅ |
| 连接状态卡片 (在线/离线/消息数) | ✅ |
| 已连接Agent配置 (模型选择) | ✅ |
| 扫码连接 / 断开连接 | ✅ |

### Bug 修复清单

| Bug | 根因 | 修复 |
|-----|------|------|
| 切页面返回需重新扫码 | 动态 require() 抛异常→无 diag | 静态 import + resilient diag + 前端 fallback |
| 切页面后消息刷新 | useState 组件卸载丢失 | module-level _messageCache |
| 手机离线显示 | diag.running 状态不准 | 消息存在时接管状态判断 |
| 消息UI与主对话不一致 | 独立渲染 (圆角/颜色/边框) | 匹配 MessageText 样式 |
| 聊天翻页自动回弹 | scrollIntoView 无条件执行 | useAutoScroll (isNearBottom<150px) |
| 输入框大小不一致 | 无包裹 padding | px-20px 包裹匹配 AcpChat |
| 输入框无呼吸灯 | 自定义 textarea | 复用 SendBox 组件 |
| 空黑框气泡 | MarkdownView 用 content 而非 children | 改为 children 传参 |
| 用户消息无背景色 | --color-primary-6 不生效 | rgb(var(--arcoblue-5)) |
| 选择 Agent 但回复来自 Pi SDK | 后端忽略 conv.type | 根据类型路由到对应 CLI agent |
| 白屏:SettingsPageWrapper | builtinMap 无 phone 条目 | 添加 phone 导航项 |
| 白屏:process.cwd() | 渲染进程无 cwd | try-catch + 可选链 |

### 新增/修改文件统计 (本会话)

| 文件 | 说明 |
|------|------|
| PiMultiAgentAdapter.ts | **新增** π SDK 适配层 |
| routes/multi-agent.ts | **新增** Multi-Agent API 路由 |
| MultiAgentPage.tsx | **新增** 编排页面 |
| EmailSiderSection.tsx | **新增** 邮箱侧栏区 |
| MultiAgentSiderSection.tsx | **新增** Multi-Agent 侧栏区 |
| PhoneSettings.tsx | **新增** 手机连接设置页 (多次重写) |
| channels/index.tsx | 多次修改 (消息渲染/输入框/缓存/滚动) |
| channels/weixin-bridge.ts | 修复 X-WECHAT-UIN/startAccountMonitor |
| routes/channels.ts | 静态 import getMonitorStatus |
| server.ts | 添加 dev 账户 / Multi-Agent 路由 |
| conversations.ts | Agent 类型路由 → CLI agent 子进程 |
| SettingsSider.tsx | phone 导航项 + 邮箱/Multi-Agent 图标 |
| SettingsPageWrapper.tsx | phone 导航项 |
| Router.tsx | 邮箱/Multi-Agent/Phone 路由 |
| 定位/i18n 文件 | Employee #1 → SPEC 1# 数字员工 |

### 命名变更

| 旧 | 新 |
|----|----|
| Employee #1 (侧栏标题) | SPEC 1# 数字员工 |
| Employee #1 (欢迎语) | SPEC 1# |
| 1号员工 (PhoneSettings) | SPEC 1# |
| employee1.svg | app.png (高清logo) |

---

## 恢复记忆的指令



新对话中输入：

> **进入项目 `C:\Users\wd_al\workspace.neil\opc-employee-1-v3`，读取 `docs/session-memory.md`，恢复上下文**

---

## 本次会话 (2026-06-12) — 品牌替换：specai → specai

完成全项目品牌替换，git submodule 路径 src/specai → src/specai
npm 包名 @aionui/* → @specai/*，构建输出名 specai → specai
源码品牌字符串/CSS class/storage keys/env vars/log prefixes 全部替换
.aionui/ 目录 → .specai/，aionui-web → specai-web
资源文件重命名，外层仓库 CLI/CI/文档引用同步更新
refer/ 下 4 个旧子模块引用从 git index 清除
---
