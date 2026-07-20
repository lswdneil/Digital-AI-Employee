# Digital AI Employee 1# (SPEC 1# 数字员工) — Handoff Document

**Generated**: 2026-07-01  
**Status**: 生产就绪 ✅ | GitHub 已发布  
**版本**: v1.1.3  
**GitHub**: https://github.com/lswdneil/Digital-AI-Employee  

---

## 关键文档索引

| 文档 | 路径 |
|------|------|
| Session 记忆（恢复上下文） | `docs/session-memory.md` |
| Handoff（本文） | `HANDOFF.md` |
| 项目上下文 | `CLAUDE.md` |
| 产品需求 | `PRD.md` |
| 打包技能 | `~/.claude/skills/ce-package-exe/SKILL.md` |

---

## 当前状态

- **所有 Phase 0-5 全部完成** ✅
- **EXE 安装包可正常生成并签名**（`npm run dist:win:reliable`）
- **Pi SDK 对话功能已修复**（ProviderPool reload + 初始消息时序）
- **24 个 Bug 已修复**（见 session-memory.md）
- **Agent Logo 通过 extraResource 打包**（`resources/logos/`）

---

## 运行方式

```bash
cd src/specai

# 开发
npx electron-vite dev --config packages/desktop/electron.vite.config.ts

# 生产打包
# 先清理 bun shim: rm ~/.local/bin/node
node node_modules/electron-builder/cli.js --config packages/desktop/electron-builder.yml --win nsis --x64

# 测试
npx vitest run
```

---

## 关键架构

```
Renderer (React+UnoCSS) ← IPC Bridge → Electron Main Process
                                            |
                                     Employee1AgentService
                                            |
                                     Pi SDK (in-process)
                                            |
                                     LLM Providers (13+)
```

### 子系统

| 子系统 | 说明 |
|--------|------|
| ProviderPool | LLM Provider 管理，支持动态发现 + 模型列表 fallback |
| Conversation | 对话 CRUD + Pi SDK prompt + WebSocket 广播 |
| Logo Server | `POST /api/assets/logos/*` → 从 `resources/logos/` 或 CDN 返回 |
| Auth | JWT 认证 + SQLite 用户存储 |
| OfficeCLI | 11 个 Office 文档生成技能（Word/PPT/Excel） |

---

## 已知问题

| 问题 | 状态 |
|------|------|
| `pi-natives:command` 间歇性错误（Bun shim） | 重命名 `~/.local/bin/node` 即可恢复 |
| 生产代码签名证书 | 需要配置 DigiCert / Azure Code Signing |
| Agent Logo CDN fallback 依赖 simpleicons.org | 网络不通时会失败（很少发生） |

## 恢复记忆

新对话中输入：**`进入项目，读取 docs/session-memory.md，恢复上下文`**
