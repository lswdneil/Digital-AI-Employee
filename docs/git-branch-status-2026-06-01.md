# Employee #1 会话 Bug 修复 — Git 分支与提交概况

**日期**: 2026-06-01
**最后更新**: 23:59

---

## 1. Git 分支结构

```
父仓库 (master)
  │  commit: abd2260 (docs: add bug analysis report...)
  │
  ├── src/specai (feat/v3-collaboration-tracing)
  │     │  commit: 45d13d2 (fix: translate Pi SDK events...)
  │     │  领先 origin 106 commits
  │     │
  │     └── tests/unit/employee1/  (12 test files, ~170 tests)
  │
  └── src/pi (v0.0.2-4109-g0897f175)
        Pi SDK 源码子模块 @ v0.78.0（只读，未修改）
```

### 分支详情

| 仓库 | 路径 | 分支 | 当前 HEAD | 领先 origin |
|------|------|------|-----------|-------------|
| 父仓库 | `.` | `master` | `abd2260` | — |
| 子模块 | `src/specai` | `feat/v3-collaboration-tracing` | `45d13d2` | 106 commits |

---

## 2. 子模块提交链（按时间倒序）

共计 **10 个 commit**，全部在 `feat/v3-collaboration-tracing` 分支：

| 序号 | commit | 类型 | 说明 |
|------|--------|------|------|
| 1 | `45d13d2` | fix | Pi SDK 事件翻译为前端兼容类型 + 固定 msg_id |
| 2 | `e5e7768` | fix | sendMessage 响应加 msg_id 字段 |
| 3 | `4a9aaeb` | fix | 透传 Pi SDK 原始事件类型 + convId/msgId |
| 4 | `d982b09` | fix | 翻译 Pi SDK 事件类型到前端格式 |
| 5 | `14fcdb8` | fix | ChatConversation 渲染 employee1 类型对话 |
| 6 | `087ab1d` | fix | 会话不存在时静默重定向 |
| 7 | `cbb06c4` | fix | 对话持久化到磁盘（防热重载丢失） |
| 8 | `9df98dd` | fix | platform='custom' 时自动检测 provider |
| 9 | `690b560` | fix | ProviderPool 跳过空 ProcessConfig |
| 10 | `c91a058` | fix | prompt() 失败时发 wsBroadcast error 事件 |

之前的 3 个 fix（`f91a797`, `c73710a`, 等）也在同一分支上。

---

## 3. 父仓库提交链

| commit | 说明 |
|--------|------|
| `abd2260` | docs: 添加 bug 分析报告和 Session 改造方案 |
| `7b1628a` | chore: 更新子模块 — Pi SDK 事件翻译 + msg_id |
| `75717ff` | chore: 更新子模块 — 事件翻译 + ChatConversation |
| `05c6c8b` | chore: 更新子模块 — 静默重定向 |
| `e37b408` | chore: 更新子模块 — 对话持久化 + RC#11 |
| `e9158fa` | chore: 更新子模块 — 完整管道修复 |

---

## 4. 已修复 Bug 清单（14 个）

| Bug | 根因 | 状态 |
|-----|------|------|
| POST /messages 不调 LLM | RC#1 | ✅ 已修 |
| ModelInfo.provider 用 UUID | RC#2 | ✅ 已修 |
| WS 初始化两次 ProviderPool | RC#3 | ✅ 已修 |
| safeGetModel 不认识自定义 provider | RC#4 | ✅ 已修 |
| PROVIDER_ENV_MAP 缺国产 provider | RC#5 | ✅ 已修 |
| wsBroadcast 用 sessionId 而非 convId | RC#8 | ✅ 已修 |
| prompt() 失败静默吞错误 | RC#9 | ✅ 已修 |
| ProcessConfig 空数组跳过 JSON 文件 | RC#10 | ✅ 已修 |
| platform='custom' 没自动检测 | RC#11 | ✅ 已修 |
| 对话存内存，热重载丢失 | RC#12 | ✅ 已修 |
| ChatConversation 不渲染 employee1 类型 | RC#13 | ✅ 已修 |
| sendMessage 响应缺 msg_id | RC#14 | ✅ 已修 |
| Pi SDK 事件类型前端不认识 | RC#15 | ✅ 已修 |
| text chunk 的 msg_id 不固定 | RC#16 | ✅ 已修 |

---

## 5. 测试现状

| 测试 | 文件数 | 用例数 | 状态 |
|------|--------|--------|------|
| 单元测试（employee1） | 12 | ~170 ✅ | 160 pass, 2 pre-existing mock failures, 5 skipped |
| deepseek-diagnostic L4（直接调用 Pi SDK + 真实 DeepSeek） | 1 | 1 ✅ | **1.0s，8 个 wsBroadcast 事件** |
| deepseek-diagnostic L5（HTTP → WebSocket 全链路） | 1 | 1 ❌ | **45 秒超时，0 个 WebSocket 消息** |
| Playwright 烟雾测试 | 1 | 24 ✅ | 全部通过（聊天测试 4.1 显示"无回复"但无报错） |

---

## 6. 仍未解决的问题

**核心问题**：真实对话中输入"你好"后无 AI 回复。

**关键线索**：
- 直接调 Pi SDK（L4）— ✅ 通，1 秒 8 事件
- 通过 HTTP POST /messages（L5）— ❌ 不通，45 秒超时，0 WebSocket 消息
- 两路径的唯一差异是 `agentService` 实例的来源和初始化路径

**最可能的根因（需验证）**：
1. `Employee1AgentService` 单例通过 HTTP auto-init 时状态污染
2. Pi SDK 的 `SessionManager` storage 初始化在 HTTP 路径中卡住
3. `server.ts` 第 376 行的 `agentService.subscribe()` 对后续 `setupEventForwarding()` 有副作用

---

## 7. 文档索引

| 文档 | 路径 |
|------|------|
| Bug 分析报告（本文） | `docs/bug-analysis-conversation-no-response-2026-06-01.md` |
| Session 记忆改造方案 | `docs/plans/2026-06-01-001-refactor-session-memory-plan.md` |
| 根因分析（原始） | `bug/dialog-llm-root-cause-analysis.md` |
| 项目上下文 | `CLAUDE.md` |
| 产品需求 | `PRD.md` |
| Session 记忆 | `docs/session-memory.md` |
:    |
