# Digital AI Employee 1# (SPEC 1# 数字员工) — Project Context

## 概述

**1号员工** 是一个自包含的 AI 编码助手桌面应用，基于 Electron + React + Pi SDK 构建。
已完全脱离 AionUi/specai，是独立项目。

## 仓库结构

```
C:\Users\wd_al\workspace.neil\opc-employee-1-v3\
├── src/
│   ├── specai/              ← Electron 桌面应用 (核心代码)
│   │   ├── packages/desktop/src/
│   │   │   ├── renderer/    ← React 前端 (UnoCSS + Arco Design)
│   │   │   ├── process/     ← Electron 主进程
│   │   │   │   ├── services/employee1/ = Employee1 后端
│   │   │   │   └── ...
│   │   │   ├── common/      ← 前后端共享代码
│   │   │   └── index.ts     ← 入口
│   │   └── packages/pi-multi-agent/ ← Multi-Agent 适配层
│   └── pi/                  ← Pi SDK 源码 (内联)
├── docs/                    ← 架构/技术文档
├── PRD.md                   ← 产品需求文档 v3.5.0
├── HANDOFF.md               ← 交接文档
└── CLAUDE.md                ← 本文件
```

## 技术栈

| 层 | 技术 |
|-------|-------|
| 桌面 FRAMEWORK | Electron 37+ |
| UI | React 18 + UnoCSS + Arco Design |
| 构建工具 | electron-vite + bun |
| Agent SDK | @earendil-works/pi-coding-agent (v0.78.0, 内联) |
| LLM Provider | Pi AI (13 providers + 动态发现) |
| 数据库 | SQLite (better-sqlite3) + JSONL |
| Office 引擎 | OfficeCLI (.NET binary, bundled) |
| 打包 | electron-builder + NSIS |

## 构建与运行

```bash
cd src/specai

# 开发模式
npx electron-vite dev --config packages/desktop/electron.vite.config.ts

# 生产打包 (需清理 bun shim)
export PATH="/c/Program Files/nodejs:/c/Windows/System32:/c/Windows:$PATH"
"C:\Program Files\nodejs\node.exe" node_modules/electron-builder/cli.js --config packages/desktop/electron-builder.yml --win nsis --x64

# 测试
npx vitest run  # 1154+ tests passed
```

## 关于 `pi-natives:command` 错误

Bun 在 `~/.local/bin/node` 安装了一个损坏的 bash 脚本作为 Node.js shim。当任何命令解析到该脚本时，报 `pi-natives:command: unterminated double quote`。解决：

```bash
mv ~/.local/bin/node ~/.local/bin/node.bak
export PATH="/c/Program Files/nodejs:/c/Windows/System32:/c/Windows:$PATH"
```

## 打包注意

- 使用 `C:\Program Files\nodejs\node.exe` 裸 Node.js (不要用 PATH 中的 `node`)
- electron-builder 使用自身缓存的 NSIS，不需要系统安装 `makensis`
- Logo 通过 `extraResources` 打包到 `resources/logos/`
- 自签名证书在 `resources/specai-dev-cert.pfx` (密码: specai-dev-2026)

## 文档

- `docs/session-memory.md` — 完整 session 记忆
- `PRD.md` — 产品需求
- `~/.claude/skills/ce-package-exe/SKILL.md` — 打包技能
