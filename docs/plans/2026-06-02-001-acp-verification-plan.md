# Step 1 验证 — ACP 通信闭环

> 目标：验证 Employee #1 能否通过 ACP 协议给外部 CLI Agent（OpenCode/OpenClaw/Hermes）下发任务并收回完整结果。

## 验证路径

```
1号员工 (Employee1AgentService)
  │
  ├─ POST /api/agents/custom → 注册 CLI agent（如已检测到则跳过）
  │
  ├─ POST /api/conversations → 创建 ACP 会话
  │   └─ type: 'acp', extra: { backend: 'opencode' }
  │
  ├─ POST /api/conversations/:id/messages → 下发任务
  │   └─ input: "创建一个 Express Hello World 服务"
  │
  ├─ WS responseStream → 监听流式结果
  │   └─ message.stream / turn.completed 事件
  │
  └─ 验证：
      ├─ msg_id 存在且非空 ✅
      ├─ WS 收到至少一条 message.stream 事件 ✅
      └─ 最终结果包含预期代码内容 ✅
```

## 前置条件

- OpenCode / OpenClaw / Hermes 已安装并可通过 PATH 调用
- 各 CLI agent 已配置好 LLM
- 1号员工服务端运行中

## 测试脚本

```bash
cd src/AionUi
npx tsx tests/employee1-acp-verification.ts
```

## 成功标准

1. ACP 会话创建成功 → 返回有效的 conversation_id
2. 消息发送成功 → 返回有效的 msg_id
3. WebSocket 在合理时间内（< 30s）收到 responseStream 事件
4. 结果包含预期的代码内容
5. 任意步骤失败时，有清晰的错误信息和 fallback

## 失败处理

| 失败场景 | 预期行为 |
|---------|---------|
| CLI agent 未安装 | 跳过该 agent，报告不可用 |
| ACP 会话创建超时（10s） | 重试 1 次，仍失败则跳过 |
| WS 消息超时（60s） | 超时断开，报告部分结果 |
| agent 返回错误 | 记录错误信息，继续测试其他 agent |
