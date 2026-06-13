# 1号员工 微信功能审计报告

> **审计目标**: `C:\Users\wd_al\workspace.neil\opc-employee-1-v3\src\specai\packages\desktop\src\process\services\employee1`
> **审计范围**: `channels/weixin-bridge.ts`, `routes/channels.ts` (微信相关部分), `server.ts` (初始化和 handler 部分)
> **参考实现**: `C:\Users\wd_al\work\github.important.download\DeepSeek-GUI\src\main\weixin-bridge-runtime.ts`
> **审计日期**: 2026-06-09
> **审计类型**: 功能完整性 + Bug 排查（UI 相关已排除）

---

## 目录

1. [实现概述](#1-实现概述)
2. [文件结构对比](#2-文件结构对比)
3. [已发现 Bug 清单](#3-已发现-bug-清单)
4. [缺失功能清单](#4-缺失功能清单)
5. [严重性汇总](#5-严重性汇总)
6. [根因分析](#6-根因分析)
7. [修复建议](#7-修复建议)

---

## 1. 实现概述

1号员工 的微信接入功能是对 DeepSeek-GUI `weixin-bridge-runtime.ts` (1129 行) 的移植实现。它使用腾讯微信开放平台的 iLink Bot API，通过 JSON-RPC 2.0 协议进行扫码登录和消息收发。

**相关文件：**

| 文件 | 行数 | 角色 |
|------|------|------|
| `channels/weixin-bridge.ts` | 524 | 微信 Bridge 核心引擎：HTTP 服务器、JSON-RPC 分发、账号管理、消息长轮询 |
| `routes/channels.ts` | 772 | HTTP API 路由：二维码生成、扫码轮询、消息读写 |
| `server.ts` | 1658 | 服务入口：启动 bridge、注册消息 handler |

**整体架构：**

```
Electron Main Process
  │
  server.ts
  ├─ ensureWeixinBridge()   → 启动内置 HTTP Bridge 服务器 (127.0.0.1:18790)
  ├─ setWeChatMessageHandler() → 注册 AI 回复回调
  │
  routes/channels.ts
  ├─ POST /api/channel/qr/login     → 生成微信登录二维码
  ├─ POST /api/channel/qr/poll      → 轮询扫码状态
  ├─ POST /api/channel/weixin/stop  → 停止微信消息监听
  └─ GET  /api/channel/messages/weixin → 读取微信消息
                                        ↓
  weixin-bridge.ts
  ├─ handleLoginStart()   → HTTP POST → 微信 API get_bot_qrcode
  ├─ handleLoginWait()    → 长轮询 get_qrcode_status
  ├─ monitorAccount()     → 持续长轮询 getupdates + 转发回复 sendmessage
  └─ sendWeixinMessage()  → HTTP POST → 微信 API sendmessage
                                        ↓
                        腾讯微信开放平台 (ilinkai.weixin.qq.com)
```

---

## 2. 文件结构对比

| 维度 | DeepSeek-GUI (参考) | 1号员工 (审计目标) | 差异 |
|------|--------------------|--------------------|------|
| 总代码量 | `weixin-bridge-runtime.ts` — 1129 行 | `weixin-bridge.ts` — 524 行 | 约为参考实现的 46% |
| 安装/连接层 | 独立文件 `claw-platform-install.ts` | 内嵌在 `routes/channels.ts` 中 | 内嵌方式功能完整但可维护性降低 |
| 函数数量 | ~60 个函数 | ~30 个函数 | 缺失一半的功能函数 |
| 类型定义 | 10 个 type/interface + Zod schemas | 4 个 interface | 简化类型，丢失 ContextToken 持久化相关类型 |
| 错误消息 | 中文 (面向用户) | 英文/中文混合 | 中文错误消息可维护性更好 |
| 日志系统 | 分级日志 (logInfo/logWarn/logError) | console.log/console.error | 日志可追溯性较差 |

---

## 3. 已发现 Bug 清单

### Bug 1: 🔴 CRITICAL — `activeBridgePort` 变量未声明

| 属性 | 值 |
|------|-----|
| **文件** | `channels/weixin-bridge.ts` |
| **位置** | 第 45-50 行 (state 声明区)，被第 65, 485, 489, 509, 514 行引用 |
| **类型** | ReferenceError — 空引用崩溃 |

**问题描述：**

模块级 state 声明区缺少 `activeBridgePort` 变量：

```typescript
// weixin-bridge.ts:45-50 (当前代码)
let pkgCache: PkgInfo | null = null;
const activeLogins = new Map<string, LoginSession>();
const monitors = new Map<string, AccountMonitor>();
let bridgeServer: http.Server | null = null;
let bridgeReady: Promise<string> | null = null;
// ← 缺少: let activeBridgePort = BRIDGE_PORT;
```

但后续多处引用了一个不存在的变量：

```typescript
// weixin-bridge.ts:65 — 在 resolveAvailablePort() 中
if (bridgeServer) return activeBridgePort;  // ReferenceError!

// weixin-bridge.ts:485 — 在 startServer() 中
const port = activeBridgePort;             // ReferenceError!

// weixin-bridge.ts:489 — 在 server.listen 回调中
activeBridgePort = port;                   // ReferenceError!

// weixin-bridge.ts:509-514 — 在 ensureWeixinBridge() 中
if (await checkBridgeHealth(activeBridgePort)) { ... }
activeBridgePort = await resolveAvailablePort();
```

**对比参考实现：**

```typescript
// DeepSeek-GUI weixin-bridge-runtime.ts:107
let activeBridgePort = WEIXIN_BRIDGE_PORT
```

**影响路径：**

```
server.ts:1630  ensureWeixinBridge()
  → weixin-bridge.ts:509  if (await checkBridgeHealth(activeBridgePort))  // ReferenceError!
  → TypeError: Cannot read properties of undefined (reading 'activeBridgePort')
  → catch → console.warn('[Employee1Server] WeChat bridge start failed: ...')
```

**后果：**

整个微信桥接功能完全不可用。`ensureWeixinBridge()` 在 server 启动时立即抛出 `ReferenceError`，被 catch 后仅输出一行 warn，后续所有操作（二维码生成、扫码轮询、消息监听）全部无法执行。用户看到的是"微信 bridge 不可用"。

**修复：** 添加模块级声明 `let activeBridgePort = BRIDGE_PORT;`

---

### Bug 2: 🔴 CRITICAL — `scaned_but_redirect` 重定向被忽略

| 属性 | 值 |
|------|-----|
| **文件** | `channels/weixin-bridge.ts` |
| **位置** | 第 429-433 行 |
| **类型** | 逻辑错误 — 状态机状态丢失 |

**问题描述：**

微信服务器在扫码后可能触发重定向到不同的 API host（`redirect_host`）。参考实现正确处理了此情况，但 1号员工版的对应代码是空操作：

```typescript
// 1号员工 weixin-bridge.ts:429-433 (Bug)
if (s === 'scaned_but_redirect') {
  const redirectHost: string = status.redirect_host || '';
  if (redirectHost) login.qrUrl = login.qrUrl; // ← 给自己赋值，完全无效果
  await sleep(1000); continue;
}
```

**对比参考实现：**

```typescript
// DeepSeek-GUI weixin-bridge-runtime.ts:610-614 (正确)
case 'scaned_but_redirect': {
  const redirectHost = recordString(status, 'redirect_host')
  if (redirectHost) login.currentApiBaseUrl = `https://${redirectHost}`
  break
}
```

**后果：**

微信触发过载保护或 CDN 重定向后，后续 `wxGet`/`wxPost` 调用继续使用旧的 `API_BASE` (`https://ilinkai.weixin.qq.com`)，而不是重定向后的 host。可能导致请求失败或路由到错误的服务器节点，长时间轮询 get_qrcode_status 时出现异常。

**关联问题：** 即使赋值正确，`LoginSession` 类型（第 41 行）也缺少 `currentApiBaseUrl` 字段（见 Bug 6），且 `wxGet`（第 137 行）始终使用 `API_BASE` 常量而非会话的动态 baseUrl。

---

### Bug 3: 🟠 HIGH — 账号持久化使用硬编码 `'weixin'`

| 属性 | 值 |
|------|-----|
| **文件** | `channels/weixin-bridge.ts` |
| **位置** | 第 417-418 行 |
| **类型** | 设计缺陷 — 多账号冲突 |

**问题描述：**

登录成功后，账号数据始终以 `'weixin'` 为 key 保存，微信实际返回的账号 ID (`ilink_bot_id`) 被丢弃：

```typescript
// 1号员工 weixin-bridge.ts:417-418 (Bug)
const existing = loadAccount('weixin');          // ← 硬编码
saveAccount('weixin', { token, baseUrl, userId: userId || existing?.userId });  // ← 硬编码
```

**对比参考实现：**

```typescript
// DeepSeek-GUI weixin-bridge-runtime.ts:622-625 (正确)
const accountId = normalizeAccountId(rawAccountId)
const baseUrl = recordString(status, 'baseurl') || WEIXIN_API_BASE_URL
const userId = recordString(status, 'ilink_user_id')
await saveWeixinAccount(accountId, { token, baseUrl, userId })
```

**后果：**

1. **多账号冲突** — 所有微信账号都以 `weixin.json` 为文件名保存，第二个账号覆盖第一个
2. **`ilink_bot_id` 丢失** — 微信返回的真实账号 ID 仅作为 HTTP 响应返回给前端，本地存储层完全丢弃
3. **monitor 索引错误** — `startWeixinChannels()` 使用 `listAccountIds()` 遍历索引文件，但 `accounts.json` 中只有一个 `'weixin'` 条目
4. **`getMonitorStatus()` 不可靠** — 第 363 行 `monitors.has('weixin')` 因 Bug 1 而无法执行，即使修复也因 key 错位而失效

**根因：** 缺少 `normalizeAccountId()` 函数（DeepSeek-GUI 有实现，含 `@` → `-` 转换和 `__proto__` 防护）。

---

### Bug 4: 🟠 HIGH — `binded_redirect` 分支 monitor 启动目标错误

| 属性 | 值 |
|------|-----|
| **文件** | `channels/weixin-bridge.ts` |
| **位置** | 第 423-427 行 |
| **类型** | 逻辑错误 — 状态恢复失败 |

**问题描述：**

当用户扫码时发现已连接过（`binded_redirect`），参考实现直接返回 `alreadyConnected`。但 1号员工版额外调用 `startAccountMonitor('weixin')`，此时可能没有 `weixin.json` 账号文件：

```typescript
// 1号员工 weixin-bridge.ts:423-427
if (s === 'binded_redirect') {
  activeLogins.delete(sessionKey);
  startAccountMonitor('weixin');    // ← 无实际账号数据，monitor 静默退出
  return { connected: true, alreadyConnected: true, accountId: sessionKey, sessionKey };
}
```

**后果：**

当账号以不同 ID 保存时（例如旧版 OpenClaw 的 `openclaw-weixin` 目录），`loadAccount('weixin')` 返回 null，`monitorAccount` 第 254 行检查 `if (!data || !data.token) return;` 后静默退出。用户看到"已连接"但实际没有消息监听在运行。

**建议：** 应在所有已保存账号中查找匹配的 token，或遍历 `listAccountIds()` 启动全部 monitor。

---

### Bug 5: 🟠 HIGH — `channels.ts` 和 `weixin-bridge.ts` 双重启动 monitor

| 属性 | 值 |
|------|-----|
| **文件** | `routes/channels.ts` 第 502-509 行 + `weixin-bridge.ts` 第 420 行 |
| **类型** | 竞态条件 — 不必要的资源浪费 |

**问题描述：**

扫码登录成功后，monitor 启动被触发两次：

**路径 A (bridge 内部)：**
```
weixin-bridge.ts:420  handleLoginWait 中
  → startAccountMonitor('weixin')
  → 创建 AbortController + Promise
  → monitorAccount() 开始长轮询
  → 发送 notifyStart("机器人上线")
```

**路径 B (channels.ts HTTP 路由)：**
```
channels.ts:503  poll 响应中收到 connected=true
  → httpPostJson(bridgeUrl, { method: 'channels.start' })
  → startWeixinChannels() → startAccountMonitor('weixin')
  → 第 331-335 行: 发现已有 monitor → abort() 旧的
  → 创建新的 AbortController + Promise
  → 发送 notifyStop("机器人下线")
  → 重新发送 notifyStart("机器人上线")
```

**后果：**

1. 短时间内发送 `notifyStop` → `notifyStart` 序列，微信服务器可能记录不必要的"上线/下线"事件
2. 旧 monitor 的 `finally` 执行 `monitors.delete()` 可能影响新的 monitor（竞态条件）
3. 每次登录创建两次 HTTP 请求到 bridge（但 bridge 在本地，影响较小）

**建议：** 删除 `channels.ts` 第 502-509 行的重复 `channels.start` 调用，monitor 统一由 bridge 内部管理（与 DeepSeek-GUI 的设计一致）。

---

### Bug 6: 🟡 MEDIUM — `LoginSession` 类型缺少 `currentApiBaseUrl`

| 属性 | 值 |
|------|-----|
| **文件** | `channels/weixin-bridge.ts` |
| **位置** | 第 41 行 |
| **类型** | 类型缺陷 |

```typescript
// 1号员工 (Bug)
interface LoginSession { sessionKey: string; qrcode: string; qrUrl: string; startedAt: number; }

// DeepSeek-GUI (正确)
type WeixinLoginSession = {
  sessionKey: string
  qrcode: string
  qrcodeUrl: string
  startedAt: number
  currentApiBaseUrl?: string   // ← 缺少此字段
}
```

**后果：** 即使修复 Bug 2 的赋值语句，也没有字段存储重定向后的 API URL。且 `wxGet`/`wxPost` 调用始终使用模块级常量 `API_BASE`，不检测 `LoginSession` 的动态 baseUrl。

---

### Bug 7: 🟡 MEDIUM — `wxPost`/`wxGet` 响应解析丢失错误细节

| 属性 | 值 |
|------|-----|
| **文件** | `channels/weixin-bridge.ts` |
| **位置** | 第 127-143 行 |
| **类型** | 错误信息丢失 |

```typescript
// 1号员工 (Bug)
async function wxPost(...) {
  ...
  if (!res.ok) throw new Error(ep + ' ' + res.status);  // 只有状态码
  try { return JSON.parse(t); } catch { return {}; }     // 解析失败时丢弃原文
}
```

**对比参考实现：**

```typescript
// DeepSeek-GUI (正确)
async function apiPost(...) {
  ...
  const data = await readJsonResponse(res)
  if (!res.ok) {
    throw new Error(`${label} ${res.status}: ${recordString(data, 'message') || JSON.stringify(data)}`)
  }
  return data
}
```

**后果：** 微信 API 返回的详细错误消息（如 `{"errcode": 40001, "message": "invalid credential"}`）被丢弃。监控日志中只能看到 "sendmessage 500" 之类的消息，无法判断具体错误原因。

---

### Bug 8: 🟡 MEDIUM — 连续失败计数器永不重置

| 属性 | 值 |
|------|-----|
| **文件** | `channels/weixin-bridge.ts` |
| **位置** | 第 263-279 行 |
| **类型** | 计数器溢出 |

```typescript
// 1号员工 monitorAccount (Bug)
let failures = 0;
while (!signal.aborted) {
  try {
    ...
    if (ret !== 0 || errcode !== 0) {
      failures++;
      await sleep(failures >= 3 ? BACKOFF_DELAY : RETRY_DELAY);
      continue;
    }
    failures = 0;   // ← 仅在 ret===0 && errcode===0 时重置
    ...
  } catch (e: any) {
    failures++;     // ← 异常也累加
    ...
  }
}
```

**对比参考实现：**

```typescript
// DeepSeek-GUI (正确)
let consecutiveFailures = 0
while (!signal.aborted) {
  try {
    ...
    if (ret !== 0 || errcode !== 0) {
      consecutiveFailures += 1
      await sleep(consecutiveFailures >= 3 ? BACKOFF_DELAY_MS : RETRY_DELAY_MS)
      if (consecutiveFailures >= 3) consecutiveFailures = 0  // ← 达到 3 次后重置计数器
      continue
    }
    consecutiveFailures = 0
    ...
  } catch (error) {
    ...
    consecutiveFailures += 1
    await sleep(consecutiveFailures >= 3 ? BACKOFF_DELAY_MS : RETRY_DELAY_MS)
    if (consecutiveFailures >= 3) consecutiveFailures = 0    // ← catch 中也重置
  }
}
```

**后果：** 连续 3 次失败后会保持 30s 退避，但如果错误不消失，`failures` 会无限增长（变成 4, 5, 6...），不过因为 `>= 3` 的判断，退避时间不会变长，只是少了一个计数器重置。

---

### Bug 9: 🟡 MEDIUM — `getMonitorStatus` 和消息读取使用硬编码 `'weixin'`

| 属性 | 值 |
|------|-----|
| **文件** | `channels/weixin-bridge.ts` 第 361-368 行 + `routes/channels.ts` 第 686 行 |
| **类型** | 状态查询错误 |

```typescript
// weixin-bridge.ts:363
running: monitors.has('weixin'),          // ← 硬编码 key
accountExists: loadAccount('weixin') !== null,  // ← 硬编码

// channels.ts:686
if (platformId === 'weixin') {            // ← 硬编码平台 ID
```

**后果：** 当前由于 Bug 3 影响，所有账号都用 `'weixin'` 存储，所以恰好工作。但如果 Bug 3 被修复为使用真实 accountId，这些硬编码的位置都需要同步更新。

---

### Bug 10: 🟡 MEDIUM — 应用退出时端口未释放

| 属性 | 值 |
|------|-----|
| **文件** | `weixin-bridge.ts` 第 519-523 行 + `server.ts` 第 1642-1654 行 |
| **类型** | 资源泄漏 |

`stopWeixinBridge()` 函数已导出（第 519 行），但 `server.ts` 的 `close` 回调中未调用它：

```typescript
// server.ts:1642-1654 (当前 close 实现)
close: async () => {
  for (const ws of wssClients) { ws.close(); }
  wss.close();
  await new Promise<void>((res) => server.close(() => res()));
  // ← 缺少 stopWeixinBridge() 调用
}
```

**后果：** 应用退出后，bridge HTTP 端口 (18790) 持续被占用。应用重启时 `resolveAvailablePort()` 扫描到该端口被占用，会选择偏移端口。多次重启后端口号不断递增。

---

### Bug 11: ⚪ LOW — 消息处理 handler 仅为 echo 占位

| 属性 | 值 |
|------|-----|
| **文件** | `server.ts` 第 1635-1641 行 |
| **类型** | 功能未完成（已标注） |

```typescript
setWeChatMessageHandler(async (text: string, _fromUserId: string) => {
  try {
    return `已收到您的消息: ${text.slice(0, 100)}`;
  } catch {
    return '已收到，处理中...';
  }
});
```

代码注释已明确标注 *"For now: echo acknowledgment. Full Pi SDK integration pending."*。

**影响：** 微信用户收到的回复永远是"已收到您的消息: [原始消息前 100 字符]"，而不是真正的 AI 回复。

---

## 4. 缺失功能清单

对照 DeepSeek-GUI 参考实现，1号员工版本缺失以下功能：

| # | 缺失功能 | 参考实现位置 | 影响等级 | 说明 |
|---|---------|------------|---------|------|
| M1 | `normalizeAccountId()` / `deriveRawAccountId()` | `weixin-bridge-runtime.ts:306-324` | 🔴 CRITICAL | 账号 ID 包含 `@` 符号时直接作为文件名，可能非法 |
| M2 | `purgeExpiredLogins()` 定期清理 | `weixin-bridge-runtime.ts:492-496` | 🟠 HIGH | `activeLogins` Map 中过期登录会话不会自动清理 |
| M3 | `restoreContextTokens()` 启动时恢复 | `weixin-bridge-runtime.ts:657-668` | 🟡 MEDIUM | 对话上下文 token 在重启后丢失 |
| M4 | `clearStaleAccountsForUserId()` | `weixin-bridge-runtime.ts:429-436` | 🟡 MEDIUM | 重新登录时旧账号文件残留 |
| M5 | 旧版 OpenClaw 配置兼容 | `weixin-bridge-runtime.ts:298-300,380-388` | 🟡 MEDIUM | 从 OpenClaw 迁移的用户数据无法读取 |
| M6 | Bridge HTTP 服务器端口占用时自动检查健康 | `weixin-bridge-runtime.ts:1052-1064` | 🟡 MEDIUM | `startServer()` 中有部分实现，但不完整 |
| M7 | Server 退出时调用 `stopWeixinBridge()` | `weixin-bridge-runtime.ts:1115-1123` | 🟡 MEDIUM | 见 Bug 10 |
| M8 | 微信 CDN base URL 支持 | `weixin-bridge-runtime.ts:24` | ⚪ LOW | `WEIXIN_CDN_BASE_URL` 已定义但未使用 |

---

## 5. 严重性汇总

| 严重等级 | 数量 | 编号 |
|---------|------|------|
| 🔴 CRITICAL | 2 | Bug #1 (`activeBridgePort` 未声明), Bug #2 (重定向丢失) |
| 🟠 HIGH | 3 | Bug #3 (账号硬编码), Bug #4 (binded_redirect 路径), Bug #5 (双重启动) |
| 🟡 MEDIUM | 6 | Bug #6 (类型缺失), Bug #7 (错误信息丢失), Bug #8 (计数器重置), Bug #9 (状态硬编码), Bug #10 (端口泄漏), M3-M6 |
| ⚪ LOW | 1 (+ 关联) | Bug #11 (echo handler), M8 |

**功能可用性判定：当前微信功能完全不可用。** 修复 Bug #1 是启动 bridge 的必要条件，修复 Bug #2/#3 是功能正确的必要条件。

---

## 6. 根因分析

### 根本原因：移植过程中缺少系统性的逐函数对比验证

`weixin-bridge.ts` 的文件头声明 *"完整实现（匹配 DeepSeek-GUI weixin-bridge-runtime.ts）"*，但实际分析发现严重程度不匹配：

| 对比维度 | 结果 |
|---------|------|
| 函数实现完整度 | ~50%（约 60 个函数中的 30 个） |
| 类型定义完整度 | ~40%（5 个类型 vs 参考的 12+ 个） |
| 代码行数 | 524 行 vs 1129 行（46%） |
| 可运行性 | ❌ 完全不可运行 |

### 具体原因链

```
移植遗漏 activeBridgePort 声明（Bug #1）
  → ensureWeixinBridge() 抛出 ReferenceError
  → server.ts catch 后仅输出 warn，不阻止 server 启动
  → 用户看到 "微信登录服务不可用"
  → 后续所有功能路径全部阻断

路径完整性检查缺失（Bug #2）
  → scaned_but_redirect 的处理被简化为空操作
  → LoginSession 类型字段不完整
  → 没有追踪 currentApiBaseUrl 的更新

逻辑边界未覆盖（Bug #3, #4, #5）
  → 多账号场景未被考虑
  → 账号 ID 持久化未使用真实 ID
  → 新旧 monitor 的冲突未清理
```

---

## 7. 修复建议

### 7.1 按优先级排序

| 优先级 | 修复项 | 涉及文件 | 预估工作量 |
|--------|--------|---------|-----------|
| P0 | 添加 `let activeBridgePort = BRIDGE_PORT` 声明 | `weixin-bridge.ts` 第 45-50 行 | 1 行 |
| P0 | 修复 `scaned_but_redirect` 处理逻辑 + `LoginSession` 类型 | `weixin-bridge.ts` 第 41, 429-433 行 | ~20 行 |
| P0 | 修复账号持久化使用真实 `ilink_bot_id` + `normalizeAccountId` | `weixin-bridge.ts` 第 306-324, 417-418 行 | ~30 行 |
| P1 | 删除 `channels.ts` 中重复的 `channels.start` 调用 | `routes/channels.ts` 第 502-509 行 | ~8 行 |
| P1 | 修复 `binded_redirect` 分支的 monitor 启动 | `weixin-bridge.ts` 第 423-427 行 | ~10 行 |
| P1 | 修复连续失败计数器重置 | `weixin-bridge.ts` 第 274-276 行 | ~4 行 |
| P1 | 在 server `close` 回调中添加 `stopWeixinBridge()` | `server.ts` 第 1642-1654 行 | ~2 行 |
| P2 | 添加 `purgeExpiredLogins()` 定期清理 | `weixin-bridge.ts` | ~10 行 |
| P2 | 修复 `wxPost`/`wxGet` 错误消息解析 | `weixin-bridge.ts` 第 127-143 行 | ~10 行 |
| P2 | 添加旧版 OpenClaw 配置兼容 | `weixin-bridge.ts` | ~20 行 |
| P3 | 将 echo handler 替换为真实的 Pi SDK 调用 | `server.ts` 第 1635-1641 行 | 依赖 PI SDK 集成的完整度 |

### 7.2 修复后的调用关系校验

修复完成后，以下功能路径应逐一验证：

**路径 1：扫码登录**
```
用户点击"添加微信" → POST /api/channel/qr/login
  → { provider: 'weixin' }
  → httpPostJson(bridge:18790, { method: 'web.login.start' })
  → handleLoginStart()
    → 读取 openclaw-weixin package.json
    → POST ilink/bot/get_bot_qrcode (携带 local_token_list)
    → 返回 qrcodeUrl + sessionKey
  → 渲染器显示二维码
```

**路径 2：扫码轮询**
```
渲染器轮询 POST /api/channel/qr/poll
  → { provider: 'weixin', deviceCode }
  → httpPostJson(bridge:18790, { method: 'web.login.wait', params: { accountId } })
  → handleLoginWait()
    → 循环: GET ilink/bot/get_qrcode_status?qrcode=...
    → 状态机 (confimed/expired/binded_redirect/...)
    → 'confirmed':
      → normalizeAccountId(ilink_bot_id)
      → saveAccount(realAccountId, { token, baseUrl, userId })
      → startAccountMonitor(realAccountId)
        → notifyStart
        → 长轮询 getupdates
      → return { connected: true, accountId: realAccountId }
```

**路径 3：消息接收与回复**
```
monitorAccount(realAccountId)
  → notifyStart (best-effort)
  → 循环:
    → POST ilink/bot/getupdates
    → for each message:
      → extractText (TEXT/VOICE)
      → saveContextToken
      → appendChannelMessage (保存到消息存储)
      → _messageHandler(text, fromUserId) → 返回 reply
      → sendWeixinMessage(reply)
    → 失败 3 次后退避 30s，然后重置计数器
  → notifyStop (退出时)
```

**路径 4：发送主动消息**
```
外部调用 sendWeixinMessage(baseUrl, token, toUserId, text, contextToken)
  → POST ilink/bot/sendmessage
  → { msg: { from_user_id, to_user_id, client_id, message_type, message_state, item_list } }
```

---

> 本文档基于对 `channels/weixin-bridge.ts`、`routes/channels.ts`、`server.ts` 的静态代码分析生成。对 DeepSeek-GUI `weixin-bridge-runtime.ts` 的对照分析详见 `docs/omp-wechat-access/README.md`。
