# Agent Architecture Decisions — Pending

## 问题
当前 MessageBus 纯文件实现有 8 个问题（磁盘 I/O、读-删竞态、无 ACK、无超时、无背压、全量遍历、持久化不一致、无批量）。

learn-claude-code 证明了在桌面端本地场景下，**纯 JSONL + 线程轮询就够用了**——不需要内存队列、ACK、超时等复杂机制。

## 关键洞察
问题不在通讯方式，在 Agent 架构。Agent 必须是"活的"（独立线程 + 主动轮询），而不是"被动的"（等人调用 execute）。

## 待决策事项
1. MessageBus 是否从多文件重构为 JSONL append-only？
2. SubAgentSession 是否改为独立线程 + 主动轮询模式？
3. 是否需要加内存队列层，还是纯文件 + 线程轮询就够？
MessageBus 重构 — 已完成 (2026-05-31)

### 旧方案（已替换）

- 每消息一个 JSON 文件
- 每次 send() = 1 次 writeFile
- 每次 read() = readdir + N 次 readFile + N 次 unlink
- 无订阅机制，全靠轮询

### 新方案

内存队列（主力）：
- 每收件人一个 MemoryQueue
- send() → 推入队列（μs 级）
- read() → 从队列 drain
- waitForMessage() → 阻塞等待，可设超时
- subscribe() → 新消息自动通知

JSONL 持久化（崩溃恢复）：
- 每收件人一个 inbox/{name}.jsonl
- send() 异步 append
- read() 恢复孤立条目
- readBySender() 只 drain 匹配发送者的消息

### 待办：验证大规模场景下的性能表现
