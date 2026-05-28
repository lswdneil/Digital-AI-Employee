# 09 — ECC 兼容性评估与可吸收资产报告

**版本**: 0.1.0  
**引用**: PRD.md → docs/09-ecc-evaluation.md  
**评估对象**: [Everything Claude Code (ECC)](https://github.com/affaan-m/ecc) v2.0.0-rc.1  
**来源路径**: `C:\Users\wd_al\work\github.important.download\ECC\`  
**评估日期**: 2026-05-28  
**目标**: 分析 ECC 产物的哪部分可以直接集成到 OPC Employee #1，哪部分仅作参考

---

## 目录

1. [ECC 项目概况](#1-ecc-项目概况)
2. [核心对比：ECC vs OPC 定位差异](#2-核心对比ecc-vs-opc-定位差异)
3. [高价值吸收点](#3-高价值吸收点)
   - 3.1 MCP Server 配置集（可立即复制）  
   - 3.2 Skill 生态设计（Phase 3 技能系统参考）  
   - 3.3 Hook 系统架构（事件驱动自动化参考）  
   - 3.4 Agent 定义规范（CrewEngine 角色元数据）
4. [中等价值参考点](#4-中等价值参考点)
   - 4.1 ECC 2.0 Rust Session Store
   - 4.2 AgentShield 安全规则库
   - 4.3 Harness Optimizer 成本调优策略
5. [交叉引用：OPC Phase 映射表](#5-交叉引用opc-phase-映射表)
6. [行动清单](#6-行动清单)

---

## 1. ECC 项目概况

ECC 是一个 **ACME（Agent Capability Modularity Ecosystem）** 插件，为 Claude Code / Codex / Cursor / Gemini / Zed 等 AI 编码 harness 提供增强配置。它不是独立应用，而是一套挂载到 harness 上的**配置层**。

### 关键数字

| 维度 | 数量 | 说明 |
|------|------|------|
| 专用 agent | 61 个 | planner, code-reviewer, tdd-guide, rust-reviewer 等 |
| 领域 skill | 246 个 | 从 agent-harness-construction 到 x-api |
| slash 命令 | 76 个 | /plan, /tdd, /code-review, /build-fix 等 |
| Hook 规则 | 50 KB hooks.json | 14+ 钩子，涵盖 6 种事件类型 |
| MCP 配置 | 14+ server | Jira, GitHub, Supabase, Firecrawl, Playwright 等 |
| 语言规则 | 12 种 | TypeScript/Rust/Python/Go/Kotlin 全栈 |
| AgentShield | 102 规则 / 1282 测试 | 安全漏洞扫描 |
| 测试总数 | 997 个 | 工具函数 + hook + 集成 |
| ECC 2.0 alpha | Rust 版 | session store + daemon + TUI |

### 目录结构

```
ECC/
├── agents/            # 61 个 agent 定义（YAML frontmatter + markdown body）
├── skills/            # 246 个 workflow skill
├── commands/          # 76 个 slash 命令（legacy 兼容）
├── hooks/             # 事件驱动钩子系统 + hooks.json
│   ├── hooks.json         # 50KB 主钩子配置
│   └── memory-persistence/ # 记忆持久化 hook 契约
├── rules/             # 语言规则集（12 种语言）
├── scripts/           # Node.js 工具脚本
├── mcp-configs/       # MCP server 配置清单
│   └── mcp-servers.json   # 14+ server 配置
├── ecc2/              # Rust alpha 版（session store, daemon, TUI）
├── config/            # 跨 harness 适配配置
├── integrations/      # 第三方 harness 集成
├── plugins/           # Claude Code 插件兼容层
├── agent.yaml         # gitagent 导出清单（主目录）
├── AGENTS.md          # 代理使用指南
├── CLAUDE.md          # Claude Code 项目配置
└── evals/             # 评估报告目录
```

### 核心设计哲学

1. **Agent-First** — 复杂任务委托给 agent，而不是手工执行
2. **Test-Driven** — 先测试再实现，覆盖率 80%+
3. **Security-First** — 每次提交前安全检查
4. **Immutability** — 不可变对象，不修改原数据
5. **Plan Before Execute** — 复杂功能先规划

---

## 2. 核心对比：ECC vs OPC 定位差异

这是最重要的理解——两者不是竞品。

```
ECC 生态位：
  Claude Code / Codex / Cursor ...（harness 层）
    └── ECC（增强配置层）
          ├── agent 定义 → 委托给不同 LLM
          ├── skill 模板 → 领域知识注入
          ├── hooks     → 事件驱动自动化
          └── rules     → 编码规则

OPC 生态位：
  Desktop App (Electron) + Pi SDK（独立运行）
    ├── 自己是 harness（AgentSession + AgentLoop）
    ├── 自己有 UI（React Renderer）
    ├── 自己有渠道（Telegram / Lark / WebSocket）
    └── 多 Agent 通过 CrewEngine 组织
```

| 维度 | ECC | OPC Employee #1 |
|------|-----|-----------------|
| 运行方式 | 挂载在已有 harness 上 | 独立 Electron 进程 |
| 用户 | AI 开发者 | 创业者 / 业务人员 |
| Agent 来源 | 外部 LLM API | 内嵌 Pi SDK |
| 界面 | 终端 | Electron GUI + 渠道 |
| 多 Agent | Claude Code 子进程 | CrewEngine 协调 |
| 技能系统 | prompt 模板（不可执行） | 可加载的技能模块 |
| 持久化 | Claude Code 的记忆文件 | SQLite 存储 |

### 这意味着什么

**ECC 的大部分代码不能直接复制到 OPC 中运行**，但 ECC 经过 170+ 贡献者实战验证的**设计模式**和**配置资产**，可以直接指导 OPC 的架构决策，省去大量试错成本。

---

## 3. 高价值吸收点

### 3.1 MCP Server 配置集 —— 可立即复制

ECC 的 `mcp-configs/mcp-servers.json` 包含了 14+ 个生产可用的 MCP server 配置。

**当前状态**: OPC 的 MCPClient（`src/evolution/mcp-client.ts`）需要 MCP 配置源

**建议操作**: 将 ECC 的 MCP 集作为 OPC 的内置默认配置。

**ECC 配置示例**:
```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": {
        "GITHUB_PERSONAL_ACCESS_TOKEN": "YOUR_GITHUB_PAT_HERE"
      },
      "description": "GitHub operations - PRs, issues, repos"
    },
    "memory": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-memory"],
      "description": "Persistent memory across sessions"
    },
    "firecrawl": {
      "command": "npx",
      "args": ["-y", "firecrawl-mcp"],
      "description": "Web scraping and crawling"
    }
  }
}
```

**完整列表**: 见 ECC 源文件 `mcp-configs/mcp-servers.json`（186 行，14+ server）

**收益**: OPC 用户开箱即用 GitHub / Firecrawl / Supabase / Playwright 等外部工具

**开销**: 每个 MCP server 依赖需用户在环境中安装（npx 自动处理）

---

### 3.2 Skill 生态设计 —— Phase 3 技能系统参考

OPC Phase 3 的 SkillRegistry 目前只是一个概念。ECC 的 246 个 skill 提供了经过实战检验的格式基线。

**ECC Skill 约定**:

```yaml
---
name: agent-harness-construction        # 唯一标识符，kebab-case
description: >                           # 一句话说明何时使用
  Design and optimize AI agent action spaces...
origin: ECC                              # 来源标识
---
```

**格式要点**:
- 文件名 `skills/<category>/SKILL.md`
- YAML frontmatter 描述元数据
- body 分节: When to Use / Core Model / How It Works / Examples / Verification Checklist
- 可引用 `references/` 目录下的子文档

**对 OPC 的适配建议**:

OPC 的 SkillRegistry 需要支持两种加载模式：

1. **静态 skill**（如 ECC 的 markdown-only）—— 加载后注入 agent 的 system prompt
2. **可执行 skill**（ECC 支持的 TypeScript skill）—— 加载后注册为 tool/handler

**推荐的 OPC skill 格式**（融合 ECC 和 Hermes Agent）:

```typescript
interface SkillManifest {
  name: string;
  description: string;
  version: string;
  type: 'prompt' | 'hook' | 'tool' | 'workflow';
  triggers?: string[];           // 触发条件
  dependencies?: SkillRef[];     // 依赖技能
  hooks?: HookSpec[];            // 生命周期钩子
}

interface SkillInstance {
  manifest: SkillManifest;
  load(): Promise<void>;         // 激活时调用
  unload(): Promise<void>;       // 卸载时调用
}
```

**可以从 ECC 直接导入 OPC 的 10 个 skill**（与制造/AI 最相关）:

| Skill | ECC 路径 | 用途 |
|-------|---------|------|
| security-review | skills/security-review/SKILL.md | 操作前安全检查 |
| deployment-patterns | skills/deployment-patterns/SKILL.md | 部署验证 |
| database-migrations | skills/database-migrations/SKILL.md | 数据库变更 |
| error-handling | skills/error-handling/SKILL.md | 错误恢复模式 |
| postgres-patterns | skills/postgres-patterns/SKILL.md | SQL 优化 |
| docker-patterns | skills/docker-patterns/SKILL.md | 容器操作 |
| frontend-patterns | skills/frontend-patterns/SKILL.md | UI 开发 |
| api-design | skills/api-design/SKILL.md | API 规范 |
| authentication-patterns | skills/authentication-patterns/SKILL.md | 认证安全 |
| testing-patterns | skills/testing-patterns/SKILL.md | 测试规范 |

---

### 3.3 Hook 系统架构 —— 事件驱动自动化参考

ECC 的 hooks 系统是它最成熟的部分。在 Claude Code 的 hook 机制上构建了 6 种事件类型的 14+ 个钩子。

**Hook 执行模型**:

```
用户请求 → Claude 选择工具 → PreToolUse(hook) → 工具执行 → PostToolUse(hook) → 回复 → Stop(hook)
                                                                                           ↓
                                                                                    SessionEnd(hook)
SessionStart(hook)
```

**ECC Hook 类型矩阵**:

| 事件 | 典型用途 | 对 OPC 的映射 |
|------|---------|-------------|
| PreToolUse | 安全检查、Dev server 阻塞、git push 提醒 | OPC AgentLoop 的 tool_exec hook |
| PostToolUse | PR 日志、build 分析、质量门禁 | OPC AgentLoop 的 tool_result hook |
| Stop | console.log 审计、持久化、成本统计 | OPC AgentLoop 的 turn_end event |
| SessionStart | 恢复上下文、包管理器检测 | OPC AgentSession 的 init hook |
| SessionEnd | 清理、会话摘要 | OPC AgentSession 的 destroy hook |
| PreCompact | 保存关键状态 | OPC 上下文压缩前触发 |

**对 OPC 的适配建议**:

OPC 的 Agent Core 已定义了 29 种 Extension Events。hooks 层应位于 Extension Events 上方，作为**业务逻辑级别的钩子**：

```
AgentLoop (reason → tool → result)
  ↓ Extension Events (29 种原始事件)
  ↓ Hook System (业务规则 + 匹配器)
  ↓ Core Engine
```

OCP 中 Hook 的三类实现方式应学自 ECC：

| 模式 | ECC 方式 | OPC 适配 |
|------|---------|---------|
| **阻塞** | exit code 2 | Promise reject + 错误提示 |
| **警告** | stderr 输出 | AgentMessage.warning |
| **异步** | PM2 后台进程 | BackgroundTask + EventStream |

---

### 3.4 Agent 定义规范 —— CrewEngine 角色元数据参考

ECC 的 61 个 agent 使用简洁的 YAML frontmatter 格式。OPC 的 CrewEngine 需要类似的 role 定义。

**ECC agent 标准格式**:
```yaml
---
name: code-reviewer
description: |
  Expert code review specialist. Proactively reviews code for quality,
  security, and maintainability. Use after writing or modifying code.
tools: ["Read", "Grep", "Glob", "Bash"]
model: sonnet
---
```

**建议 OPC CrewEngine 的 Agent role 定义**:

```typescript
interface AgentRole {
  name: string;                    // 角色名
  description: string;             // 角色描述
  systemPrompt?: string;           // 自定义系统提示（可选）
  tools?: string[];                // 允许的工具列表
  model?: ModelConfig;             // 模型覆盖（可选，默认继承 crew model）
  maxTurns?: number;               // 最大轮次
  approval?: boolean;              // 是否需要人工审批
  contextFilter?: ContextRule[];   // 上下文可见性规则
}
```

ECC 定义了 agent 的 `tools` 字段在 frontmatter 中，但实际 agent 内容是 markdown prompt。**OPC 应将 agent 定义为 TypeScript 模块**，允许更丰富的编程能力：

```typescript
// src/orchestration/agents/code-reviewer.ts
import { defineAgent } from '../agent-definition';

export default defineAgent({
  name: 'code-reviewer',
  description: 'Code quality and security reviewer',
  tools: ['read', 'grep', 'glob', 'bash'],
  model: { provider: 'anthropic', model: 'sonnet' },
  async preProcess(task: Task): Promise<Task> {
    // ECC 的 pre-commit 检查逻辑参考
    return task;
  },
  async postProcess(result: TaskResult): Promise<TaskResult> {
    // ECC 的 quality-gate 逻辑参考
    return result;
  },
});
```

---

## 4. 中等价值参考点

### 4.1 ECC 2.0 Rust Session Store

ECC 2.0 alpha（目录 `ecc2/`）用 Rust 实现了：

```rust
// 关键模块
src/
├── main.rs                 # CLI entry
├── session/                # SQLite-backed session store
├── worktree/               # Git worktree management
├── tui/                    # Terminal dashboard
├── observability/          # Metrics + risk scoring
├── notifications.rs        # Desktop notifications
└── config/                 # Configuration
```

**对 OPC 的价值**: OPC 未来如果从 Electron 迁移到 Tauri（Rust native），ECC 2.0 的 session store 设计（SQLite schema、session lifecycle、daemon 模式）可以作为直接参考。

**ECC 2.0 session lifecycle**:
```
session create → session start → session run → session pause/resume → session stop → session archive
```

这与 OPC 的 AgentSession 生命周期类似，但更强调**多 session 可见性**和**worktree 管理**。

**注意**: ECC 2.0 标注为 alpha 质量，**不要在生产中直接依赖**。

### 4.2 AgentShield 安全规则库

ECC 的 `ecc-agentshield` 包包含：
- 102 条安全检测规则
- 1282 个测试用例
- 规则分类：secret-leak / injection / xss / auth / crypto / deprecation / permission

**对 OPC 的价值**:
- 可作为 OPC 的 `security-reviewer` agent 的知识库
- 规则库为 Node.js 包，直接集成到 Electron 进程中可行但较重量
- 更适合拆解规则到 OPC 的 `@security` skill 中，作为判断依据

### 4.3 Harness Optimizer 成本调优策略

ECC 的 `harness-optimizer` agent 关注：
- 模型路由优化（复杂任务用 opus，简单任务用 sonnet/haiku）
- 上下文预算管理（避免最后 20% 窗口）
- Token 成本追踪

**对 OPC 的价值**: OPC 的 Provider Pool 和 PerformanceMonitor 可以参考其成本路由策略。

---

## 5. 交叉引用：OPC Phase 映射表

| OPC Phase | 功能 | ECC 可吸收资产 | 吸收方式 | 难度 |
|-----------|------|---------------|---------|------|
| P0 基础 | AgentLoop + 工具 | hooks 质量门禁设计 | 架构参考 | 低 |
| P1 平台 | Provider Pool | harness-optimizer 成本路由 | 策略参考 | 低 |
| P1 平台 | 渠道接入 | — | 无（ECC 无渠道层） | — |
| P2 编排 | CrewEngine | 61 个 agent 定义格式 | 元数据格式参考 | 中 |
| P2 编排 | FlowEngine | autonomous-loops skill | 设计模式参考 | 中 |
| P3 进化 | SkillRegistry | 246 个 skill 生态 | 格式约定 + 直接导入 | 高 |
| P3 进化 | MCPClient | mcp-configs/mcp-servers.json | 直接复制 | 低 |
| P3 进化 | PerformanceMonitor | harness-optimizer 指标 | 指标设计参考 | 低 |
| P3 进化 | ExperienceDB | ECC memory-persistence hook | 持久化策略参考 | 中 |
| — | 安全审计 | AgentShield 102 规则 | 拆解为 skill | 高 |

---

## 6. 行动清单

### [P0] 可立即执行（< 30 分钟）

- [ ] 将 ECC 的 MCP server 配置集复制为 OPC 的内置默认配置
  - 源: `ECC/mcp-configs/mcp-servers.json`
  - 目标: `src/evolution/mcp-servers.default.json`
  - 说明: MCPClient 在用户无自定义配置时加载此默认集

### [P1] 短期内可参考（开发 CypressEngine 或 SkillRegistry 时）

- [ ] 阅读 ECC 3-5 个代表性 skill，设计 OPC skill 格式
  - 推荐 skill: `security-review`, `deployment-patterns`, `agent-harness-construction`, `continuous-agent-loop`, `database-migrations`
  - 输出: OPC 的 `SkillManifest` TypeScript 类型定义
- [ ] 阅读 ECC 的 agent frontmatter 格式，设计 OPC 的 `AgentRole` 类型
  - 源: `ECC/agents/planner.md`, `code-reviewer.md`
  - 输出: OPC 的 `orchestration/agent-role.ts`

### [P2] 中期参考（进入 ECC 2.0 alpha 成熟后）

- [ ] 关注 ECC 2.0 的 Rust session store 设计（当从 Electron 向 Tauri 迁移时）
- [ ] 评估 AgentShield 规则库是否拆解为 OPC 的内置 security skill

### 引用源文件

```bash
# 关键参考路径（Windows）
C:\Users\wd_al\work\github.important.download\ECC\
├── mcp-configs\mcp-servers.json        # MCP 配置集
├── agents\planner.md                   # Agent 定义示例
├── agents\code-reviewer.md             # Agent 定义示例
├── hooks\hooks.json                    # 完整钩子系统
├── skills\agent-harness-construction\SKILL.md  # Skill 示例
├── skills\autonomous-loops\SKILL.md    # Skill 示例
├── skills\security-review\SKILL.md     # Skill 示例
├── ecc2\README.md                      # ECC 2.0 alpha 说明
├── AGENTS.md                           # 项目主文档
└── CLAUDE.md                           # 项目配置
```
