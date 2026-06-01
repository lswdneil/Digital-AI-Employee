# 1号员工 — Session Memory

**日期**: 2026-06-01  
**项目路径**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3`  
**子模块路径**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi`  
**项目原名**: AionUi → **1号员工 / SPEC.AI**  

---

## 最后状态

- 子模块分支 `feat/v3-collaboration-tracing`，领先 origin 97 commits
- 父仓分支 `master`，领先 origin 10+ commits
- `npm run dev` 可正常启动
- Build 通过（`npm run package`）

---

## 本次 Session 完成内容 (2026-06-01)

### 基础架构更新

| 更新 | 说明 |
|------|------|
| Pi SDK v0.76.0 → v0.78.0 | 子模块 src/pi + npm 包同步更新 |
| **Phase 5: 动态模型供应商系统** | **见下方详细说明 👇** |

### Bugs 修复

| Bug | Commit | 根因 |
|-----|--------|------|
| 技能页面 "获取技能失败" (真正根因) | `15976ff` | `server.ts` 第1065行 `skillReadMatch` 跨块引用 `const` 变量 → ReferenceError → 500。**之前3次修复均只触及 stubs.ts 而非根因** |
| 扩展列表 GET 返回 null | `78fabc7` | catch-all 返回 `null` 而非 `[]`，前端遍历崩溃 |
| `/api/teams` 404 | `78fabc7` | 完全未处理，新增 `handleTeamsRoute` |
| 添加模型 "models undefined" | `1a72e22` + `5d5439f` + `2d23cb5` | 3 层防御：PUT handler normalize + GET normalize + renderer optional chaining |
| WS_CLOSE_AUTH_FAILED 未定义 | `d9071c7` | Round 7 审查 P0 — 常量被引用但未声明，认证失败时进程崩溃 |
| 关于页版本/链接/公司信息 | `81befdb` | v2.1.5→v3.1.0，禁用外部链接展示"开发中"，新增"联系我们"，企业信息 |
| 添加模型 DeepSeek "Cannot read 'models'" | `b81f540` | `POST /api/providers/fetch-models` 返回裸数组 `data: [...]` 而非 `data: { models: [...] }` → httpBridge unwraps 后前端收到数组，`res.models` 为 undefined |
| `models` 类型不匹配 | 多次提交 | 服务器 IProvider.models 可选但渲染器要求必填 |

### Round 7 代码审查跟进

| 发现 | 状态 |
|------|------|
| #5 默认模型不一致 | ✅ 已修（`gpt-4o` → `claude-sonnet-4-20250514`） |
| #10 魔法数字 | ⚠️ 部分修（`WS_CLOSE_AUTH_FAILED` 已补，`MESSAGE_COMPACT_THRESHOLD` 未配置化） |
| #3 Inline Import | ✅ 3处合理保留（Electron 平台依赖） |
| N1 WS_CLOSE_AUTH_FAILED | ✅ 已修（P0） |
| N2 models 多层防御 | ✅ 已修 |

### 新增功能

| 功能 | 说明 |
|------|------|
| HierarchicalStrategy | Manager→Workers 分解式任务编排 |
| DebateStrategy | 多 Agent 辩论 + Moderator 裁决 |
| Tracing/Guardrails/DevTools | Phase 4 v3.0 Agent Collaboration |

### Phase 5: 动态模型供应商系统 (v3.2)

**动机:** 之前模型列表硬编码在 `routes/providers.ts`，DeepSeek 因为 platform='custom' 永远返回 GPT-4o，用户看不到真实可用模型。

**核心改造:**

| 组件 | 文件 | 说明 |
|------|------|------|
| Provider 注册表 | `routes/provider-registry.ts` (新增) | 数据驱动的 provider 定义 + fallback 列表 |
| URL 检测 | `routes/detect-provider.ts` (新增) | 从 base_url 自动推断 provider（如 api.deepseek.com→deepseek） |
| 模型发现引擎 | `routes/model-discovery.ts` (新增) | `GET {baseUrl}/models` 动态获取真实模型列表 |
| 共享类型 | `routes/provider-types.ts` (新增) | DiscoveredModel 类型，含 provider 字段用于 logo 匹配 |

**关键特性:**
- 模型下拉菜单显示对应 provider 的 **logo** 🎨
- 输入 base_url 自动检测并切换平台
- 无 key provider 支持（Ollama/LM Studio）
- 动态发现失败时自动降级到 curated fallback 列表
- 5分钟内存缓存 |

---

## 当前代码库状态

### 子模块 (src/AionUi — feat/v3-collaboration-tracing)

```
07ae9cb feat: dynamic model provider system with logo support
b81f540 fix: add model 'Cannot read properties of undefined (reading 'models')'
15976ff fix: skills page '获取技能失败' — ReferenceError on out-of-scope variable
1ef03c0 fix: GET /api/skills 404 — missing trailing slash in path match
78fabc7 fix: extension stubs return null for GET, missing teams route
e9ae6cb fix: skills hub "获取技能失败" — return [] instead of null
81befdb fix(about): update version, company info, contact text, disabled links
d9071c7 fix: WS_CLOSE_AUTH_FAILED is not defined — P0 runtime crash
2d23cb5 fix: models crash defense (PUT handler + renderer optional chaining)
5d5439f fix: models type mismatch fix (3 layers of defense)
1a72e22 fix: models undefined crash when adding model
6a3bf80 feat: implement HierarchicalStrategy and DebateStrategy
```

### 父仓库 (master)

```
055f34b fix: update submodule — /api/skills 404 fix
e3a3dcd fix: update submodule — extension stubs null→[], add teams stub
d2c9d5f docs: add theme redesign requirements for designer handoff
a5b6e51 fix: update submodule — about page fixes
eba42b0 fix: update submodule — P0 WS_CLOSE_AUTH_FAILED
40b3e5b fix: update submodule — models crash defense
...
```

---

## 架构文件

| 文件 | 行数 | 说明 |
|------|------|------|
| `server.ts` | ~1230 | HTTP+WebSocket server |
| `agent-service.ts` | ~750 | Pi SDK 封装 + Handoff + Tracing + Guardrails |
| `provider-pool.ts` | ~235 | LLM 提供商池 |
| `routes/` (14 files) | ~1900 | 路由模块 |
| `orchestration/` (6 files) | ~1400 | 编排策略 + MessageBus + TaskSystem |
| `guardrails.ts` | ~190 | 输入/输出护栏 (NEW) |
| `tracing.ts` | ~240 | 调用链追踪 (NEW) |

---

## 测试状态

- 独立运行：**全通过** ✅
- 并行运行：部分失败（bun/vitest mock 隔离限制）
- 测试文件：11 个，~2,300 行

---

## 待办

### P2 — 后续迭代

| 问题 | 说明 | 工作量 |
|------|------|--------|
| Session 计数漂移 | `_savedSessionsCount` 不重扫磁盘 | 30min |
| WebSocket 广播优化 | 按 promptId 路由而非广播所有 | 1-2h |
| MESSAGE_COMPACT_THRESHOLD | 30 硬编码，可改为可配置 | 15min |
| Tracing UI Electron 面板 | `devtools.html` 已有，集成到 Electron 窗口 | 2h |
| 主题封面图验证 | 设计师已交付 9 个新图，验证替换正确 | 30min |

### P3 — 低优先级

- aioncore 残留注释清理（common/adapter, renderer/api 等注释中的引用）
- Pi SDK v0.76.0 上游 9 个 P0/P1 bug（src/pi/），等 v0.77.0+

---

## 关键文档

| 文档 | 说明 |
|------|------|
| `PRD.md` | v3.1.0 |
| `docs/session-memory.md` | 本文档 |
| `docs/handoff-2026-06-01.md` | 对话交接文档 |
| `docs/theme-redesign-requirements.md` | 主题重设计需求 |
| `HANDOFF.md` | 历史交接 |
| `CLAUDE.md` | 项目上下文 |
| `bug/Hermes_agent_improve/review-round7-codegraph-20260531.md` | Round 7 审查 |
