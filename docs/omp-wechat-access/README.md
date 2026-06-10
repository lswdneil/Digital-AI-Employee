# DeepSeek-GUI 微信接入功能 — 完整逻辑分析

> 项目：`C:\Users\wd_al\work\github.important.download\DeepSeek-GUI`
> 核心文件：`src/main/weixin-bridge-runtime.ts` (36.6KB, 1129行)
> 分析日期：2026-06-09

---

## 目录

1. [架构总览](#1-架构总览)
2. [文件清单与职责](#2-文件清单与职责)
3. [完整函数调用链](#3-完整函数调用链)
   - 3.1 [添加微信连接（配置流程）](#31-添加微信连接配置流程)
   - 3.2 [消息接收与回复（长轮询循环）](#32-消息接收与回复长轮询循环)
   - 3.3 [发送主动消息](#33-发送主动消息)
   - 3.4 [应用启动与 Bridge 初始化](#34-应用启动与-bridge-初始化)
   - 3.5 [错误处理与重试机制](#35-错误处理与重试机制)
4. [函数引用关系图](#4-函数引用关系图)
5. [Bridge HTTP API 合约](#5-bridge-http-api-合约)
6. [微信 API 端点清单](#6-微信-api-端点清单)
7. [数据持久化](#7-数据持久化)
8. [关键设计细节](#8-关键设计细节)
9. [依赖组件](#9-依赖组件)

---

## 1. 架构总览

### 1.1 分层架构

```
┌─ Electron Renderer (React UI) ────────────────────────────┐
│  ConnectPhoneView.tsx                SidebarClawDialog.tsx │
│   用户选择"微信" → 点击扫码连接 → 轮询等待授权               │
│       │  ipcRenderer.invoke('claw:im-install:*')           │
└──────────────────────┬────────────────────────────────────┘
                       │ IPC 桥接
┌─ Electron Main Process ────────────────────────────────────┐
│                                                             │
│  register-app-ipc-handlers.ts                               │
│    ↓ 分发到                                                  │
│  claw-platform-install.ts  (安装/连接层)                     │
│    ├─ startWeixinInstallQrcode()   ← 生成二维码              │
│    ├─ pollWeixinInstall()          ← 轮询扫码状态            │
│    └─ startWeixinBridgeChannel()   ← 启动消息监听            │
│         ↓ HTTP JSON-RPC (127.0.0.1:18790)                  │
│  weixin-bridge-runtime.ts  (核心引擎层)                      │
│    ├─ dispatchRpc()               ← JSON-RPC 分发器         │
│    ├─ startWeixinLogin()           ← 获取二维码              │
│    ├─ waitForWeixinLogin()         ← 轮询登录状态            │
│    ├─ startWeixinChannels()        ← 启动消息监听            │
│    ├─ monitorWeixinAccount()       ← 消息长轮询循环          │
│    └─ sendMessageWeixin()          ← 发送回复消息            │
│         ↓ HTTPS                                                 │
└──────────────────────┬────────────────────────────────────┘
                       │ 腾讯微信开放平台 iLink API
┌─ WeChat API ─────────────────────────────────────────────┐
│  https://ilinkai.weixin.qq.com                            │
│    POST /ilink/bot/get_bot_qrcode                        │
│    GET  /ilink/bot/get_qrcode_status                     │
│    POST /ilink/bot/getupdates                             │
│    POST /ilink/bot/sendmessage                            │
│    POST /ilink/bot/msg/notifystart                       │
│    POST /ilink/bot/msg/notifystop                        │
└──────────────────────────────────────────────────────────┘
```

### 1.2 消息生命周期

```
微信用户发送消息
       │
       ▼
POST /ilink/bot/getupdates (长轮询, 35s 超时)
       │ 返回 msgs[]
       ▼
postToDeepSeekGuiWebhook()  ──→  DeepSeek GUI 后端处理
       │                           (Kun Agent Runtime)
       │ 返回 reply
       ▼
sendMessageWeixin()  ──→  POST /ilink/bot/sendmessage
       │
       ▼
微信用户收到回复
```

---

## 2. 文件清单与职责

### 2.1 Electron Main Process

| 文件 | 行数 | 角色 |
|------|------|------|
| `src/main/weixin-bridge-runtime.ts` | 1129 | **核心引擎**。内置 HTTP 服务器 + 微信 API 客户端 + 消息长轮询循环 + 账号管理 |
| `src/main/claw-platform-install.ts` | 351 | **安装/连接层**。生成二维码、轮询扫描结果、启动通道。也处理飞书安装 |
| `src/main/ipc/register-app-ipc-handlers.ts` | 793 | **IPC 桥接**。将渲染器的 IPC 调用分发给 claw-platform-install |
| `src/main/index.ts` | 1010 | **应用启动入口**。条件启动微信 bridge runtime |
| `src/main/logger.ts` | — | 日志工具 |

### 2.2 Electron Renderer (React UI)

| 文件 | 角色 |
|------|------|
| `src/renderer/src/components/chat/ConnectPhoneView.tsx` | 手机连接弹窗 UI |
| `src/renderer/src/components/chat/SidebarClawDialog.tsx` | 侧边栏添加 IM 连接弹窗 |
| `src/renderer/src/components/chat/SidebarClawDialogHelpers.ts` | 微信连接的目标定义、标签、默认值、workspace 路径 |
| `src/renderer/src/components/chat/SidebarClawDialogStepContent.tsx` | 连接步骤内容渲染 |
| `src/renderer/src/components/chat/SidebarClaw.tsx` | 侧边栏 Claw 频道列表（含微信 logo SVG） |
| `src/renderer/src/store/chat-store-claw-actions.ts` | Claw 频道管理的 store actions |

### 2.3 Shared

| 文件 | 角色 |
|------|------|
| `src/shared/app-settings-types.ts` | 类型定义，`DEFAULT_WEIXIN_BRIDGE_RPC_URL` 默认值 |
| `src/shared/app-settings-claw.ts` | 微信 bridge URL 的规范化和旧版兼容迁移 |
| `src/shared/app-settings.ts` | 重导出 |

### 2.4 语言文件

| 文件 | 角色 |
|------|------|
| `src/renderer/src/locales/zh/common.json` | 中文文案（约 15 个微信相关 key） |
| `src/renderer/src/locales/en/common.json` | 英文文案 |

---

## 3. 完整函数调用链

### 3.1 添加微信连接（配置流程）

```
[用户操作]
SidebarClawDialog.tsx / ConnectPhoneView.tsx
  └─ 用户选择 provider = 'weixin', 点击"生成二维码"

[Render → IPC]
ConnectPhoneView.tsx: handleGenerateQr()
  └─ ConnectPhoneView.tsx: requestConnectPhoneInstallQr()
      ├─ ipcRenderer.invoke('claw:im-install:qrcode', { provider: 'weixin' })
      └─ 等待返回 { ok, url, deviceCode, ... }

[Main Process - IPC Handler]
register-app-ipc-handlers.ts
  └─ ipcMain.handle('claw:im-install:qrcode', ...)
      └─ 解析 payload.provider === 'weixin'
          └─ startWeixinInstallQrcode()                          ← claw-platform-install.ts:292
              │
              ├─ requestWeixinBridge(                            ← claw-platform-install.ts:151
              │     'web.login.start',                           ← JSON-RPC method
              │     { force: true, timeoutMs: 300_000 },
              │     30_000,                                      ← HTTP 超时
              │     undefined                                    ← weixinBridgeUrl (用默认)
              │   )
              │   └─ resolveWeixinBridgeUrl(configuredUrl)       ← claw-platform-install.ts:131
              │       ├─ 优先用参数中的 URL
              │       ├─ 其次检查环境变量 (WEIXIN_BRIDGE_URL 等)
              │       ├─ 其次用 managedWeixinBridgeUrlResolver()
              │       └─ 默认: DEFAULT_WEIXIN_BRIDGE_RPC_URL = 'http://127.0.0.1:18790/api/v1/admin/rpc'
              │
              │   └─ jsonRpcPayload('web.login.start', { ... })  ← 构建 JSON-RPC 2.0 请求
              │       { jsonrpc: '2.0', id: uuid, method: 'web.login.start', params }
              │
              │   └─ fetch(bridgeUrl, { method: 'POST', headers, body })
              │       ↓ HTTP POST 到本地 bridge 服务器
              │
              │   [Bridge Server - dispatchRpc]
              │   weixin-bridge-runtime.ts
              │   └─ handleBridgeRequest(request, response)      ← weixin-bridge-runtime.ts:974
              │       ├─ URL = '/api/v1/admin/rpc'
              │       ├─ readRequestBody() → JSON.parse → { method, params }
              │       └─ dispatchRpc(method, params)              ← weixin-bridge-runtime.ts:943
              │           └─ switch('web.login.start')
              │               └─ startWeixinLogin(params)          ← weixin-bridge-runtime.ts:535
              │                   │
              │                   ├─ readWeixinPackageInfo()      ← weixin-bridge-runtime.ts:152
              │                   │   └─ 读取 @tencent-weixin/openclaw-weixin/package.json
              │                   │       返回 { version, appId }
              │                   │
              │                   ├─ purgeExpiredLogins()          ← weixin-bridge-runtime.ts:492
              │                   │   └─ 遍历 activeLogins Map，清除超过 5 分钟的会话
              │                   │
              │                   ├─ isLoginFresh? → 如果没有 force，且现有二维码未过期，直接返回已有二维码
              │                   │
              │                   ├─ fetchQRCode(botType)          ← weixin-bridge-runtime.ts:509
              │                   │   └─ apiPost(                  ← weixin-bridge-runtime.ts:235
              │                   │         WEIXIN_API_BASE_URL,   ← 'https://ilinkai.weixin.qq.com'
              │                   │         'ilink/bot/get_bot_qrcode?bot_type=3',
              │                   │         { local_token_list: await localTokenList() },
              │                   │       )
              │                   │       ├─ buildHeaders()         → { Content-Type, AuthorizationType, X-WECHAT-UIN, iLink-App-Id, iLink-App-ClientVersion }
              │                   │       │   ├─ readWeixinPackageInfo() → appId + version
              │                   │       │   ├─ buildClientVersion()   → version 转 int (0xMMmmPP)
              │                   │       │   └─ randomWechatUin()      → 4 bytes random → base64
              │                   │       └─ localTokenList()       ← weixin-bridge-runtime.ts:498
              │                   │           └─ 遍历 accounts.json 索引，加载最近 10 个 token
              │                   │              让微信知道本地已有账号，加速重新绑定
              │                   │
              │                   ├─ 解析响应 { qrcode, qrcode_img_content / qrcodeUrl }
              │                   │   无内容 → throw Error
              │                   │
              │                   ├─ activeLogins.set(sessionKey, { qrcode, qrcodeUrl, startedAt, currentApiBaseUrl })
              │                   │
              │                   └─ return { qrcode: qrcodeUrl, qrUrl, qrDataUrl, sessionKey, message }
              │
              ├─ readWeixinQrValue(data)                          ← claw-platform-install.ts:195
              │   从响应中提取二维码 URL（兼容多个字段名）
              │
              ├─ 校验 url 非空
              ├─ const deviceCode = randomUUID()
              ├─ rememberWeixinInstallSession(deviceCode, sessionKey)
              │   └─ weixinInstallSessions.set(deviceCode, sessionKey)
              │
              └─ return { ok: true, url, deviceCode, interval: 3, expireIn: 120 }
                  ↑ 返回给渲染器

[Render UI]
ConnectPhoneView.tsx
  └─ 收到 { ok: true, url, deviceCode, userCode: '' }
      ├─ 设置 installQr = { status: 'generated', url, ... }
      ├─ 显示二维码图片 (data:image/ 或 URL)
      └─ 由于 provider === 'weixin' → 使用 setTimeout 轮询（非 setInterval）

[Render → IPC 轮询]
ConnectPhoneView.tsx: waitForInstall()
  └─ const poll = async () => {
        const result = await ipcRenderer.invoke(
          'claw:im-install:poll',
          { provider: 'weixin', deviceCode }
        )
        if (result.done) → 安装完成
        else if (result.error) → 显示错误
        else → setTimeout(poll, 3000)  ← 3 秒后重试
      }

[Main Process - IPC Handler]
register-app-ipc-handlers.ts
  └─ ipcMain.handle('claw:im-install:poll', ...)
      └─ 解析 payload.provider === 'weixin'
          └─ pollWeixinInstall(deviceCode)                      ← claw-platform-install.ts:322
              │
              ├─ const sessionKey = weixinInstallSessions.get(deviceCode) ?? deviceCode
              │
              ├─ requestWeixinBridge(                            ← claw-platform-install.ts:151
              │     'web.login.wait',
              │     { timeoutMs: 480_000, accountId: sessionKey },
              │     490_000,                                     ← HTTP 超时（比微信超时略长）
              │   )
              │
              │   [Bridge Server - dispatchRpc]
              │   └─ waitForWeixinLogin(params)                   ← weixin-bridge-runtime.ts:573
              │       │
              │       ├─ 从 activeLogins 获取 login 会话
              │       │   ├─ 不存在 → return { connected: false, message: '当前没有进行中的登录' }
              │       │   └─ isLoginFresh()? → 过期则删除会话，返回过期错误
              │       │
              │       ├─ timeoutMs = 480_000 (8 分钟)
              │       ├─ deadline = Date.now() + timeoutMs
              │       │
              │       └─ 循环 while (Date.now() < deadline):
              │           │
              │           ├─ pollQRStatus(baseUrl, qrcode)        ← weixin-bridge-runtime.ts:518
              │           │   └─ apiGet(baseUrl, 'ilink/bot/get_qrcode_status?qrcode=...')
              │           │       超时 → return { status: 'wait' } → 继续轮询
              │           │
              │           ├─ switch(status.status):
              │           │   ├─ 'wait'                           ← 继续
              │           │   ├─ 'scaned'                         ← 已扫码，继续
              │           │   ├─ 'need_verifycode'                ← 不支持，返回错误
              │           │   ├─ 'expired'                        ← 删除会话，返回过期
              │           │   ├─ 'verify_code_blocked'            ← 多次错误，返回停止
              │           │   ├─ 'binded_redirect'                ← 已连接过
              │           │   │   return { connected: true, alreadyConnected: true, accountId }
              │           │   ├─ 'scaned_but_redirect'            ← 重定向到其他 host
              │           │   │   login.currentApiBaseUrl = redirectHost
              │           │   │   continue
              │           │   └─ 'confirmed' ◄── 登录成功！
              │           │       ├─ rawAccountId = status.ilink_bot_id
              │           │       ├─ token = status.bot_token
              │           │       ├─ baseUrl = status.baseurl
              │           │       ├─ userId = status.ilink_user_id
              │           │       │
              │           │       ├─ saveWeixinAccount(accountId, { token, baseUrl, userId })
              │           │       │   └─ normalizeAccountId(rawAccountId) ← xxx@im.bot → xxx-im-bot
              │           │       │   ├─ loadWeixinAccountData(accountId) → 加载现有数据
              │           │       │   ├─ writeJsonIfChanged(accountPath, { token, savedAt, baseUrl, userId })
              │           │       │   │   └─ 写入 {userData}/weixin-bridge/openclaw-weixin/accounts/{id}.json
              │           │       │   └─ registerWeixinAccountId(accountId)
              │           │       │       └─ 更新 accounts.json 索引
              │           │       │
              │           │       ├─ clearStaleAccountsForUserId(accountId, userId)
              │           │       │   └─ 遍历所有账号，清理同 userId 的旧记录
              │           │       │
              │           │       ├─ activeLogins.delete(sessionKey)
              │           │       └─ return { connected: true, accountId, sessionKey, baseUrl, userId, message }
              │           │
              │           └─ sleep(1_000)                       ← 每秒轮询一次
              │
              ├─ 收到响应:
              │   ├─ connected ≠ true → return { done: false, error: message }
              │   ├─ accountId 为空 → return { done: false, error }
              │   └─ connected = true ◄──
              │       │
              │       ├─ startWeixinBridgeChannel(accountId, weixinBridgeUrl)   ← claw-platform-install.ts:211
              │       │   └─ requestWeixinBridge('channels.start',
              │       │         { channel: 'openclaw-weixin', accountId })
              │       │
              │       │   [Bridge Server - dispatchRpc]
              │       │   └─ startWeixinChannels({ accountId })     ← weixin-bridge-runtime.ts:924
              │       │       └─ startAccountMonitor(accountId)     ← weixin-bridge-runtime.ts:906
              │       │           ├─ 检查 monitors 中是否已有活跃 monitor → 有则跳过
              │       │           ├─ const controller = new AbortController()
              │       │           ├─ const promise = monitorWeixinAccount(normalized, controller.signal)
              │       │           └─ monitors.set(normalized, { accountId, controller, promise })
              │       │
              │       └─ return { done: true, kind: 'weixin', accountId, sessionKey }
              │           ↑ 返回给渲染器
              │
              └─ 异常捕获 → return { done: false, error: message }

[Render UI - 完成]
ConnectPhoneView.tsx
  └─ 收到 { done: true, kind: 'weixin', accountId }
      └─ dispatchClawAddChannel({
            provider: 'weixin',
            channelOptions: {
              model: 'auto', enabled: true,
              im: { enabled: true, provider: 'weixin' },
              credential: { kind: 'weixin', accountId, sessionKey }
            }
          })
```

### 3.2 消息接收与回复（长轮询循环）

```
monitorWeixinAccount(accountId, abortSignal)               ← weixin-bridge-runtime.ts:834
│  这是一个 Promise，在 startAccountMonitor() 中被启动
│  在应用运行期间持续运行，直到 abortSignal 被触发
│
├─ [初始化]
│   ├─ resolveWeixinAccount(accountId)                      ← weixin-bridge-runtime.ts:438
│   │   ├─ normalizeAccountId(accountId)
│   │   ├─ loadWeixinAccountData(id)                        ← weixin-bridge-runtime.ts:390
│   │   │   ├─ readAccountFile(accountPath(id))             → 读取 {id}.json
│   │   │   ├─ 文件不存在 → 尝试 deriveRawAccountId() 还原原始格式再读
│   │   │   ├─ 仍不存在 → loadLegacyToken() 读取旧版格式
│   │   │   └─ 返回 { token, baseUrl, userId } | null
│   │   └─ return { accountId, baseUrl, cdnBaseUrl, token, configured, userId }
│   │
│   ├─ 检查 account.configured && token 非空
│   │   否则 throw Error('WeChat account is not configured')
│   │
│   ├─ restoreContextTokens(account.accountId)               ← weixin-bridge-runtime.ts:657
│   │   └─ 读取 context-tokens.json 恢复到 contextTokenStore Map
│   │
│   ├─ notifyStart(account)                                  ← weixin-bridge-runtime.ts:693
│   │   └─ apiPost(baseUrl, 'ilink/bot/msg/notifystart', { base_info })
│   │       通知微信"机器人上线"
│   │
│   └─ getUpdatesBuf = await loadSyncBuf(accountId)          ← weixin-bridge-runtime.ts:679
│       读取上次的 get_updates_buf（消息同步断点）
│
├─ [主循环] while (!signal.aborted):
│   │
│   ├─ getUpdates(account, getUpdatesBuf, nextTimeoutMs)     ← weixin-bridge-runtime.ts:711
│   │   └─ apiPost(baseUrl, 'ilink/bot/getupdates',
│   │         { get_updates_buf, base_info },
│   │         { token, timeoutMs: nextTimeoutMs || 35000 }
│   │       )
│   │   ├─ TimeoutError → return { ret: 0, msgs: [], get_updates_buf }  ← 继续循环
│   │   └─ 其他异常 → throw → 进入 catch 块
│   │
│   ├─ [解析响应]
│   │   ├─ resp.longpolling_timeout_ms > 0 → nextTimeoutMs = resp.longpolling_timeout_ms
│   │   │   微信服务器动态告知下次长轮询超时时间
│   │   │
│   │   ├─ ret !== 0 || errcode !== 0 → 错误处理
│   │   │   ├─ consecutiveFailures++
│   │   │   ├─ sleep(consecutiveFailures >= 3 ? 30_000 : 2_000)
│   │   │   └─ continue
│   │   │
│   │   ├─ consecutiveFailures = 0  ← 成功后重置
│   │   │
│   │   ├─ resp.get_updates_buf 非空 → 保存断点
│   │   │   getUpdatesBuf = nextBuf
│   │   │   saveSyncBuf(accountId, getUpdatesBuf)             ← weixin-bridge-runtime.ts:689
│   │   │   └─ writeJsonIfChanged(syncBufPath, { get_updates_buf })
│   │   │
│   │   └─ resp.msgs[] ← 新消息数组
│   │
│   ├─ [逐条处理消息] for (message of msgs):
│   │   ├─ message.message_type === 2 (BOT) → continue       ← 跳过自己发的
│   │   ├─ to = message.from_user_id
│   │   ├─ to 为空 → continue
│   │   ├─ contextToken = message.context_token
│   │   ├─ contextToken → setContextToken(accountId, to, token)
│   │   │   └─ contextTokenStore.set(key, token)
│   │   │   └─ persistContextTokens(accountId)                ← 持久化到文件
│   │   │
│   │   ├─ [调用 DeepSeek GUI 处理]
│   │   │   result = await postToDeepSeekGuiWebhook(message, accountId)   ← weixin-bridge-runtime.ts:808
│   │   │   │
│   │   │   ├─ textFromItemList(message.item_list)            ← weixin-bridge-runtime.ts:770
│   │   │   │   └─ 遍历 item_list，提取 TEXT(type=1) 或 VOICE(type=3) 的 text
│   │   │   │       TEXT → text_item.text
│   │   │   │       VOICE → voice_item.text
│   │   │   │
│   │   │   ├─ text 为空 → return { reply: 'Only text messages are supported right now.' }
│   │   │   │
│   │   │   ├─ buildWebhookMessage(message, accountId, text)   ← weixin-bridge-runtime.ts:786
│   │   │   │   └─ { provider: 'weixin', platform: 'weixin', text, sender, from,
│   │   │   │        chatId, messageId, senderId, senderName, threadId, message }
│   │   │   │
│   │   │   ├─ resolveRuntimeContext()                         ← weixin-bridge-runtime.ts:129
│   │   │   │   └─ runtimeContextProvider()
│   │   │   │       返回 { webhookUrl, webhookSecret, channelId }
│   │   │   │       默认: { webhookUrl: 'http://127.0.0.1:8787/claw/im', ... }
│   │   │   │
│   │   │   ├─ 构建 body = { ...webhookMessage, channelId }
│   │   │   ├─ 构建 headers: authorization + x-deepseek-gui-secret (如果配置)
│   │   │   └─ POST webhookUrl
│   │   │       超时: 650_000 (近 11 分钟)
│   │   │       非 200 → throw Error
│   │   │
│   │   └─ [发送回复]
│   │       reply = result.reply || result.text
│   │       reply 非空 → sendMessageWeixin({          ← weixin-bridge-runtime.ts:738
│   │         account,
│   │         to,
│   │         text: reply,
│   │         contextToken
│   │       })
│   │       └─ generateMessageId() → 'deepseek-gui-weixin-{uuid}'
│   │       └─ apiPost(baseUrl, 'ilink/bot/sendmessage', {
│   │             msg: {
│   │               from_user_id: '',
│   │               to_user_id: to,
│   │               client_id: messageId,
│   │               message_type: 2,         ← BOT
│   │               message_state: 2,         ← FINISH
│   │               item_list: [{ type: 1, text_item: { text } }],
│   │               context_token
│   │             },
│   │             base_info
│   │           })
│   │
│   ├─ [异常捕获]
│   │   catch(error):
│   │   ├─ signal.aborted → return
│   │   ├─ consecutiveFailures++
│   │   ├─ sleep(consecutiveFailures >= 3 ? 30_000 : 2_000)
│   │   └─ continue
│   │
│   └─ [循环迭代] 回到 getUpdates
│
├─ [退出]
│   signal.aborted 后:
│   ├─ notifyStop(account)                                    ← weixin-bridge-runtime.ts:702
│   │   └─ apiPost(baseUrl, 'ilink/bot/msg/notifystop', { base_info })
│   │       通知微信"机器人下线"
│   └─ finally: monitors.delete(normalized)
```

### 3.3 发送主动消息

从 GUI 或其他模块发送消息到微信（不经过 webhook 循环）：

```
sendWeixinBridgeMessage({ accountId, to, text })              ← weixin-bridge-runtime.ts:1076
  │  导出函数，公开 API
  │
  ├─ normalizeAccountId(accountId)
  ├─ to.trim()
  ├─ text.trim()
  ├─ 参数校验: accountId/to/text 为空 → return { ok: false, message }
  │
  ├─ ensureWeixinBridgeRpcUrl()                               ← weixin-bridge-runtime.ts:1066
  │   └─ 确保 bridge 服务器已启动（幂等）
  │
  ├─ readBridgeConfig()                                        ← weixin-bridge-runtime.ts:452
  │   └─ 读取 weixin-bridge.json（无实际作用，保留兼容）
  │
  ├─ resolveWeixinAccount(accountId)                           ← weixin-bridge-runtime.ts:438
  │   └─ 加载账号、检查 configured && token
  │
  ├─ restoreContextTokens(account.accountId)                   ← 恢复 context token
  │
  ├─ contextToken = getContextToken(accountId, to)             ← 获取该用户的上下文 token
  │
  └─ sendMessageWeixin({ account, to, text, contextToken })    ← weixin-bridge-runtime.ts:738
      └─ POST ilink/bot/sendmessage (同上)
```

### 3.4 应用启动与 Bridge 初始化

```
[应用启动]
src/main/index.ts
  │
  ├─ app.on('ready', ...)
  │   └─ 读取设置 → syncWeixinBridgeRuntime(settings)          ← index.ts:91
  │       └─ shouldStartWeixinBridgeRuntime(settings)          ← index.ts:85
  │           ├─ settings.claw.enabled
  │           ├─ settings.claw.im.enabled
  │           └─ settings.claw.channels.some(ch => ch.enabled && ch.provider === 'weixin')
  │           └─ 只有全部满足才启动
  │
  │       └─ ensureWeixinBridgeRpcUrl()                        ← weixin-bridge-runtime.ts:1066
  │           ├─ 单例保护: startPromise 不存在才启动
  │           └─ startBridgeServer()                            ← weixin-bridge-runtime.ts:1052
  │               ├─ fetchBridgeHealth(port) 检查现有服务器是否健康
  │               ├─ resolveAvailableBridgePort()               ← weixin-bridge-runtime.ts:1027
  │               │   ├─ 如果已有 server 且健康 → 返回当前端口
  │               │   └─ 否则扫描 port 18790~18809 找可用端口
  │               │       └─ isPortAvailable(port)              ← weixin-bridge-runtime.ts:1016
  │               │           └─ 用 net.createServer 探测端口是否空闲
  │               │
  │               ├─ prepareBridgeState(port)                   ← weixin-bridge-runtime.ts:466
  │               │   ├─ resolveWeixinPluginRoot() 检查依赖是否存在
  │               │   ├─ ensureStateDirs() 创建目录
  │               │   └─ writeJsonIfChanged(configPath, { gateway, channels })
  │               │                    写入 weixin-bridge.json
  │               │
  │               ├─ server = createHttpServer(handleRequest)
  │               ├─ listen(server, port)                       ← 启动 HTTP 监听
  │               │
  │               └─ startWeixinChannels({})                    ← weixin-bridge-runtime.ts:924
  │                   └─ 遍历所有已注册账号，对每个账号调用
  │                       startAccountMonitor(accountId)        ← 启动消息监听
  │
  ├─ [应用退出]
  │   app.on('will-quit', ...)
  │   └─ stopWeixinBridgeRuntime()                             ← weixin-bridge-runtime.ts:1115
  │       ├─ startPromise = null
  │       ├─ 遍历 monitors: controller.abort()
  │       ├─ monitors.clear()
  │       └─ server.close()
  │
  └─ [设置变更]
      registerAppIpcHandlers(...)
      └─ 当用户设置变更时重新调用 syncWeixinBridgeRuntime()
```

### 3.5 错误处理与重试机制

```
主循环错误处理 (monitorWeixinAccount):
  │
  ├─ getUpdates 失败 (网络/API 错误):
  │   consecutiveFailures++
  │   if (consecutiveFailures >= 3):
  │     sleep(BACKOFF_DELAY_MS = 30_000)     ← 退避 30 秒
  │     consecutiveFailures = 0              ← 重置计数器
  │   else:
  │     sleep(RETRY_DELAY_MS = 2_000)        ← 2 秒后重试
  │   continue
  │
  ├─ sendMessage 失败:
  │   logWarn → 继续循环，不影响整体
  │
  ├─ postToDeepSeekGuiWebhook 失败:
  │   logWarn → 继续循环，不影响整体
  │
  ├─ 致命错误 (signal.aborted):
  │   return ← 退出循环
  │
  └─ notifyStart/notifyStop 失败:
      try-catch 吞噬错误，best-effort

二维码轮询错误处理 (waitForWeixinLogin):
  ├─ pollQRStatus 超时 → 返回 { status: 'wait' } ← 继续轮询
  ├─ pollQRStatus 其他异常 → logWarn + 返回 { status: 'wait' } ← 继续轮询
  └─ 连续 8 分钟无确认 → return { connected: false, message: '登录超时' }

sendWeixinBridgeMessage 错误处理:
  ├─ 参数校验 → return { ok: false, message }
  ├─ 账号未配置 → return { ok: false, message }
  └─ sendMessageWeixin 异常 → logError + return { ok: false, message }
```

---

## 4. 函数引用关系图

### 4.1 weixin-bridge-runtime.ts 内部函数调用关系

```
weixin-bridge-runtime.ts (1129行)
│
├─ 工具函数
│   ├─ sleep(ms)                              ← 通用延时
│   ├─ resolveRpcUrl(port)                    ← 构建 bridge URL
│   ├─ randomWechatUin()                      ← 生成随机 UIN
│   ├─ generateMessageId()                    ← 生成消息 ID
│   ├─ readJsonFile(path)                     ← 读取 JSON 文件
│   ├─ writeJsonIfChanged(path, value)        ← 写 JSON 文件（有变化才写）
│   ├─ readJsonResponse(res)                  ← 解析 HTTP 响应 JSON
│   ├─ asRecord(value)                        ← 安全转为 Record
│   ├─ recordString(record, key)              ← 从 Record 提取字符串
│   ├─ isBlockedObjectKey(value)              ← 安全检查（__proto__ 等）
│   └─ contextTokenKey(accountId, userId)     ← 拼装 context token key
│
├─ 包信息
│   ├─ resolvePackagePath(name, subpath)      ← 解析 npm 包路径
│   ├─ resolveWeixinPluginRoot()              ← 定位 openclaw-weixin 根目录
│   └─ readWeixinPackageInfo()                ← 读取包信息 { version, appId }
│
├─ HTTP 客户端
│   ├─ buildClientVersion(version)            ← 版本号转 int
│   ├─ buildBaseInfo()                        ← { channel_version, bot_agent }
│   ├─ buildCommonHeaders()                   ← { iLink-App-Id, iLink-App-ClientVersion }
│   ├─ buildHeaders(token?)                   ← { Content-Type, AuthorizationType, X-WECHAT-UIN, ... }
│   ├─ apiGet(baseUrl, endpoint, timeoutMs, label)
│   ├─ apiPost(baseUrl, endpoint, body, { token, timeoutMs, label })
│   │
│   ├─ [微信 API 客户端]
│   │   ├─ fetchQRCode(botType)              → POST get_bot_qrcode
│   │   ├─ pollQRStatus(baseUrl, qrcode)     → GET get_qrcode_status
│   │   ├─ getUpdates(account, buf, timeout) → POST getupdates
│   │   ├─ sendMessageWeixin(params)         → POST sendmessage
│   │   ├─ notifyStart(account)              → POST notifystart
│   │   └─ notifyStop(account)               → POST notifystop
│
├─ 账号管理
│   ├─ stateRoot()                            → {userData}/weixin-bridge
│   ├─ weixinStateDir()                       → .../openclaw-weixin
│   ├─ accountsIndexPath()                    → .../accounts.json
│   ├─ accountsDir()                          → .../accounts
│   ├─ accountPath(id)                        → .../accounts/{id}.json
│   ├─ syncBufPath(id)                        → .../accounts/{id}.sync.json
│   ├─ contextTokensPath(id)                  → .../accounts/{id}.context-tokens.json
│   ├─ configPath()                           → .../weixin-bridge.json
│   ├─ legacyOpenClawConfigPath()             → .../openclaw.json
│   ├─ normalizeAccountId(value)              → 规范化 accountId
│   ├─ deriveRawAccountId(normalized)         → 逆向还原原始格式
│   │
│   ├─ ensureStateDirs()                      → mkdir 递归
│   ├─ listIndexedWeixinAccountIds()          → 读取 accounts.json 索引
│   ├─ registerWeixinAccountId(id)            → 注册到索引
│   ├─ unregisterWeixinAccountId(id)          → 从索引移除
│   ├─ readAccountFile(path)                  → 读取账号文件
│   ├─ loadLegacyToken()                      → 读取旧版格式 token
│   ├─ loadWeixinAccountData(id)              → 读取账号数据（含兼容降级）
│   ├─ saveWeixinAccount(id, update)          → 保存/更新账号
│   ├─ clearWeixinAccount(id)                 → 删除账号及关联文件
│   ├─ clearStaleAccountsForUserId(currentId, userId)
│   ├─ resolveWeixinAccount(id)               → 完整解析账号
│   ├─ readBridgeConfig()                     → 读取 bridge 配置（兼容旧版）
│   ├─ prepareBridgeState(port)               → 初始化 bridge 状态
│   ├─ isLoginFresh(login)                    → 检查登录是否新鲜（5min TTL）
│   ├─ purgeExpiredLogins()                   → 清理过期登录
│   ├─ localTokenList()                       → 获取本地已有 token 列表
│   │
│   ├─ contextTokenStore (Map)
│   │   ├─ persistContextTokens(accountId)    → 持久化 context tokens
│   │   ├─ restoreContextTokens(accountId)    → 恢复 context tokens
│   │   ├─ setContextToken(accountId, userId, token)
│   │   └─ getContextToken(accountId, userId)
│   │
│   ├─ loadSyncBuf(accountId)                 → 读取同步断点
│   └─ saveSyncBuf(accountId, buf)            → 保存同步断点
│
├─ 登录流程
│   ├─ startWeixinLogin(params)               → 生成二维码
│   └─ waitForWeixinLogin(params)             → 轮询等待登录完成
│
├─ 消息处理
│   ├─ textFromItemList(itemList)             → 提取文本（TEXT/VOICE）
│   ├─ buildWebhookMessage(message, accountId, text)
│   ├─ postToDeepSeekGuiWebhook(message, accountId)
│   └─ resolveRuntimeContext()                → 获取 webhook 配置
│
├─ 消息监视循环
│   ├─ monitorWeixinAccount(accountId, signal)  ← 核心长轮询
│   ├─ startAccountMonitor(accountId)           ← 启动 monitor
│   ├─ startWeixinChannels(params)              ← 启动所有/指定账号
│   └─ stopWeixinChannels(params)               ← 停止指定账号
│
├─ HTTP 服务器
│   ├─ resolveAvailableBridgePort()           → 找可用端口
│   ├─ isPortAvailable(port)                  → 探测端口
│   ├─ listen(server, port)                   → 启动监听
│   ├─ startBridgeServer()                    → 启动完整 bridge
│   ├─ fetchBridgeHealth(port)                → 健康检查 GET /health
│   ├─ readRequestBody(request)               → 读 HTTP body
│   ├─ writeJson(response, status, body)      → 写 JSON 响应
│   ├─ handleBridgeRequest(request, response) → 请求路由
│   └─ dispatchRpc(method, params)            → RPC 分发
│
├─ 导出 API
│   ├─ configureWeixinBridgeRuntimeContextProvider(provider)
│   ├─ ensureWeixinBridgeRpcUrl()              ← 确保 bridge 运行
│   ├─ sendWeixinBridgeMessage(options)        ← 发送消息
│   ├─ stopWeixinBridgeRuntime()               ← 停止 bridge
│   └─ weixinBridgeRuntimeInternals            ← 测试用内部接口
```

### 4.2 跨文件调用关系

```
index.ts (应用入口)
  ├─ → configureWeixinBridgeRuntimeContextProvider()     ← weixin-bridge-runtime.ts
  ├─ → configureManagedWeixinBridgeUrlResolver()         ← claw-platform-install.ts
  ├─ → ensureWeixinBridgeRpcUrl()                        ← weixin-bridge-runtime.ts
  ├─ → sendWeixinBridgeMessage()                         ← weixin-bridge-runtime.ts
  ├─ → stopWeixinBridgeRuntime()                         ← weixin-bridge-runtime.ts
  ├─ → startWeixinInstallQrcode()                        ← claw-platform-install.ts
  └─ → pollWeixinInstall()                               ← claw-platform-install.ts

register-app-ipc-handlers.ts (IPC 桥接)
  ├─ → startWeixinInstallQrcode()                        ← claw-platform-install.ts
  └─ → pollWeixinInstall()                               ← claw-platform-install.ts

claw-platform-install.ts (安装层)
  ├─ → DEFAULT_WEIXIN_BRIDGE_RPC_URL                     ← shared/app-settings.ts
  ├─ → requestWeixinBridge(method, params)                ← 内部函数，HTTP 调用 bridge
  │    └─ resolveWeixinBridgeUrl()                        ← 内部函数，URL 解析链
  ├─ → startWeixinInstallQrcode()                        ← 导出
  ├─ → pollWeixinInstall()                                ← 导出
  └─ → startWeixinBridgeChannel()                        ← 内部函数

ConnectPhoneView.tsx (渲染器)
  └─ → window.electronAPI.(ipcRenderer).invoke('claw:im-install:*')

SidebarClawDialog.tsx (渲染器)
  └─ → 同上
```

---

## 5. Bridge HTTP API 合约

### 5.1 JSON-RPC 2.0 接口

**端点**: `POST http://127.0.0.1:{port}/api/v1/admin/rpc`

**默认端口**: `18790`（自动扫描 18790~18809）

**请求格式**:
```json
{
  "jsonrpc": "2.0",
  "id": "uuid",
  "method": "method_name",
  "params": { ... }
}
```

**响应格式**:
```json
{
  "jsonrpc": "2.0",
  "id": "uuid",
  "ok": true,
  "result": { ... }
}
```
错误时:
```json
{
  "jsonrpc": "2.0",
  "id": null,
  "ok": false,
  "error": { "message": "error description" }
}
```

### 5.2 方法清单

| 方法 | 参数 | 返回值 | 说明 |
|------|------|--------|------|
| `web.login.start` | `{ accountId?, force?, botType?, timeoutMs? }` | `{ qrcode, qrUrl, qrDataUrl, sessionKey, message }` | 生成微信登录二维码 |
| `web.login.wait` | `{ accountId?, sessionKey?, timeoutMs? }` | `{ connected: bool, accountId?, alreadyConnected?, baseUrl?, userId?, message? }` | 等待扫码确认（最长 8min） |
| `channels.start` | `{ accountId?, channel? }` | `{ started: string[] }` | 启动指定账号的消息监听 |
| `channels.stop` | `{ accountId? }` | `{ stopped: string[] }` | 停止指定账号的消息监听 |
| `accounts.list` | `{}` | `{ accounts: string[] }` | 列出已保存的微信账号 ID |

### 5.3 健康检查

**端点**: `GET http://127.0.0.1:{port}/health`
**响应**: `{ "ok": true, "status": "live" }`

---

## 6. 微信 API 端点清单

| 微信 API 端点 | 方法 | 用途 | 超时 |
|--------------|------|------|------|
| `ilink/bot/get_bot_qrcode?bot_type=3` | POST | 获取登录二维码 | 15s |
| `ilink/bot/get_qrcode_status?qrcode=...` | GET | 查询二维码状态（长轮询） | 35s |
| `ilink/bot/getupdates` | POST | 获取新消息（长轮询） | 可变 (35s 默认) |
| `ilink/bot/sendmessage` | POST | 发送机器人消息 | 15s |
| `ilink/bot/msg/notifystart` | POST | 通知上线 | 10s |
| `ilink/bot/msg/notifystop` | POST | 通知下线 | 10s |

**Base URL**: `https://ilinkai.weixin.qq.com`（可通过登录重定向切换到 `https://{redirect_host}`）

**请求头**:
```
Content-Type: application/json
AuthorizationType: ilink_bot_token
X-WECHAT-UIN: {random_base64}
Authorization: Bearer {token}               ← 已登录时携带
iLink-App-Id: {ilink_appid}                 ← 从 openclaw-weixin package.json 读取
iLink-App-ClientVersion: {version_int}      ← version 编码为 int
```

---

## 7. 数据持久化

### 7.1 目录结构

```
{userData}/weixin-bridge/
├── weixin-bridge.json                        # bridge 配置（gateway 模式、channels）
├── openclaw.json                             # 旧版 OpenClaw 配置（兼容读取）
│
└── openclaw-weixin/
    ├── accounts.json                         # 账号索引: ["id1", "id2", ...]
    │
    ├── accounts/
    │   ├── {normalizedAccountId}.json        # 账号数据
    │   │   { "token": "...", "savedAt": "ISO", "baseUrl": "...", "userId": "..." }
    │   │
    │   ├── {normalizedAccountId}.sync.json   # 消息同步断点
    │   │   { "get_updates_buf": "..." }
    │   │
    │   └── {normalizedAccountId}.context-tokens.json  # 用户上下文 token
    │       { "userId1": "token1", "userId2": "token2" }
    │
    └── (旧版) credentials/openclaw-weixin/credentials.json
        { "token": "..." }
```

### 7.2 后端文件路径函数

| 函数 | 对应路径 |
|------|---------|
| `stateRoot()` | `{userData}/weixin-bridge/` |
| `weixinStateDir()` | `{userData}/weixin-bridge/openclaw-weixin/` |
| `accountsIndexPath()` | `.../accounts.json` |
| `accountPath(id)` | `.../accounts/{id}.json` |
| `syncBufPath(id)` | `.../accounts/{id}.sync.json` |
| `contextTokensPath(id)` | `.../accounts/{id}.context-tokens.json` |
| `configPath()` | `.../weixin-bridge.json` |
| `legacyOpenClawConfigPath()` | `.../openclaw.json` |

### 7.3 内存状态变量

| 变量 | 类型 | 用途 |
|------|------|------|
| `server` | `HttpServer \| null` | bridge HTTP 服务器实例 |
| `startPromise` | `Promise<string> \| null` | 启动单例保护 |
| `runtimeContextProvider` | `(() => Promise<Context>) \| null` | webhook 配置提供者回调 |
| `activeBridgePort` | `number` | 当前使用的端口 |
| `packageInfoCache` | `WeixinPackageInfo \| null` | openclaw-weixin 包信息缓存 |
| `activeLogins` | `Map<string, WeixinLoginSession>` | 登录会话（qrcode + 状态） |
| `contextTokenStore` | `Map<string, string>` | 用户上下文 token（key = `accountId:userId`） |
| `monitors` | `Map<string, WeixinMonitor>` | 活跃消息监听器（含 AbortController） |

---

## 8. 关键设计细节

### 8.1 AccountId 规范化

```
输入:             normalizeAccountId()  →  输出:
"b0f5860fdecb@im.bot"                  "b0f5860fdecb-im-bot"
"ABC@IM.WECHAT"                        "abc-im-wechat"
""                                     "default"
"__proto__"                            "default"    ← 安全过滤

逆向:
deriveRawAccountId("xxx-im-bot")       → "xxx@im.bot"
deriveRawAccountId("xxx-im-wechat")    → "xxx@im.wechat"
```

设计目的：将微信返回的 `xxx@im.bot` 格式转为安全的文件系统名称，同时支持兼容读取原始格式的账号文件。

### 8.2 双路径架构

微信 API 调用有两条路径：

1. **内部直接调用** (`weixin-bridge-runtime.ts`)：Electron 主进程内的代码直接调用函数，不走 HTTP
2. **外部 HTTP 调用** (`claw-platform-install.ts`)：通过 `requestWeixinBridge()` → `fetch(bridgeUrl)` 走 JSON-RPC

设计原因：
- 允许外部进程（如 OpenClaw）复用同一个 bridge 服务
- Electron 主进程内可以直接调用，避免 HTTP 开销
- Bridge HTTP 服务器是单一入口，统一管理并发和状态

### 8.3 消息长轮询机制

- 不使用固定间隔的轮询，使用微信服务器的 `longpolling_timeout_ms` 动态控制
- 默认 35s 长轮询，服务器有新消息时立即返回，无消息时挂起直到超时
- `get_updates_buf` 是同步断点，类似 cursor，保证消息不丢不重

### 8.4 Context Token 管理

- 微信每条消息可能携带 `context_token`，用于维护对话上下文
- token 按 `accountId:userId` 维度存储，持久化到文件
- 发送回复时自动带入对应的 context token
- 应用重启后从文件恢复

### 8.5 连续失败退避

```
0 次失败 → 2s 延时
1 次失败 → 2s 延时
2 次失败 → 2s 延时
3 次失败 → 30s 延时 + 重置计数器
```

### 8.6 兼容性

- `readBridgeConfig()` 先读新格式 `weixin-bridge.json`，不存在则读旧版 `openclaw.json`
- `loadWeixinAccountData()` 按优先级降级：新格式 → 原始格式 → 旧版 credentials
- `localTokenList()` 读取已有 token 发送给微信，加速已绑定账号的重新连接
- `isLoginFresh()` 5 分钟 TTL，过期自动清理
- 登录状态机处理 `scaned_but_redirect` 动态切换 API base URL

### 8.7 Monitor 生命周期

```
startAccountMonitor(id) → 创建 AbortController → monitorWeixinAccount()
                               ↓
                         长轮询循环
                               ↓
                    signal.aborted? → notifyStop → finally: monitors.delete
                               ↓
                    stopWeixinChannels({ accountId }) → controller.abort()

跨应用重启: 旧 monitor 无法被外部感知，
           startBridgeServer() → startWeixinChannels({}) → 重新创建全部 monitor
           旧 HTTP 服务器关闭后，新服务器用不同端口启动
```

---

## 9. 依赖组件

### 9.1 核心依赖

| 依赖 | 用途 |
|------|------|
| `@tencent-weixin/openclaw-weixin` | **必需**。腾讯微信开放平台的 Node.js SDK，提供 appId 和 version |
| Electron `app.getPath('userData')` | 获取数据目录路径 |
| Node.js `http.createServer` | 内置 HTTP 服务器 |
| Node.js `net.createServer` | 端口可用性探测 |
| Node.js `fetch` (全局) | HTTP 客户端调用微信 API |
| Node.js `crypto.randomUUID` | 生成唯一 ID |

### 9.2 openclaw-weixin package.json 必须提供的字段

```json
{
  "version": "0.x.x",       → buildClientVersion() + buildBaseInfo().channel_version
  "ilink_appid": "..."      → buildCommonHeaders()['iLink-App-Id']
}
```

如果该包缺失，bridge 启动时报错：
> "Built-in WeChat login component is missing. Reinstall DeepSeek GUI or rebuild with @tencent-weixin/openclaw-weixin bundled."

### 9.3 供应商 shim 位置

```
vendor/openclaw-shim/  ← 项目自带的 openclaw-weixin 替代品
```

---

> 本文档由代码自动分析生成，完整覆盖了 DeepSeek-GUI 项目中微信接入功能的所有代码路径、函数调用关系和设计决策。
