# 1号员工 (Employee #1) — Handoff Document

**Generated**: 2026-06-09  
**Status**: Phase 0-5 全部完成 ✅, 全量测试 1154 passed / 0 failed ✅  
**子模块**: `src/AionUi` → `fix/employee1-team-bugs`, 领先 `feat/v3-collaboration-tracing` 16 commits

---

## 关键文档索引

| 文档 | 路径 |
|------|------|
| Session 记忆（恢复上下文） | `docs/session-memory.md` |
| Handoff（本文） | `HANDOFF.md` |
| 项目上下文 | `CLAUDE.md` |
| 产品需求 | `PRD.md` |
| 自动测试方案 v2.0 | `hermes_test_solution/README.md` |
| LeAgent 参考 TODO | `docs/todo/leagent-reference-todo.md` |

---

## 当前状态

- **多 Agent 编排系统** — ClarifyStrategy → Orchestrator → Git Worktree → ACP Dispatch → QualityGuardian → Commit/Merge ✅
- **团队 CRUD API** — 12 端点 JSON 持久化 ✅
- **8 个预存测试失败已全部修复** — 全量 1154/0/0 ✅
- **自动化测试方案 v2.0** — 5 层测试体系 + Mock LLM 标准化 + Eval 层 + Auto-Fix 循环 ✅
- **覆盖率门禁已启用** (14/11/12/15) ✅
- **Husky pre-commit 已配置** (`vitest run --changed` + oxlint) ✅
- **Eval 测试层** — 10 个核心场景 + 自动评分模型 ✅
- **Pi SDK v0.78.0** — origin/main 在前 46 commits（含 NVIDIA NIM 等新 Provider）

---

## 关键代码位置

| 功能 | 文件 |
|------|------|
| Pi SDK 集成 + 事件翻译 | `packages/desktop/src/process/services/employee1/agent-service.ts` |
| 团队 CRUD | `packages/desktop/src/process/services/employee1/routes/teams.ts` |
| 多 Agent 编排端点 | `packages/desktop/src/process/services/employee1/server.ts` |
| Provider 管理 | `packages/desktop/src/process/services/employee1/routes/providers.ts`、`provider-pool.ts` |
| Session 管理 | `packages/desktop/src/process/services/employee1/routes/sessions.ts` |
| 编排面板 | `packages/desktop/src/renderer/pages/conversation/MultiAgentOrchestrator.tsx` |
| Eval 测试 | `packages/desktop/src/AionUi/tests/eval/` |
| Test Harness | `packages/desktop/src/test-util/create-employee1-harness.ts` |

---

## 已知问题

| 优先级 | 问题 | 位置 |
|--------|------|------|
| P2 | Session 计数漂移 `_savedSessionsCount` | `agent-service.ts` |
| P2 | WebSocket 广播按 promptId 路由异常 | `server.ts` WS handler |
| P2 | Tracing UI DevTools Electron panel | `renderer/assets/devtools.html` |
| P2 | Pi SDK 落后 origin/main 46 commits | `src/pi` 子模块 |

### ✅ 已修复 (2026-06-09)
- `ERR_PACKAGE_PATH_NOT_EXPORTED` (tsx) — 给 128 个 npm 包 exports 添加 `default` 条件
- `better-sqlite3` NODE_MODULE_VERSION 不匹配 — `npm rebuild better-sqlite3` 重新编译
- 8 个测试失败 — vi.hoisted 迁移 + stale assertion 修复

---

## 恢复记忆

新对话中输入：**`读取 docs/session-memory.md 和 HANDOFF.md，恢复项目上下文`**
