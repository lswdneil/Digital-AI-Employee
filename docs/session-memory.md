# 1号员工 — Session Memory

**日期**: 2026-08-11（最后验证：无新开发，记忆保持最新）
**状态**: Phase 0-5 全部完成 ✅ | 已打包为 EXE 安装包 ✅  
**子模块**: 已内联到主仓库（不再依赖子模块）  
**GitHub**: https://github.com/lswdneil/Digital-AI-Employee  
**测试基线**: `npx vitest run` → 1154+ passed, 0 failed ✅  

---

## 本次会话 (2026-06-26 ~ 2026-07-01) — 生产就绪 + Bug 修复冲刺

### 里程碑

| 日期 | 事件 |
|------|------|
| 2026-06-26 | 初始项目记忆恢复 |
| 2026-06-27 | 完成全部基础错误修复（8 个 Bug） |
| 2026-06-30 | 首次打包为 EXE 并签名 |
| 2026-07-01 | 首次发布至 GitHub |
| 2026-07-01 | 新增 logo 的 extraResource 打包方式 |

### 关键修复清单

| # | Bug | 修复 |
|---|------|------|
| 1 | ProviderPool 把 ModelInfo 对象当 modelId 传 | `provider.models[0]` → `provider.models[0].id` |
| 2 | 缺少 Employee1AgentService import | conversations.ts 增加 import |
| 3 | wsBroadcast 订阅过滤阻止未订阅客户端接收 | 添加 `subscribedConversations.size > 0` 条件 |
| 4 | content 广播用 `content:` 而非 `data:` | `data: text` 匹配前端 transformMessage |
| 5 | 缺少 finish 事件广播 | 添加 finish 事件，让 frontend 重置 streamRunning |
| 6 | content/finish 广播缺 msg_id | 添加 `msg_id: ackMsgId` |
| 7 | 并发 prompt 无防护 | _activePrompts Set guard |
| 8 | error 广播格式错误 | 使用 `data:` 字段 |
| 9 | ProviderPool 初始化后永不刷新 | `reloadProviderPool()` 添加 `ProviderPool.reloadInstance()` |
| 10 | `reload()` 方法优先刷新旧模型而非新加载 provider | 交换优先级：先检查新加载的 provider |
| 11 | Pi SDK 首次对话无响应 | reloadProviderPool 修复 + initialize 路径修复 |
| 12 | 对话消息重复（发一句回两段） | 添加 broadcast dedup guard |
| 13 | 切换对话背景闪烁 | 移除 `key={conversation.id}`，html 加 bg-2，layout 改 bg-2 |
| 14 | 关于页面黑屏（renderer define 缺失） | 在 renderer define 块添加 `__BUILD_DATE__`/`__PI_SDK_VERSION__` 等 |
| 15 | 首次设置后模型列表为空 | handleSave 自动 discovery + fallback models |
| 16 | StepFun 模型列表为空 | 新增 9 个 fallback 模型 |
| 17 | 对话首次消息无响应（生产 EXE） | 300ms 延迟 + initialSentRef |
| 18 | 新会话跳转黑屏（缺少 useRef） | 添加 `useRef` 到 React import |
| 19 | Agent Logo 生产环境不显示 | 改为 extraResource 打包（resources/logos/）|
| 20 | 主窗口/任务栏图标不显示 | 重建 256x256 ICO，替换所有 icon 文件 |
| 21 | OfficeCLI 下载 URL 404 | 添加 npm 包 fallback + bun cache fallback |
| 22 | NSIS 编译慢（ASAR 过大） | 排除 .bun 缓存 |
| 23 | `pi-natives:command` 间歇性错误 | 重命名 bun shim `~/.local/bin/node`，使用 clean PATH |

### UI 修复（来自 Hermes Agent 审查）

| # | 修复 | 文件 |
|---|------|------|
| 24 | `--aou-6-brand` → `--aou-6` | sendbox.css, arco-override.css, MessageList.tsx, colors.ts |
| 25 | `--color-mask-bg` → `--color-bg-5` | BtwOverlay.module.css |
| 26 | `--color-white-to-black` → `--fill-white-to-black` | BtwOverlay.module.css, colors.ts |
| 27 | pi-teal.css 缺少 24 个语义变量 | pi-teal.css (light + dark) |
| 28 | layout.css 硬编码 266px 偏移 | 改为 `var(--sider-width, 260px)` |

### 已知问题

- **`pi-natives:command` 间歇性错误**：Bun 在 `~/.local/bin/` 安装损坏的 `node` shim 脚本，重命名后可恢复
- **签名证书**：当前使用自签名证书（CN=specai），生产需替换为商业代码签名证书
- **代码签名**：需要 Windows Authenticode + macOS Developer ID 证书

---

## 关键文档索引

| 文档 | 路径 |
|------|------|
| 项目上下文 | `CLAUDE.md` |
| 产品需求 | `PRD.md` |
| 首次运行向导 | `docs/first-run-setup-wizard.md` |
| 自动化测试方案 v2.0 | `hermes_test_solution/README.md` |
| ce-package-exe 技能 | `~/.claude/skills/ce-package-exe/SKILL.md` |
| GitHub | `https://github.com/lswdneil/Digital-AI-Employee` |

## 运行方式

```bash
cd C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\specai

# 开发模式
npx electron-vite dev --config packages/desktop/electron.vite.config.ts
# 或 npm run dev:reliable（自动重试 pi-natives 错误）

# 生产打包（需先移除 ~/.local/bin/node shim）
set PATH=C:\Program Files\nodejs;C:\Windows\System32;C:\Windows;%PATH%
node node_modules/electron-builder/cli.js --config packages/desktop/electron-builder.yml --win nsis --x64

# 测试
npx vitest run
```

## 恢复记忆的指令

新对话中输入：
> **进入项目 `C:\Users\wd_al\workspace.neil\opc-employee-1-v3`，读取 `docs/session-memory.md`，恢复上下文**
