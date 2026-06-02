# 1号员工 — Session Memory

**日期**: 2026-06-02  
**项目路径**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3`  
**子模块路径**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi`  
**子模块分支**: `feat/v3-collaboration-tracing`，领先 origin 135 commits  

---

## 最后状态

- 所有 E2E 测试通过（51/51）
- 对话可正常收发（DeepSeek API，真实回复）
- 21 个助手已精简为 7 个
- 记忆方案已改造（移除 .meta.json，仅用 JSONL）

---

## 已修复 Bug 总览（21 个 RC）

| RC | 问题 | 修复 |
|----|------|------|
| 1 | POST /messages 不调 LLM | 调 prompt() |
| 2 | ModelInfo.provider 用 UUID | 用平台名 |
| 3 | WS 初始化两次 ProviderPool | 直接传 model |
| 4 | safeGetModel 不认识自定义 provider | 动态创建 model |
| 5 | PROVIDER_ENV_MAP 缺国产 | 补全映射 |
| 8 | wsBroadcast 用 sessionId | 用 HTTP convId |
| 9 | prompt 失败静默吞错误 | 发 error 事件 |
| 10 | ProcessConfig 空数组跳过 JSON | 加 length>0 |
| 11 | platform='custom' | 自动检测 provider |
| 12 | 对话存内存 | 持久化到 JSON |
| 13 | ChatConversation 不渲染 employee1 | 加类型分支 |
| 14 | sendMessage 缺 msg_id | 返回 msg_id |
| 15 | Pi SDK 事件类型不匹配 | 翻译事件类型 |
| 16 | bridge.emit 在非 Electron 环境抛异常 | 加 try-catch |
| 17 | JSON 响应缺 Content-Type | 全部加 header |
| 18 | AionrsSendBox 模型选择阻塞 | 移除 guard |
| 19 | conversation.extra 未保存 → 白屏 | 保存 extra 字段 |
| 20 | extra.workspace 无可选链 | 加 ?. 和 ?? '' |
| 21 | 输入框 disabled 无法输入 | 改为 disabled={false} |

---

## 助手精简

```
21 → 7 个

保留：
  cowork              — 全能 Office（docx+pptx+xlsx+dashboard+pdf+mermaid）
  pitch-deck-creator  — 融资路演 PPT
  morph-ppt           — PPT 动效
  morph-ppt-3d        — 3D 动效
  academic-paper      — 学术论文
  financial-model     — 财务建模
  word-form           — 可填表单

删除：word-creator, ppt-creator, excel-creator, dashboard-creator,
      star-office-helper, openclaw-setup, game-3d, ui-ux-pro-max,
      planning-with-files, human-3-coach, social-job-publisher,
      moltbook, beautiful-mermaid, story-roleplay
```

---

## 记忆方案改造（Session Memory v2）

已实施 S1-S6：

| 步骤 | 内容 | 状态 |
|------|------|------|
| S1 | 删 `.meta.json`，用 SessionManager | ✅ |
| S2 | 启动时 `SessionManager.listAll()` → 内存缓存 | ✅ |
| S3 | `GET /api/sessions` 列表 API | ✅ |
| S4 | `GET /api/sessions/:id` 单条查询 | ✅ |
| S5 | `DELETE /api/sessions/:id` 删文件 | ✅ |
| S6 | `PUT /api/sessions/:id/name` 重命名 | ✅ |

---

## 能力扩展页面重构

三个标签页：
- **Skills** — 技能管理（卡片 UI 统一）
- **Built-in Tools** — Pi SDK 内建工具（read/write/bash/edit/grep/find）
- **MCP Configuration** — MCP 服务器管理 + 自动扫描

---

## 代码审查发现

见 `docs/code-review-2026-06-02.md`

| 风险 | 问题 | 状态 |
|------|------|------|
| P0 | 29 处 Content-Type 缺失 | ✅ 已修复 |
| P0 | server.ts 遗留 subscribe 死代码 | ⚠️ 待清理 |
| P1 | reset/cancel/mode/model 存根 | ⚠️ 待实现 |
| P1 | 端口 13400 回退 | ⚠️ 待改进 |
| P2 | fromApiPaginatedConversations 不兼容 | 已知 |
| P2 | 会话恢复未实现 | ⏳ 待做 |

---

## 待办

| 优先级 | 事项 | 参考 |
|--------|------|------|
| P0 | 清理 server.ts 遗留 subscribe（line 376） | `docs/code-review-2026-06-02.md` |
| P1 | 实现 reset/cancel/mode/model 端点 | 同上 |
| P1 | 统一端口检测机制（消除 13400 回退） | 同上 |
| P2 | 会话恢复 UI（列表 → 选择 → 恢复） | `docs/plans/2026-06-02-001-hybrid-memory-strategy-v2.md` |
| — | DeepSeek logo 颜色 `#3A82F7` | 已修复 |

---

## 关键文档索引

| 文档 | 路径 |
|------|------|
| 本次 Session 记忆 | `docs/session-memory.md` |
| 项目交接 | `docs/handoff-2026-06-02.md` |
| 代码审查报告 | `docs/code-review-2026-06-02.md` |
| Bug 分析报告 | `docs/bug-analysis-conversation-no-response-2026-06-01.md` |
| 记忆方案 v2 | `docs/plans/2026-06-02-001-hybrid-memory-strategy-v2.md` |
| 调试方法论 | `docs/debug-methodology.md` |
| 项目上下文 | `CLAUDE.md` |
| 产品需求 | `PRD.md` |
