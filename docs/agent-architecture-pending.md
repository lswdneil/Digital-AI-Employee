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
