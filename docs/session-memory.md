# 1号员工 — Session Memory

**日期**: 2026-06-03  
**项目路径**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3`  
**子模块路径**: `src/AionUi` (分支 `feat/v3-collaboration-tracing`, 领先 origin 200+ commits)  

---

## 最后状态

- **Phase 0-5 全部完成** ✅
- **30 项代码审查缺陷已全部修复**（P0:2, P1:13, P2:11, P3:3）
- **Provider 系统完全动态化** — 后端 35 个供应商，前端 0 硬编码
- **多 Agent 编排系统已建成** — ClarifyStrategy → Orchestrator → Git Worktree → ACP Dispatch → QualityGuardian → Commit/Merge
- **ClarifyStrategy** 「慢即是快」— 需求未澄清前不执行任何动作
- **Git Worktree 隔离** — 每个 agent 独立目录 + 独立分支，互不干扰
- **QualityGuardian** — AI 代码审查，评分 + issues + feedback
- **首页问候语已更新** — SPEC.ai 品牌化，8 种语言

---

## 已修复 Bug 总览（21 个 RC）

| RC | 问题 | 修复位置 |
|----|------|---------|
| 1 | POST /messages 不调 LLM | `routes/conversations.ts` |
| 2 | ModelInfo.provider 用 UUID | `provider-pool.ts` |
| 3 | WS 初始化两次 ProviderPool | `server.ts` |
| 4 | safeGetModel 不认识自定义 provider | `provider-pool.ts` |
| 5 | PROVIDER_ENV_MAP 缺国产 | `routes/services.ts` |
| 8 | wsBroadcast 用 sessionId | `agent-service.ts` |
| 9 | prompt 失败静默吞错误 | `agent-service.ts` |
| 10 | ProcessConfig 空数组跳过 JSON | `provider-pool.ts` |
| 11 | platform='custom' 不检测 | `provider-pool.ts` |
| 12 | 对话存内存不持久 | `server.ts` |
| 13 | ChatConversation 不渲染 employee1 | `ChatConversation.tsx` |
| 14 | sendMessage 缺 msg_id | `routes/conversations.ts` |
| 15 | Pi SDK 事件类型不匹配 | `agent-service.ts` |
| 16 | bridge.emit 抛异常 | `agent-service.ts` |
| 17 | JSON 响应缺 Content-Type | **全部 route 文件** |
| 18 | AionrsSendBox 模型选择阻塞 | `AionrsSendBox.tsx` |
| 19 | conversation.extra 未保存 | `routes/conversations.ts` |
| 20 | extra.workspace 无可选链 | `ChatConversation.tsx` |
| 21 | 输入框 disabled | `AionrsSendBox.tsx` |
| — | GET /api/conversations 返回格式不兼容 | `routes/conversations.ts` — **最后修复** |
| — | DELETE 返回 data:null 前端认不了 | `routes/conversations.ts` — **最后修复** |
| — | ChatHistory 用 addEventListener 而非 emitter.on | `ChatHistory.tsx` — **最后修复** |

---

## 最后一次修复（对话历史 + 删除对话）

| 问题 | 根因 | 修复 |
|------|------|------|
| 对话列表为空 | API 返回 `{success, data:[...]}` 但 `fromApiPaginatedConversations` 期望 `{items,total,has_more}` | 返回分页格式 |
| 对话列表为空 | `has_more: (start + limit)` 中 `start` 未定义 → 500 崩溃 | 修复为 `data.length < sorted.length` |
| 删除失败 | DELETE 返回 `data:null` → `httpRequest` 解包后返回 `null` → 前端 `if(success)` 为 false | 返回 `data:true` |
| 删除失败 | ChatHistory 用 `window.__backendPort \|\| 13400` → 端口 0 时打到 aioncore | 改用 `ipcBridge.conversation.remove` |

---

## Phase 5 — Dynamic Model Provider (v3.3 ✅)

| 组件 | 状态 | 文件 |
|------|------|------|
| Provider Registry | ✅ | `routes/provider-registry.ts` — 15+ 供应商定义、Base URL、no-key 标记 |
| Model Discovery | ✅ | `routes/model-discovery.ts` — `/v1/models` 端点调用 + 5min 缓存 |
| Auto-detect Provider | ✅ | `routes/detect-provider.ts` — URL 模式匹配 + 端口检测（11434=Ollama, 1234=LM Studio） |
| No-key Provider | ✅ | `PROVIDERS_WITHOUT_API_KEYS` → 前端 Ollama/LM Studio 隐藏 API Key 输入 |
| Fallback 模型列表 | ✅ | `routes/default-models.ts` — 60+ 模型覆盖 15 个供应商 + 本地模型 |
| 前端输入框适配 | ✅ | `AddPlatformModal.tsx` — 动态拉取列表、URL 自动检测、no-key 标签 |
| 前端模型发现 | ✅ | `useModeModeList.ts` — 支持 fallback 模型、无 key 发现 |

## 多 Agent 编排系统 — 后端 API 清单

| 端点 | 功能 |
|------|------|
| `POST /api/employee1/clarify` | 反问澄清 — 需求不明确时提问，直到 CLARITY_ACHIEVED |
| `POST /api/employee1/orchestrate` | 编排 — 创建 ACP conv + git worktree + auto-dispatch |
| `POST /api/employee1/orchestrate/commit` | 提交 worktree 改动 |
| `POST /api/employee1/orchestrate/merge` | 合并 worktree 分支回 main |
| `POST /api/employee1/quality-check` | 质量审核 — 1号员工审查 agent 输出 |
| `POST /api/employee1/team/execute` | 团队任务执行（旧版） |

## 关键文件索引

| 文件 | 说明 |
|------|------|
| `server.ts` | HTTP+WS 服务，含编排/澄清/质量审核端点 |
| `routes/git-worktree.ts` | Git Worktree 生命周期管理 |
| `routes/provider-registry.ts` | Provider 注册表（35 供应商） |
| `routes/model-discovery.ts` | 动态模型发现 /v1/models |
| `routes/detect-provider.ts` | URL 自动检测 provider |
| `routes/default-models.ts` | Fallback 60+ 模型 |
| `routes/sessions.ts` | Session 管理 + resume |
| `components/MultiAgentOrchestrator.tsx` | 编排面板 |
| `components/SessionsManager.tsx` | 会话管理 UI |
| `components/LocalProviderBanner.tsx` | 本地 Ollama 检测 |
| `e2e/specs/acp-verification.e2e.ts` | ACP 通信 E2E 测试 |

## 待办

（全部 P0-P3 已完成 🎉）

---

## 恢复记忆的指令

新对话中输入：

> **读取 `docs/session-memory.md` 和 `HANDOFF.md`，恢复项目上下文**

或：

> **恢复上下文**
