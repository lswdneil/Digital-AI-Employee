# Employee #1 记忆方案设计 v2

**日期**: 2026-06-02
**状态**: Draft
**参考**: aioncore (SQLite)、Pi SDK SessionManager (JSONL)、Employee1 当前实现

---

## 1. 设计原则

| 原则 | 来源 | 说明 |
|------|------|------|
| **单一数据源** | aioncore | 数据只存在一个地方，不存在同步问题 |
| **树形结构** | Pi SDK | 支持分支、分叉、恢复、压缩 |
| **可搜索** | aioncore | 对话和消息可以全文搜索 |
| **Crash safe** | aioncore | 写入有事务保护，不丢数据 |
| **自定义扩展** | Pi SDK | 插件可以在 session 中存储自己的数据 |
| **可审计** | Pi SDK | JSONL 格式可读，每行一个 entry |

---

## 2. 架构：混合存储

```
                  ┌─────────────────────────────────┐
                  │        Employee1 Server          │
                  │                                  │
                  │  /api/sessions/*  (列表/搜索/CRUD) │
                  │  /api/conversations/* (对话流程)   │
                  └──────────┬──────────────────────┘
                             │
              ┌──────────────┴──────────────┐
              │                              │
     ┌────────▼────────┐           ┌─────────▼─────────┐
     │  SQLite (索引)    │           │  JSONL (数据)      │
     │                   │           │                    │
     │  sessions 表      │           │  ~/.pi/agent/      │
     │   ├─ id (PK)      │           │  sessions/         │
     │   ├─ name         │           │  └── <encoded-cwd>/│
     │   ├─ cwd          │           │      └── *.jsonl   │
     │   ├─ created_at   │           │                    │
     │   ├─ updated_at   │           │  (Pi SDK           │
     │   ├─ message_count│           │   SessionManager    │
     │   ├─ first_message│           │   管理写入)         │
     │   └─ jsonl_path   │           │                    │
     │                   │           │  Entry 类型:        │
     │  conversation_    │           │  ├─ message         │
     │  messages 表      │           │  ├─ model_change    │
     │   ├─ id (PK)      │           │  ├─ compaction      │
     │   ├─ session_id   │           │  ├─ branch_summary  │
     │   ├─ role         │           │  ├─ custom          │
     │   ├─ content      │           │  ├─ thinking_level  │
     │   └─ created_at   │           │  └─ session_info    │
     │                   │           │                    │
     │  (aioncore SQLite │           │  (Pi SDK 管理)      │
     │   schema 复用)    │           │                    │
     └──────────────────┘           └────────────────────┘
```

### 数据流

```
对话创建:
  POST /api/conversations
    → 创建 Pi SDK SessionManager (JSONL 文件写入 header)
    → INSERT INTO sessions (id, name, cwd, jsonl_path, ...)  ← SQLite 索引

发送消息:
  POST /api/conversations/:id/messages
    → SessionManager.appendMessage() → JSONL 追加写入
    → UPDATE sessions SET message_count = message_count + 1, updated_at = NOW()

搜索:
  GET /api/sessions?search=keyword
    → SELECT * FROM sessions WHERE name LIKE '%keyword%' OR first_message LIKE '%keyword%'
    → 快速 SQL 查询，不需要扫描所有 JSONL 文件

对话列表:
  GET /api/conversations
    → SELECT * FROM sessions ORDER BY updated_at DESC LIMIT 50
    → 毫秒级响应（不需要读 JSONL 文件头）

全文本搜索:
  GET /api/messages/search?keyword=xxx
    → SELECT * FROM conversation_messages WHERE content LIKE '%keyword%'
    → 跨所有对话快速搜索

会话恢复:
  POST /api/sessions/:id/resume
    → 从 SQLite 查到 jsonl_path
    → SessionManager.open(jsonl_path)
    → buildSessionContext() → 返回消息列表给前端
```

---

## 3. 相比纯 SessionManager 方案的优势

| 场景 | 纯 JSONL (原方案) | JSONL + SQLite (新方案) |
|------|------------------|----------------------|
| **对话列表** | `SessionManager.listAll()` 扫描所有 JSONL 文件头 → 慢 | `SELECT * FROM sessions ORDER BY updated_at` → 快 |
| **搜索** | 扫描所有 JSONL 文件内容 → 极慢 | `SELECT * FROM sessions WHERE name LIKE ?` → 快 |
| **全文搜索** | 每文件逐行读取匹配 → 极慢 | SQLite FTS 全文索引 → 毫秒级 |
| **Crash safety** | 追加写 + header 校验，可能丢最后一条 | SQLite WAL 事务 + JSONL 追加写双重保护 |
| **数据一致性** | JSONL 是唯一源，无同步问题 | JSONL 为主 + SQLite 为索引，以 JSONL 为准定期重建索引 |
| **复杂查询** | 需自定义过滤逻辑 | SQL 任意查询 |
| **审计/调试** | JSONL 文件可直接 cat 查看 | JSONL 文件可读 + SQLite 可查 |

### 索引重建机制

SQLite 是 JSONL 的**只读缓存索引**，不是数据源。如果 SQLite 损坏或不同步：

```
GET /api/sessions?rebuild=true
  → 扫描所有 JSONL 文件
  → 重建 SQLite sessions 表
  → 返回最新列表
```

或者在启动时自动重建：
```
Server startup:
  scan ~/.pi/agent/sessions/*/*.jsonl
  UPSERT INTO sessions (id, name, cwd, message_count, ...)
  DELETE FROM sessions WHERE jsonl_path NOT IN (扫描到的文件)
```

---

## 4. 与旧方案的对比

| 对比项 | 旧方案 (U1-U6) | 新方案 (混合) |
|--------|--------------|-------------|
| **数据源** | 纯 JSONL (SessionManager) | JSONL (主) + SQLite (索引) |
| **对话列表** | `SessionManager.listAll()` JSONL 扫描 | SQLite 查询 + 可选重建 |
| **搜索** | 不支持（需自己实现） | ✅ SQL LIKE / FTS |
| **复杂性** | 低（无额外数据库） | 中（需要维护索引同步） |
| **性能** | 列表随 session 数线性下降 | ✅ SQLite 索引查询恒定快 |
| **Crash safe** | JSONL 追加写 | ✅ SQLite WAL + JSONL 双重 |
| **前端改动** | 新 UI 组件 | 可复用一个ioncore 已有 UI |
| **与 Pi SDK 的兼容** | 完全使用 `SessionManager` 所有能力 | 使用 `SessionManager` 写，SQLite 读 |
| **迁移成本** | 中（删 .meta.json + 加 API） | 中高（加 SQLite 表 + 同步逻辑） |

---

## 5. 推荐：折中方案

**不引入 SQLite**，而是充分利用 Pi SDK SessionManager 已有的能力，加上少量自建索引来解决查询性能问题：

```
SessionManager JSONL (主):
  ├── 所有消息
  ├── 所有元数据 (session_info entry)
  ├── compaction 摘要
  └── 自定义 entry

内存索引 (辅助，启动时重建):
  ├── Map<sessionId, SessionInfo>  ← 启动时 scan 所有 JSONL 文件头
  └── `GET /api/sessions` → 从内存 Map 返回
```

这样避免了 SQLite 的额外复杂性，同时通过**启动时扫描一次**（而不是每次请求都扫描）来保证列表查询的性能。`SessionManager.listAll()` 本身有并发限制和缓存，加上内存索引后可以毫秒级返回。

### 实现步骤

| 步骤 | 内容 | 工作量 |
|------|------|--------|
| **S1** | 删 `.meta.json`，用 `session_info` entry + `getSessionName()` | 3h |
| **S2** | 启动时 `SessionManager.listAll()` → 构建内存 `Map<id, SessionInfo>` | 2h |
| **S3** | `GET /api/sessions` → 从内存 Map 返回（分页+搜索） | 2h |
| **S4** | `GET /api/sessions/:id` → 单条查询 | 1h |
| **S5** | `DELETE /api/sessions/:id` → 删 JSONL 文件 | 1h |
| **S6** | `POST /api/sessions/:id/resume` → `SessionManager.open()` + 返回 | 2h |
| **S7** | 前端 Session 列表 UI | 4h |
| **总计** | | **15h** |

这个方案结合了：
- **aioncore 的查询性能**（内存索引代替 SQLite）
- **Pi SDK 的树形结构和 JSONL 可靠性**
- **避免了 SQLite 的额外运维成本**（无数据库迁移、无同步问题）
