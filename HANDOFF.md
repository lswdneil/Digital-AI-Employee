# 1号员工 (Employee #1) — Handoff Document

**Generated**: 2026-06-10 (final)  
**Status**: Phase 0-5 全部完成 ✅, 全量测试 1154 passed / 0 failed ✅  
**子模块**: `src/AionUi` → `fix/employee1-wechat-bridge`, 领先 `fix/employee1-team-bugs` 1 commit (含其他 agent 10 bug 修复 + 4 功能补齐)

---

## 关键文档索引

| 文档 | 路径 |
|------|------|
| Session 记忆（恢复上下文） | `docs/session-memory.md` |
| Handoff（本文） | `HANDOFF.md` |
| 项目上下文 | `CLAUDE.md` |
| 产品需求 | `PRD.md` |
| 微信接入深度分析 | `docs/omp-wechat-access/README.md` |
| 自动测试方案 v2.0 | `hermes_test_solution/README.md` |
| LeAgent 参考 TODO | `docs/todo/leagent-reference-todo.md` |

---

## 当前状态

- **微信 Bridge 完整复刻 DeepSeek-GUI** — QR 登录 + 后台消息长轮询 + AI 回复 + 账号持久化
- **通讯功能重构** — 侧边栏"通讯"入口，QR 码登录界面，连接后显示聊天界面
- **5 个关键 Bug 已修复** — mock echo、disconnect 阻塞、monitor 重启等
- **飞书/Lark QR 码登录** — Feishu OAuth Device Code 流程
- **覆盖率门禁已启用** (14/11/12/15) ✅

---

## 微信 Bridge 架构

```
┌─ Renderer (React) ────────────────────────┐
│  channels/index.tsx                        │
│  QR code → Connected → Chat UI            │
│  loadMessages() every 3s                  │
└──────────┬── IPC (channel.*) ─────────────┘
           │
┌─ Electron Main Process ───────────────────┐
│  Employee1 HTTP Server (port XXXX)        │
│  ├─ /api/channel/qr/start/poll            │
│  ├─ /api/channel/messages/weixin          │
│  ├─ /api/channel/weixin/stop              │
│  └─ calls weixin-bridge internally        │
│                                           │
│  WeChat Bridge (port 18790)               │
│  ├─ web.login.start / wait — QR login     │
│  ├─ channels.start / stop — monitor mgmt  │
│  └─ monitorAccount — 后台持续长轮询       │
│       ├─ notifyStart → while(!aborted)    │
│       ├─ getUpdates (35s long-poll)       │
│       ├─ appendChannelMessage → 存储      │
│       ├─ setWeChatMessageHandler → AI     │
│       └─ sendWeixinMessage → 回复微信     │
└──────────┬── HTTPS ───────────────────────┘
           │
      WeChat API (ilinkai.weixin.qq.com)
```

---

## 关键代码位置

| 功能 | 文件 |
|------|------|
| 微信 Bridge 完整实现 | `channels/weixin-bridge.ts` (509 行) |
| 通道 API 路由 | `routes/channels.ts` |
| 通讯页面 (QR + 聊天) | `renderer/pages/channels/index.tsx` |
| 侧边栏"通讯"入口 | `Sider/ChannelSiderSection.tsx` |
| IPC 桥接定义 | `common/adapter/ipcBridge.ts` |
| Bridge 启动入口 | `server.ts` (ensureWeixinBridge) |
| 飞书/Lark 插件 | `channels/lark.ts` |
| 企业微信插件 | `channels/wecom.ts` |
| 1号员工服务端 | `server.ts` (startEmployee1Server) |

---

## 微信 Bridge 差异对照 (vs DeepSeek-GUI)

✅ 全部 14 项差异已修复：

| # | 功能 | 状态 |
|---|------|------|
| 1 | 消息转发到 AI | ✅ `setWeChatMessageHandler` |
| 2 | 回复微信 | ✅ `sendWeixinMessage` |
| 3 | Context Token | ✅ 持久化 + 恢复 |
| 4 | `binded_redirect` | ✅ |
| 5 | `scaned_but_redirect` | ✅ |
| 6 | `need_verifycode` | ✅ |
| 7 | `verify_code_blocked` | ✅ |
| 8 | `userId` 保存 | ✅ |
| 9 | 端口扫描 18790-18809 | ✅ `isPortAvailable` |
| 10 | 启动前健康检查 | ✅ `checkBridgeHealth` |
| 11 | `local_token_list` | ✅ |
| 12 | `accounts.list` RPC | ✅ |
| 13 | AI 回复存储 | ✅ |
| 14 | `prepareBridgeState` | ✅ |

---

## 运行方式

```bash
cd C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\AionUi

# 桌面应用
npm run rebuild:electron   # 编译 native addon 为 Electron
npm run dev                # 启动

# WebUI 浏览器模式
npm run employee1-webui
```

---

## 恢复记忆

新对话中输入：**`读取 docs/session-memory.md 和 HANDOFF.md，恢复项目上下文`**
