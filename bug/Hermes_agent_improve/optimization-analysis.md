# Employee #1 — 优化方向与具体优化点（技术实现细节）

> 分析基准: PRD v3.1.0 + src/specai (perf-optimization) + 参考项目 hermes-desktop + claude-code-harness

---

## 一、项目对比矩阵

| 维度 | Employee #1 (当前) | hermes-desktop | claude-code-harness | 差距分析 |
|------|------------------|---------------|-------------------|---------|
| **核心架构** | Pi SDK 进程内嵌入 | Hermes Agent CLI 子进程通信 | Go native + CC plugin | Employee1 架构合理 |
| **UI 框架** | specai (React + UnoCSS + Arco) | React + Tailwind + Lucide + react-markdown | CLI only / HTML surfaces | **UI 层可升级** |
| **图标库** | @icon-park/react | lucide-react | — | 🔴 需升级 |
| **Markdown 渲染** | specai 自带 | react-markdown + remark-gfm + syntax-highlighter | — | 🟡 功能弱 |
| **数据库** | JSONL 文件 + SQLite (specai) | better-sqlite3 | — | 🟡 未充分利用 SQLite |
| **国际化** | 内置 i18n 系统 | i18next + react-i18next | — | 持平 |
| **自动更新** | — | electron-updater | — | 🔴 缺失 |
| **分析/遥测** | — | PostHog | — | 🔴 缺失 |
| **Agent 编排** | 7 策略 + MessageBus | — | advisor/reviewer/worker 三角色 | **互补** |
| **技能系统** | SkillRegistry (2 层) | Hermes 技能 (文件系统) | 技能文件 + MCP | Employee1 尚有优势 |
| **MCP 支持** | HTTP API routes | 原生 MCP 客户端 | MCP server | Employee1 基础版 |
| **测试** | ~2300 行, 11 文件 | vitest + testing-library | validate-plugin.sh | Employee1 已有基础 |
| **性能监控** | tracing.ts (简单) | — | benchmark-rubric.md | 🟡 可加强 |
| **Worktree 隔离** | — | — | worktree isolation | 🔴 缺失 |
| **TDD 强制** | — | — | TDD gate | 🔴 缺失 |
| **SSOT 决策** | — | — | decisions.md + spec.md | 🔴 缺失 |

---

## 二、P0 — 核心体验优化（用户直接感知）

---

### O1. electron-updater 自动更新

**参考**: hermes-desktop `package.json` 依赖 `electron-updater: ^6.3.9`
**当前状态**: Employee1 无自动更新机制，用户需手动下载安装包替换

#### 技术实现

**Step 1: package.json 添加依赖**
```json
{
  "dependencies": {
    "electron-updater": "^6.3.9"
  }
}
```

**Step 2: 创建更新模块** `src/process/updater.ts`

```typescript
import { autoUpdater, UpdateInfo } from 'electron-updater';
import { BrowserWindow, dialog } from 'electron';

// 更新通道: latest.yml / beta.yml / alpha.yml
autoUpdater.channel = process.env.UPDATE_CHANNEL || 'latest';
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = true;

// 是否开启自动更新
export function initAutoUpdater(mainWindow: BrowserWindow): void {
  // 检查更新（启动后 30 秒，避免干扰首次加载）
  setTimeout(() => autoUpdater.checkForUpdates(), 30000);

  autoUpdater.on('update-available', (info: UpdateInfo) => {
    mainWindow.webContents.send('update:available', {
      version: info.version,
      releaseDate: info.releaseDate,
      releaseNotes: info.releaseNotes,
    });
    // 弹窗询问用户是否下载
    dialog.showMessageBox(mainWindow, {
      type: 'info',
      buttons: ['下载更新', '稍后'],
      title: '有新版本可用',
      message: `Employee #1 ${info.version} 已可用`,
      detail: info.releaseNotes || '点击下载以获取最新功能和修复',
    }).then(({ response }) => {
      if (response === 0) autoUpdater.downloadUpdate();
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    mainWindow.webContents.send('update:progress', {
      percent: progress.percent,
      bytesPerSecond: progress.bytesPerSecond,
    });
  });

  autoUpdater.on('update-downloaded', () => {
    dialog.showMessageBox(mainWindow, {
      type: 'info',
      buttons: ['立即重启', '稍后'],
      title: '更新已下载',
      message: '更新已下载完成，重启应用以应用更新',
    }).then(({ response }) => {
      if (response === 0) autoUpdater.quitAndInstall();
    });
  });

  autoUpdater.on('error', (err) => {
    console.error('[AutoUpdater] Error:', err.message);
  });
}
```

**Step 3: electron-builder.yml 配置发布**
```yaml
publish:
  provider: generic
  url: https://releases.employee1.dev/
  channel: latest
```

**Step 4: main process 入口调用**
```typescript
// src/process/index.ts
import { initAutoUpdater } from './updater';

app.whenReady().then(() => {
  const mainWindow = createWindow();
  initAutoUpdater(mainWindow);
});
```

**Step 5: Renderer 端展示更新进度**
```typescript
// 在渲染进程中监听
import { ipcBridge } from '@/common';

// 更新可用提示
ipcBridge.on('update:available', (info) => {
  toast.info(`新版本 ${info.version} 可用`);
});

// 下载进度
ipcBridge.on('update:progress', ({ percent }) => {
  updateProgressBar.style.width = `${percent}%`;
});
```

#### 文件清单
| 操作 | 路径 | 说明 |
|------|------|------|
| ★ 新建 | `src/process/updater.ts` | 自动更新核心模块 |
| ★ 新建 | `src/common/types/updater.ts` | 更新事件类型定义 |
| ☆ 修改 | `package.json` | 添加 electron-updater 依赖 |
| ☆ 修改 | `electron-builder.yml` | 添加 publish 配置 |
| ☆ 修改 | `src/process/index.ts` | 启动时调用 initAutoUpdater |
| ☆ 修改 | `src/preload/index.ts` | 暴露更新事件到渲染进程 |

#### 风险
- 需要搭建更新服务器或使用 GitHub Releases
- electron-updater 在 Windows 上需要 NSIS 安装器（electron-builder 默认支持）
- 签名证书: Windows 需要 Authenticode 签名

---

### O2. 升级 Markdown 渲染管线

**参考**: hermes-desktop 的 `react-markdown` + `react-syntax-highlighter` + `remark-gfm`
**当前**: specai 内置的 Markdown 渲染功能有限，无代码高亮主题切换

#### 技术实现

**Step 1: 安装依赖**
```json
{
  "dependencies": {
    "react-markdown": "^10.1.0",
    "react-syntax-highlighter": "^16.1.1",
    "remark-gfm": "^4.0.1",
    "rehype-raw": "^7.0.0"
  }
}
```

**Step 2: 创建组件** `src/renderer/components/markdown/RichMarkdown.tsx`

```typescript
import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark, oneLight } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { useTheme } from '@/renderer/hooks/useTheme';

interface RichMarkdownProps {
  content: string;
  maxHeight?: string;
}

// 自定义代码块渲染
function CodeBlock({ className, children, ...props }: any) {
  const match = /language-(\w+)/.exec(className || '');
  const code = String(children).replace(/\n$/, '');
  const { isDark } = useTheme();

  if (match) {
    return (
      <div className="relative group">
        <span className="absolute top-1 right-2 text-xs opacity-40 select-none">
          {match[1]}
        </span>
        <SyntaxHighlighter
          style={isDark ? oneDark : oneLight}
          language={match[1]}
          PreTag="div"
          customStyle={{ borderRadius: '8px', fontSize: '13px' }}
        >
          {code}
        </SyntaxHighlighter>
      </div>
    );
  }

  return (
    <code className="bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded text-sm" {...props}>
      {children}
    </code>
  );
}

export function RichMarkdown({ content, maxHeight }: RichMarkdownProps) {
  return (
    <div
      className="prose prose-sm dark:prose-invert max-w-none"
      style={maxHeight ? { maxHeight, overflowY: 'auto' } : undefined}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw]}
        components={{
          code: CodeBlock,
          // 自定义表格样式
          table: ({ children }) => (
            <div className="overflow-x-auto">
              <table className="min-w-full border-collapse border border-gray-300 dark:border-gray-600">
                {children}
              </table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border border-gray-300 dark:border-gray-600 px-3 py-2 bg-gray-50 dark:bg-gray-800 text-left text-sm font-medium">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border border-gray-300 dark:border-gray-600 px-3 py-2 text-sm">
              {children}
            </td>
          ),
          img: ({ src, alt }) => (
            <img src={src} alt={alt} className="rounded-lg max-w-full" loading="lazy" />
          ),
        }}
      />
    </div>
  );
}
```

**Step 3: 替换现有消息渲染**
```typescript
// 在聊天消息组件中
// 之前:
// <div dangerouslySetInnerHTML={{ __html: renderMarkdown(msg.content) }} />

// 之后:
import { RichMarkdown } from '@/renderer/components/markdown/RichMarkdown';

<RichMarkdown content={msg.content} maxHeight="60vh" />
```

**Step 4: 添加代码复制按钮**
```typescript
// 在 CodeBlock 组件中添加
function useCopyCode(): { copied: boolean; copy: (code: string) => void } {
  const [copied, setCopied] = useState(false);
  const copy = async (code: string) => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return { copied, copy };
}

// CodeBlock 中使用
const { copied, copy } = useCopyCode();
<button onClick={() => copy(code)} className="absolute top-1 right-8 text-xs ...">
  {copied ? '✓ 已复制' : '复制'}
</button>
```

#### 文件清单
| 操作 | 路径 | 说明 |
|------|------|------|
| ★ 新建 | `src/renderer/components/markdown/RichMarkdown.tsx` | 核心 Markdown 渲染组件 |
| ★ 新建 | `src/renderer/components/markdown/CodeBlock.tsx` | 代码块组件（含复制、行号） |
| ★ 新建 | `src/renderer/components/markdown/useCopyCode.ts` | 复制功能 Hook |
| ☆ 修改 | `package.json` | 添加 4 个依赖 |
| ☆ 修改 | 聊天消息组件 | 替换现有渲染逻辑 |

---

### O3. 替换图标库为 lucide-react

**参考**: hermes-desktop 的 `lucide-react`
**当前**: `@icon-park/react`（维护活跃度较低，图标风格不一致）

#### 技术实现

**Step 1: 安装 lucide-react**
```bash
npm uninstall @icon-park/react
npm install lucide-react
```

**Step 2: 创建图标适配层** `src/renderer/utils/icon-map.ts`

```typescript
/**
 * 图标映射表 — 渐进式从 @icon-park/react 迁移到 lucide-react
 *
 * 使用策略:
 * 1. 新组件直接使用 lucide-react 的图标
 * 2. 旧组件通过此映射表过渡
 * 3. 全部迁移完成后移除 @icon-park/react
 */
import {
  // 常用图标
  Send,         // 代替 SendOne
  Bot,          // 代替 Robot
  Settings,     // 代替 Setting
  User,         // 代替 Avatar
  MessageSquare,// 代替 Chat
  Code,         // 代替 Code
  FileText,     // 代替 FileText
  Image,        // 代替 Pic
  Trash2,       // 代替 Delete
  Edit3,        // 代替 Edit
  Plus,         // 代替 Add
  Search,       // 代替 Search
  X,            // 代替 Close
  Check,        // 代替 Check
  ChevronDown,  // 代替 Down
  ChevronRight, // 代替 Right
  Sun,          // 代替 Light mode 切换
  Moon,         // 代替 Dark mode 切换
  Download,     // 代替 Download
  Upload,       // 代替 Upload
  RefreshCw,    // 代替 Refresh
  AlertCircle,  // 代替 Warning
  Info,         // 代替 Info
  Loader2,      // 代替 Loading
} from 'lucide-react';

// 导出映射表
export const IconMap = {
  send: Send,
  robot: Bot,
  setting: Settings,
  avatar: User,
  chat: MessageSquare,
  code: Code,
  file: FileText,
  image: Image,
  delete: Trash2,
  edit: Edit3,
  add: Plus,
  search: Search,
  close: X,
  check: Check,
  down: ChevronDown,
  right: ChevronRight,
  light: Sun,
  dark: Moon,
  download: Download,
  upload: Upload,
  refresh: RefreshCw,
  warning: AlertCircle,
  info: Info,
  loading: Loader2,
} as const;
```

**Step 3: 创建通用 Icon 组件** `src/renderer/components/shared/Icon.tsx`

```typescript
import { type LucideIcon } from 'lucide-react';
import { IconMap } from '@/renderer/utils/icon-map';

interface IconProps {
  name: keyof typeof IconMap;
  size?: number;
  className?: string;
  onClick?: () => void;
}

export function Icon({ name, size = 16, className, onClick }: IconProps) {
  const LucideIconComponent: LucideIcon = IconMap[name];
  if (!LucideIconComponent) return null;
  return (
    <LucideIconComponent
      size={size}
      className={className}
      onClick={onClick}
    />
  );
}
```

**Step 4: 渐进式替换策略**

```
Phase 1: 新建组件直接使用 lucide-react（立即开始）
Phase 2: 高频页面替换（聊天、设置、侧边栏 — 2-3天）
Phase 3: 低频页面替换（管理后台 — 1-2天）
Phase 4: 清理 @icon-park/react 依赖（1天）
```

#### 文件清单
| 操作 | 路径 | 说明 |
|------|------|------|
| ☆ 修改 | `package.json` | 替换图标库依赖 |
| ★ 新建 | `src/renderer/utils/icon-map.ts` | 图标映射表 |
| ★ 新建 | `src/renderer/components/shared/Icon.tsx` | 通用 Icon 组件 |
| ☆ 修改 | 各页面组件 | 渐进式替换图标引用 |

---

## 三、P1 — Agent 编排增强

---

### O4. 添加 Reviewer Agent 角色

**参考**: claude-code-harness 的 `agents/reviewer.md` 独立审查角色
**当前**: Employee1 的 ReviewStrategy (64 行) 只在 `executeTeamTask` 中做简单实现→审查循环，无结构化审查报告

#### 技术实现

**Step 1: 定义审查报告类型** `src/process/services/employee1/orchestration/review-types.ts`

```typescript
// ===================================================================
// 审查结果类型定义
// ===================================================================

export type ReviewSeverity = 'critical' | 'major' | 'minor' | 'suggestion';

export interface ReviewIssue {
  /** 问题唯一 ID */
  id: string;
  /** 严重级别 */
  severity: ReviewSeverity;
  /** 问题分类: security | correctness | performance | style | test */
  category: string;
  /** 问题描述 */
  description: string;
  /** 问题所在文件 */
  file?: string;
  /** 问题所在行号 */
  line?: number;
  /** 修复建议 */
  suggestion?: string;
}

export interface ReviewReport {
  /** 审查 ID */
  id: string;
  /** 被审查的任务 ID */
  taskId: string;
  /** 审查时间 */
  timestamp: string;
  /** 综合评分 0-100 */
  score: number;
  /** 发现的全部问题 */
  issues: ReviewIssue[];
  /** 通过/不通过 */
  passed: boolean;
  /** 审查摘要 */
  summary: string;
  /** 改进建议列表（无具体位置） */
  suggestions: string[];
}

// ===================================================================
// 审查配置
// ===================================================================

export interface ReviewConfig {
  /** 评分阈值（低于此值不通过） */
  passThreshold: number;       // 默认 70
  /** 禁止出现 critical 级别问题 */
  rejectOnCritical: boolean;   // 默认 true
  /** 最大 major 级别问题数 */
  maxMajorIssues: number;      // 默认 3
  /** 审查深度: full | quick | security-only */
  depth: 'full' | 'quick' | 'security-only';
  /** 是否检查测试覆盖 */
  checkTestCoverage: boolean;  // 默认 true
  /** 是否需要人工确认 */
  requireHumanApproval: boolean;
}
```

**Step 2: 增强 ReviewStrategy** `src/process/services/employee1/orchestration/team-strategy.ts`

```typescript
// 在现有 ReviewStrategy 类（约 64 行）中添加：

import { ReviewReport, ReviewIssue, ReviewConfig } from './review-types';
import { generateId } from '../utils';

export class ReviewStrategy implements TeamStrategy {
  name = 'review';
  description = 'Independent reviewer — produces structured quality report';

  private config: ReviewConfig;

  constructor(config?: Partial<ReviewConfig>) {
    this.config = {
      passThreshold: 70,
      rejectOnCritical: true,
      maxMajorIssues: 3,
      depth: 'full',
      checkTestCoverage: true,
      requireHumanApproval: true,
      ...config,
    };
  }

  async execute(
    agents: SubAgentSpec[],
    bus: MessageBus,
    createSession: (spec: SubAgentSpec) => SubAgentSession
  ): Promise<StrategyResult[]> {
    // Phase 1: Implementer 执行任务
    const implementer = agents.find(a => a.role === 'implementer');
    if (!implementer) throw new Error('ReviewStrategy requires an implementer');

    const implSession = createSession(implementer);
    const implResult = await this.runWithRetry(
      async () => await implSession.run(implementer.prompt),
      3  // 最多重试 3 轮
    );

    // Phase 2: Reviewer 审查结果
    const reviewer = agents.find(a => a.role === 'reviewer');
    if (!reviewer) throw new Error('ReviewStrategy requires a reviewer');

    const reviewSession = createSession(reviewer);
    const reviewPrompt = this.buildReviewPrompt(implResult, this.config.depth);
    const reviewOutput = await reviewSession.run(reviewPrompt);

    // Phase 3: 解析审查结果
    const report = this.parseReviewReport(reviewOutput);

    // Phase 4: 质量门禁
    if (!report.passed) {
      // 写 MessageBus 通知
      await bus.publish('review:failed', {
        taskId: agents[0].id,
        report,
        retryCount: this.retryCount,
      });
    }

    return [
      { agentName: 'implementer', result: implResult },
      { agentName: 'reviewer', result: JSON.stringify(report) },
    ];
  }

  /** 构建审查 Prompt */
  private buildReviewPrompt(code: string, depth: ReviewConfig['depth']): string {
    const checklists = {
      'security-only': `审查以下代码的安全问题:
- SQL 注入风险
- XSS 跨站脚本
- 路径遍历
- 敏感信息泄露
- 命令注入`,
      'quick': `审查以下代码的核心问题:
- 逻辑正确性
- 边界条件
- 明显的安全漏洞`,
      'full': `全面审查以下代码:
- 逻辑正确性和边界条件
- 安全漏洞
- 性能问题
- 代码风格和可维护性
- 类型安全
- 错误处理完整性
- 测试覆盖`,
    };

    return `你是一个代码审查者。请按以下清单审查代码，输出 JSON 格式报告。

审查深度: ${depth}

${checklists[depth]}

代码内容:
\`\`\`
${code}
\`\`\`

输出格式 (纯 JSON，不要额外文字):
{
  "score": <0-100>,
  "summary": "<审查摘要>",
  "issues": [
    {
      "severity": "critical|major|minor|suggestion",
      "category": "security|correctness|performance|style|test",
      "description": "...",
      "suggestion": "..."
    }
  ],
  "suggestions": ["改进1", "改进2"],
  "passed": <true|false>
}`;
  }

  /** 解析 LLM 输出的审查报告 JSON */
  private parseReviewReport(output: string): ReviewReport {
    try {
      const parsed = JSON.parse(
        output.includes('{')
          ? output.substring(output.indexOf('{'), output.lastIndexOf('}') + 1)
          : output
      );

      return {
        id: generateId(),
        taskId: '',
        timestamp: new Date().toISOString(),
        score: parsed.score ?? 0,
        issues: parsed.issues ?? [],
        passed: parsed.passed ?? false,
        summary: parsed.summary ?? '',
        suggestions: parsed.suggestions ?? [],
      };
    } catch {
      // 解析失败时返回最小报告
      return {
        id: generateId(),
        taskId: '',
        timestamp: new Date().toISOString(),
        score: 0,
        issues: [],
        passed: false,
        summary: '审查输出解析失败，请检查 LLM 输出格式',
        suggestions: [],
      };
    }
  }

  /** 带重试的执行 */
  private async runWithRetry(
    fn: () => Promise<string>,
    maxRetries: number
  ): Promise<string> {
    for (let i = 0; i < maxRetries; i++) {
      try {
        return await fn();
      } catch (err) {
        if (i === maxRetries - 1) throw err;
        console.warn(`[ReviewStrategy] Retry ${i + 1}/${maxRetries}:`, err);
      }
    }
    throw new Error('Max retries exceeded');
  }
}
```

**Step 3: IPC 通道暴露审查报告**
```typescript
// src/process/bridge/employee1Bridge.ts

export const e1 = {
  // ... 现有通道

  /** 审查报告结果 */
  reviewReport: bridge.buildEmitter<ReviewReport>('e1:reviewReport'),
};

// 在 initEmployee1Bridge 中:
e1.executeTeamTask.provider(async (task) => {
  const result = await agentService.executeTeamTask(task);
  // 如果结果是审查报告，额外发射事件
  const report = agentService.getLastReviewReport();
  if (report) {
    e1.reviewReport.emit(report);
  }
  return result;
});
```

**Step 4: Renderer 端审查报告展示组件**
```typescript
// src/renderer/components/review/ReviewReportCard.tsx

interface ReviewReportCardProps {
  report: ReviewReport;
}

export function ReviewReportCard({ report }: ReviewReportCardProps) {
  const criticalCount = report.issues.filter(i => i.severity === 'critical').length;
  const majorCount = report.issues.filter(i => i.severity === 'major').length;

  return (
    <div className={`rounded-lg p-4 border ${report.passed ? 'border-green-500' : 'border-red-500'}`}>
      {/* 评分圆环 */}
      <div className="flex items-center gap-4">
        <ScoreRing score={report.score} size={64} />
        <div>
          <div className="text-lg font-bold">
            {report.passed ? '✅ 通过' : '❌ 不通过'}
          </div>
          <div className="text-sm text-gray-400">
            {criticalCount} 个严重 · {majorCount} 个主要
          </div>
        </div>
      </div>

      {/* 问题列表 */}
      <div className="mt-4 space-y-2">
        {report.issues.map(issue => (
          <div key={issue.id} className={`flex items-start gap-2 p-2 rounded ${
            issue.severity === 'critical' ? 'bg-red-50 dark:bg-red-900/20' :
            issue.severity === 'major' ? 'bg-orange-50 dark:bg-orange-900/20' :
            'bg-gray-50 dark:bg-gray-800'
          }`}>
            <SeverityBadge severity={issue.severity} />
            <div className="flex-1">
              <div className="text-sm font-medium">{issue.description}</div>
              {issue.suggestion && (
                <div className="text-xs text-gray-500 mt-1">
                  💡 {issue.suggestion}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
```

**Step 5: 在 AgentTeamEngine 中注册增强版**
```typescript
// src/process/services/employee1/orchestration/agent-team-engine.ts

constructor(config: { model: Model<any> }) {
  // ... 现有策略
  this.registerStrategy(new ReviewStrategy({
    passThreshold: 70,
    rejectOnCritical: true,
    depth: 'full',
    checkTestCoverage: true,
    requireHumanApproval: true,
  }));
}
```

#### 文件清单
| 操作 | 路径 | 说明 |
|------|------|------|
| ★ 新建 | `src/.../orchestration/review-types.ts` | 审查报告类型定义 |
| ★ 新建 | `src/.../orchestration/review-session.ts` | 独立审查会话 |
| ☆ 修改 | `src/.../orchestration/team-strategy.ts` | 增强 ReviewStrategy |
| ☆ 修改 | `src/.../orchestration/agent-team-engine.ts` | 注册增强版策略 |
| ☆ 修改 | `src/.../bridge/employee1Bridge.ts` | 暴露审查事件 |
| ★ 新建 | `src/renderer/components/review/ReviewReportCard.tsx` | 审查报告 UI |
| ★ 新建 | `src/renderer/components/review/ScoreRing.tsx` | 评分圆环 |
| ★ 新建 | `src/renderer/components/review/SeverityBadge.tsx` | 严重级别标签 |

---

### O5. Worktree 隔离模式

**参考**: claude-code-harness 的 worktree isolation + `isolation: worktree` 在 worker agent 配置
**当前**: SubAgentSession 共享进程内存，多 Agent 间可能状态污染

#### 技术实现

**Step 1: 隔离级别类型** `src/process/services/employee1/orchestration/isolation.ts`

```typescript
import { execSync } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { v4 as uuid } from 'uuid';

// ===================================================================
// 隔离级别
// ===================================================================

export type IsolationLevel = 'none' | 'worktree' | 'tempdir';

export interface IsolationConfig {
  level: IsolationLevel;
  /** 工作目录前缀 */
  workPrefix?: string;     // 默认 .employee1-worktrees
  /** 完成后是否自动清理 */
  autoCleanup?: boolean;   // 默认 true
}

// ===================================================================
// 隔离环境
// ===================================================================

export interface IsolatedEnvironment {
  /** 隔离环境 ID */
  id: string;
  /** 隔离级别 */
  level: IsolationLevel;
  /** 工作目录（隔离后的实际路径） */
  workDir: string;
  /** 原始项目路径 */
  projectRoot: string;
  /** 清理函数 */
  cleanup: () => Promise<void>;
}

// ===================================================================
// Worktree 创建
// ===================================================================

export async function createIsolatedEnvironment(
  projectRoot: string,
  config: IsolationConfig = { level: 'none' }
): Promise<IsolatedEnvironment> {
  const envId = uuid().slice(0, 8);

  switch (config.level) {
    case 'none':
      return {
        id: envId,
        level: 'none',
        workDir: projectRoot,
        projectRoot,
        cleanup: async () => {},
      };

    case 'worktree': {
      const workPrefix = config.workPrefix || '.employee1-worktrees';
      const workDir = path.join(projectRoot, workPrefix, envId);

      // 创建 git worktree
      execSync(`git worktree add "${workDir}" HEAD`, {
        cwd: projectRoot,
        stdio: 'pipe',
      });

      return {
        id: envId,
        level: 'worktree',
        workDir,
        projectRoot,
        cleanup: async () => {
          try {
            execSync(`git worktree remove "${workDir}" --force`, {
              cwd: projectRoot,
              stdio: 'pipe',
            });
            console.log(`[Isolation] Worktree ${envId} cleaned up`);
          } catch (err) {
            console.error(`[Isolation] Worktree cleanup failed:`, err);
          }
        },
      };
    }

    case 'tempdir': {
      const workDir = path.join(
        process.env.TEMP || '/tmp',
        `employee1-${envId}`
      );
      fs.mkdirSync(workDir, { recursive: true });

      // 复制项目文件（排除 node_modules, .git 等）
      execSync(
        `rsync -a --exclude node_modules --exclude .git "${projectRoot}/" "${workDir}/"`,
        { stdio: 'pipe' }
      );

      return {
        id: envId,
        level: 'tempdir',
        workDir,
        projectRoot,
        cleanup: async () => {
          try {
            fs.rmSync(workDir, { recursive: true, force: true });
            console.log(`[Isolation] Tempdir ${envId} cleaned up`);
          } catch (err) {
            console.error(`[Isolation] Tempdir cleanup failed:`, err);
          }
        },
      };
    }
  }
}
```

**Step 2: 集成到 SubAgentSession**

```typescript
// src/process/services/employee1/orchestration/sub-agent-session.ts

import { createIsolatedEnvironment, IsolationLevel } from './isolation';

export interface SubAgentSessionOptions {
  model: Model<any>;
  cwd?: string;
  tools?: string[];
  /** 工作隔离级别 */
  isolation?: IsolationLevel;   // 默认 'none'
}

export class SubAgentSession {
  private env?: IsolatedEnvironment;
  private session: AgentSession | null = null;
  options: SubAgentSessionOptions;

  constructor(options: SubAgentSessionOptions) {
    this.options = options;
  }

  // ================ 新增方法 ================

  /** 创建隔离工作目录 */
  async setupIsolation(): Promise<void> {
    if (!this.options.isolation || this.options.isolation === 'none') return;

    const projectRoot = this.options.cwd || process.cwd();
    this.env = await createIsolatedEnvironment(projectRoot, {
      level: this.options.isolation,
      autoCleanup: true,
    });

    console.log(
      `[SubAgentSession] Isolation ${this.options.isolation}: ${this.env.workDir}`
    );
  }

  /** 运行任务（带隔离） */
  async runWithIsolation(prompt: string): Promise<string> {
    await this.setupIsolation();

    const origCwd = process.cwd();
    if (this.env) process.chdir(this.env.workDir);

    try {
      return await this.run(prompt);
    } finally {
      if (this.env) process.chdir(origCwd);
    }
  }

  /** 清理隔离环境 */
  async cleanup(): Promise<void> {
    if (this.env) {
      await this.env.cleanup();
      this.env = undefined;
    }
    this.dispose();
  }
}
```

**Step 3: 策略级别隔离配置**

```typescript
// 在 AgentTeamEngine 中，不同策略使用不同隔离级别

function getIsolationLevelForStrategy(strategyName: string): IsolationLevel {
  switch (strategyName) {
    case 'parallel':
      return 'worktree';     // 并行任务必须隔离
    case 'autonomous':
      return 'worktree';     // 自主任务需要隔离
    case 'sequential':
      return 'none';         // 串行任务共享上下文
    case 'review':
      return 'tempdir';      // 审查任务只需临时目录
    default:
      return 'none';
  }
}
```

#### 文件清单
| 操作 | 路径 | 说明 |
|------|------|------|
| ★ 新建 | `src/.../orchestration/isolation.ts` | 隔离环境管理 |
| ☆ 修改 | `src/.../orchestration/sub-agent-session.ts` | 集成隔离支持 |
| ☆ 修改 | `src/.../orchestration/agent-team-engine.ts` | 策略级隔离配置 |

---

### O6. TDD Gate 机制

**参考**: claude-code-harness 的 "require TDD evidence when behavior changes"
**当前**: Employee1 测试是事后补充的，无前置检查

#### 技术实现

**Step 1: 任务类型分类**
```typescript
// src/process/services/employee1/orchestration/task-types.ts

export type TaskCategory =
  | 'behavior_change'    // 行为变更 — 需要 TDD
  | 'new_feature'        // 新功能 — 需要测试
  | 'refactor'           // 重构 — 行为不变，不需测试
  | 'bug_fix'            // Bug 修复 — 需要回归测试
  | 'documentation'      // 文档 — 不需测试
  | 'configuration';     // 配置 — 不需测试

export function classifyTask(task: string): {
  category: TaskCategory;
  requiresTdd: boolean;
  requiresTests: boolean;
} {
  const taskLower = task.toLowerCase();

  if (taskLower.includes('refactor') || taskLower.includes('rename')) {
    return { category: 'refactor', requiresTdd: false, requiresTests: false };
  }
  if (taskLower.includes('doc') || taskLower.includes('comment')) {
    return { category: 'documentation', requiresTdd: false, requiresTests: false };
  }
  if (taskLower.includes('config') || taskLower.includes('setting')) {
    return { category: 'configuration', requiresTdd: false, requiresTests: false };
  }
  if (taskLower.includes('fix') || taskLower.includes('bug')) {
    return { category: 'bug_fix', requiresTdd: false, requiresTests: true };
  }
  if (taskLower.includes('add') || taskLower.includes('new') || taskLower.includes('implement')) {
    return { category: 'new_feature', requiresTdd: false, requiresTests: true };
  }

  // 默认保守处理 — 需要 TDD
  return { category: 'behavior_change', requiresTdd: true, requiresTests: true };
}
```

**Step 2: TDD Gate 执行器**
```typescript
// src/process/services/employee1/orchestration/tdd-gate.ts

import { TaskCategory } from './task-types';

export interface TddGateResult {
  passed: boolean;
  category: TaskCategory;
  /** 如果没通过，原因是什么 */
  reason?: string;
  /** 预期的测试文件路径 */
  expectedTestFiles?: string[];
  /** 是否创建了测试文件 */
  testFilesFound?: string[];
}

export async function checkTddGate(
  task: string,
  projectRoot: string
): Promise<TddGateResult> {
  const { category, requiresTdd, requiresTests } = classifyTask(task);

  // 不需要测试的任务直接通过
  if (!requiresTdd && !requiresTests) {
    return { passed: true, category };
  }

  // 检查是否已有测试文件存在
  const expectedTests = inferTestFiles(task, projectRoot);
  const existingTests = expectedTests.filter(t => fs.existsSync(t));

  if (requiresTdd && existingTests.length === 0) {
    return {
      passed: false,
      category,
      reason: 'TDD Gate: 行为变更需要先编写测试',
      expectedTestFiles: expectedTests,
      testFilesFound: existingTests,
    };
  }

  return {
    passed: true,
    category,
    expectedTestFiles: expectedTests,
    testFilesFound: existingTests,
  };
}

/** 推断任务对应的测试文件路径 */
function inferTestFiles(task: string, projectRoot: string): string[] {
  const patterns = [
    /(?:in|for|of)\s+(?:the\s+)?(\w+)\s+(?:module|class|component|service|hook|util)/i,
    /(?:add|fix|update|implement)\s+(\w+)/i,
  ];

  const candidates: string[] = [];
  for (const pattern of patterns) {
    const match = task.match(pattern);
    if (match) {
      const name = match[1].toLowerCase();
      // 常见测试路径模式
      candidates.push(
        path.join(projectRoot, 'tests', `unit`, `${name}.test.ts`),
        path.join(projectRoot, 'tests', `unit`, `${name}.test.tsx`),
        path.join(projectRoot, `src`, `__tests__`, `${name}.test.ts`),
      );
    }
  }

  return candidates;
}
```

**Step 3: 集成到 AgentTeamEngine**
```typescript
// 在 AgentTeamEngine.executeTask() 中

import { checkTddGate } from './tdd-gate';

export class AgentTeamEngine {
  async executeTask(task: string): Promise<string> {
    // Step 0: TDD Gate
    const gateResult = await checkTddGate(task, process.cwd());

    if (!gateResult.passed) {
      // 通知用户需要先写测试
      bridge.emit('e1:event', {
        type: 'tdd_gate_blocked',
        payload: {
          reason: gateResult.reason,
          expectedFiles: gateResult.expectedTestFiles,
        },
      });
      throw new Error(`TDD Gate: ${gateResult.reason}`);
    }

    // Step 1: 选择策略（原有逻辑）
    const strategy = this.selectStrategy(task);
    // ... 继续执行
  }
}
```

**Step 4: Renderer 端 TDD 提示**
```typescript
// 在聊天界面显示 TDD 门禁提示
ipcBridge.on('e1:event', (event) => {
  if (event.type === 'tdd_gate_blocked') {
    showTddPrompt({
      reason: event.payload.reason,
      expectedFiles: event.payload.expectedFiles,
    });
  }
});
```

#### 文件清单
| 操作 | 路径 | 说明 |
|------|------|------|
| ★ 新建 | `src/.../orchestration/task-types.ts` | 任务分类器 |
| ★ 新建 | `src/.../orchestration/tdd-gate.ts` | TDD Gate 执行器 |
| ☆ 修改 | `src/.../orchestration/agent-team-engine.ts` | 集成 TDD Gate |

---

## 四、P2 — 工程化

---

### O7. 统一数据库 (better-sqlite3)

**参考**: hermes-desktop 的 `better-sqlite3`
**当前**: JSONL (session 消息) + SQLite (specai 配置) 双轨

#### 技术实现

**Step 1: Schema 设计** `src/process/database/schema.ts`

```typescript
// Employee1 统一数据库 Schema

export const SCHEMA = `
-- =================================================================
-- Sessions (会话)
-- =================================================================
CREATE TABLE IF NOT EXISTS sessions (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL DEFAULT 'Untitled Session',
  model_provider  TEXT,
  model_id        TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
  message_count   INTEGER NOT NULL DEFAULT 0,
  is_active       INTEGER NOT NULL DEFAULT 1,
  metadata        TEXT  -- JSON blob
);

-- =================================================================
-- Messages (消息)
-- =================================================================
CREATE TABLE IF NOT EXISTS messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK(role IN ('user','assistant','system','tool')),
  content     TEXT NOT NULL,
  tool_name   TEXT,
  tool_input  TEXT,
  tool_result TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  tokens      INTEGER DEFAULT 0,
  latency_ms  INTEGER DEFAULT 0
);

CREATE INDEX idx_messages_session ON messages(session_id, created_at);

-- =================================================================
-- Providers (供应商)
-- =================================================================
CREATE TABLE IF NOT EXISTS providers (
  id        TEXT PRIMARY KEY,
  platform  TEXT NOT NULL,
  name      TEXT NOT NULL,
  base_url  TEXT,
  api_key   TEXT,
  models    TEXT,  -- JSON array
  enabled   INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- =================================================================
-- Cron Jobs (定时任务)
-- =================================================================
CREATE TABLE IF NOT EXISTS cron_jobs (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  expression  TEXT NOT NULL,
  task        TEXT NOT NULL,
  enabled     INTEGER NOT NULL DEFAULT 1,
  last_run    TEXT,
  next_run    TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- =================================================================
-- Analytics (分析数据)
-- =================================================================
CREATE TABLE IF NOT EXISTS analytics (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  event       TEXT NOT NULL,
  properties  TEXT,  -- JSON
  session_id  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_analytics_event ON analytics(event, created_at);
`;
```

**Step 2: Database 封装** `src/process/database/database.ts`

```typescript
import Database from 'better-sqlite3';
import * as path from 'path';
import { getDataPath } from '@process/utils/utils';
import { SCHEMA } from './schema';

export class Employee1Database {
  private db: Database.Database;
  private static instance: Employee1Database;

  private constructor() {
    const dbPath = path.join(getDataPath(), 'employee1.db');
    this.db = new Database(dbPath);

    // 启用 WAL 模式（并发安全）
    this.db.pragma('journal_mode = WAL');
    // 启用外键约束
    this.db.pragma('foreign_keys = ON');

    // 初始化 Schema
    this.db.exec(SCHEMA);
  }

  static getInstance(): Employee1Database {
    if (!Employee1Database.instance) {
      Employee1Database.instance = new Employee1Database();
    }
    return Employee1Database.instance;
  }

  // ================ Session ================

  saveSession(session: SessionRecord): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO sessions (id, name, model_provider, model_id, message_count, updated_at)
      VALUES (@id, @name, @modelProvider, @modelId, @messageCount, datetime('now'))
    `);
    stmt.run(session);
  }

  listSessions(limit = 20, offset = 0): SessionRecord[] {
    const stmt = this.db.prepare(`
      SELECT * FROM sessions WHERE is_active = 1
      ORDER BY updated_at DESC LIMIT ? OFFSET ?
    `);
    return stmt.all(limit, offset) as SessionRecord[];
  }

  // ================ Message ================

  insertMessage(msg: Omit<MessageRecord, 'id' | 'created_at'>): number {
    const stmt = this.db.prepare(`
      INSERT INTO messages (session_id, role, content, tool_name, tokens, latency_ms)
      VALUES (@sessionId, @role, @content, @toolName, @tokens, @latencyMs)
    `);
    const result = stmt.run(msg);
    return Number(result.lastInsertRowid);
  }

  getSessionMessages(sessionId: string): MessageRecord[] {
    const stmt = this.db.prepare(`
      SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC
    `);
    return stmt.all(sessionId) as MessageRecord[];
  }

  // ================ Analytics ================

  trackEvent(event: string, properties?: Record<string, unknown>, sessionId?: string): void {
    const stmt = this.db.prepare(`
      INSERT INTO analytics (event, properties, session_id)
      VALUES (?, ?, ?)
    `);
    stmt.run(event, JSON.stringify(properties ?? {}), sessionId ?? null);
  }

  getAnalytics(event: string, since?: string): number {
    if (since) {
      const stmt = this.db.prepare(
        `SELECT COUNT(*) as count FROM analytics WHERE event = ? AND created_at >= ?`
      );
      return (stmt.get(event, since) as any).count;
    }
    const stmt = this.db.prepare(`SELECT COUNT(*) as count FROM analytics WHERE event = ?`);
    return (stmt.get(event) as any).count;
  }

  // ================ 清理 ================

  vacuum(): void {
    this.db.exec('VACUUM');
  }

  close(): void {
    this.db.close();
  }
}
```

**Step 3: 迁移 JSONL → SQLite**
```bash
# 迁移脚本: scripts/migrate-jsonl-to-sqlite.ts
# 读取 ~/.employee1-sessions/*.jsonl
# 逐行解析 JSONL → INSERT INTO messages
# 完成后验证数据完整性
# 保留 JSONL 备份 30 天后自动删除
```

**Step 4: 更新 SessionManager 使用 SQLite**
```typescript
// 在 Employee1AgentService 中
import { Employee1Database } from '@process/database/database';

class Employee1AgentService {
  private db = Employee1Database.getInstance();

  async saveSession(): Promise<void> {
    // 写入 SQLite
    this.db.insertMessage({
      sessionId: this.session!.sessionId,
      role: 'assistant',
      content: /* ... */,
      tokens: this.totalTokens,
      latencyMs: /* ... */,
    });

    // 更新 session 元数据
    this.db.saveSession({
      id: this.session!.sessionId,
      name: this.session!.sessionName ?? 'Untitled',
      modelProvider: this.session!.model?.provider ?? null,
      modelId: this.session!.model?.id ?? null,
      messageCount: this.session!.messages.length,
    });

    // 追踪事件
    this.db.trackEvent('prompt_completed', {
      tokens: this.totalTokens,
      latencyMs: this.totalLatencyMs,
    });
  }
}
```

#### 文件清单
| 操作 | 路径 | 说明 |
|------|------|------|
| ★ 新建 | `src/process/database/schema.ts` | 数据库 Schema 定义 |
| ★ 新建 | `src/process/database/database.ts` | 数据库封装类 |
| ★ 新建 | `src/process/database/migrations/` | 迁移脚本目录 |
| ★ 新建 | `scripts/migrate-jsonl-to-sqlite.ts` | JSONL→SQLite 迁移 |
| ☆ 修改 | `package.json` | 添加 better-sqlite3 依赖 |
| ☆ 修改 | `agent-service.ts` | 集成数据库调用 |

---

### O8. 添加遥测与分析 (PostHog)

**参考**: hermes-desktop 的 posthog-js
**当前**: Employee1 无使用数据收集

#### 技术实现

**Step 1: 安装依赖**
```json
{
  "dependencies": {
    "posthog-js": "^1.376.0"
  }
}
```

**Step 2: 遥测模块** `src/process/telemetry.ts`

```typescript
// 进程端遥测 — 可选，用户可完全关闭

interface TelemetryConfig {
  enabled: boolean;
  apiKey: string;
  host: string;       // 默认 https://app.posthog.com
}

const DEFAULT_CONFIG: TelemetryConfig = {
  enabled: false,     // 默认关闭
  apiKey: process.env.POSTHOG_API_KEY || '',
  host: 'https://app.posthog.com',
};

class Telemetry {
  private config: TelemetryConfig;
  private distinctId: string;
  private posthog: any;

  constructor(config?: Partial<TelemetryConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.distinctId = this.getOrCreateDeviceId();

    if (this.config.enabled && this.config.apiKey) {
      // 动态导入 posthog （避免启动时加载）
      this.initPostHog();
    }
  }

  private async initPostHog(): Promise<void> {
    // PostHog 在 Node.js 端使用 posthog-node
    const { PostHog } = await import('posthog-node');
    this.posthog = new PostHog(this.config.apiKey, {
      host: this.config.host,
    });
  }

  /** 获取设备 ID（持久化到配置文件） */
  private getOrCreateDeviceId(): string {
    try {
      const configPath = path.join(getDataPath(), '.telemetry-id');
      if (fs.existsSync(configPath)) {
        return fs.readFileSync(configPath, 'utf-8').trim();
      }
      const id = uuid();
      fs.writeFileSync(configPath, id, 'utf-8');
      return id;
    } catch {
      return uuid();
    }
  }

  /** 捕获事件 */
  capture(event: string, properties?: Record<string, any>): void {
    if (!this.config.enabled || !this.posthog) return;

    // 移除敏感字段
    const safe = this.sanitize(properties ?? {});

    this.posthog.capture({
      distinctId: this.distinctId,
      event,
      properties: {
        ...safe,
        $geoip_disable: true,  // 不收集 IP 地理位置
        version: app.getVersion(),
        platform: process.platform,
      },
    });
  }

  /** 事件跟踪: 功能使用 */
  trackFeature(feature: string): void {
    this.capture('feature_used', { feature });
  }

  /** 事件跟踪: 错误 */
  trackError(error: Error, context?: string): void {
    this.capture('error', {
      message: error.message,
      name: error.name,
      context,
    });
  }

  /** 事件跟踪: Agent 性能 */
  trackAgentPerf(stats: {
    promptCount: number;
    totalTokens: number;
    totalLatencyMs: number;
    errorCount: number;
  }): void {
    this.capture('agent_performance', stats);
  }

  /** 脱敏 — 移除 API key 等敏感信息 */
  private sanitize(properties: Record<string, any>): Record<string, any> {
    const sensitiveKeys = ['api_key', 'apiKey', 'password', 'token', 'secret'];
    const result = { ...properties };
    for (const key of sensitiveKeys) {
      if (key in result) result[key] = '[REDACTED]';
    }
    return result;
  }

  /** 关闭 */
  async shutdown(): Promise<void> {
    if (this.posthog) {
      await this.posthog.shutdown();
    }
  }
}

// 全局单例
export const telemetry = new Telemetry();
```

**Step 3: Renderer 端设置**
```typescript
// 配置面板中添加遥测开关
// src/renderer/pages/settings/PrivacySettings.tsx

export function PrivacySettings() {
  const [telemetryEnabled, setTelemetryEnabled] = useState(false);

  useEffect(() => {
    // 读取配置
    configService.get('telemetry.enabled').then(setTelemetryEnabled);
  }, []);

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold">隐私与数据</h3>

      <div className="flex items-center justify-between p-4 rounded-lg border">
        <div>
          <div className="font-medium">发送匿名使用数据</div>
          <div className="text-sm text-gray-500">
            帮助我们改进产品（仅收集功能使用频率和错误率，不含 API Key 或对话内容）
          </div>
        </div>
        <Switch
          checked={telemetryEnabled}
          onChange={async (enabled) => {
            setTelemetryEnabled(enabled);
            await configService.set('telemetry.enabled', enabled);
            if (enabled) {
              bridge.invoke('e1:telemetry', { action: 'enable' });
            } else {
              bridge.invoke('e1:telemetry', { action: 'disable' });
            }
          }}
        />
      </div>
    </div>
  );
}
```

**Step 4: 集成到 agent-service**
```typescript
// 在 prompt() 完成后
this.totalTokens += message.length * 2;
this.promptCount++;

// 每 10 次 prompt 上报一次性能
if (this.promptCount % 10 === 0) {
  telemetry.trackAgentPerf({
    promptCount: this.promptCount,
    totalTokens: this.totalTokens,
    totalLatencyMs: this.totalLatencyMs,
    errorCount: this.errorCount,
  });
}
```

#### 文件清单
| 操作 | 路径 | 说明 |
|------|------|------|
| ★ 新建 | `src/process/telemetry.ts` | 遥测模块 |
| ☆ 修改 | `package.json` | 添加 posthog-node / posthog-js |
| ★ 新建 | `src/renderer/pages/settings/PrivacySettings.tsx` | 隐私设置面板 |
| ☆ 修改 | `agent-service.ts` | 集成遥测上报 |
| ☆ 修改 | `process/index.ts` | 关闭时调用 shutdown |

---

### O9. SSOT 决策体系

**参考**: claude-code-harness 的 `spec.md` + `docs/decisions.md` + `.claude/memory/patterns.md` SSOT 分层
**当前**: Employee1 只有 PRD.md + 分散的 docs/*.md，执行层面无决策记录

#### 技术实现

**Step 1: 创建决策记录模板** `docs/adr/README.md`

```
docs/adr/                          # Architecture Decision Records
├── README.md                      # 本说明
├── 001-in-process-pi-sdk.md       # 已有决策（进程内嵌入 Pi SDK）
├── 002-seven-strategies.md        # 已有决策（7 种编排策略）
├── 003-http-api-over-websocket.md # 已有决策（HTTP + WS 双通道）
└── TEMPLATE.md                    # 新决策模板
```

**Step 2: ADR 模板** `docs/adr/TEMPLATE.md`

```markdown
---
status: proposed | accepted | deprecated | superseded
date: YYYY-MM-DD
deciders: [决策者]
consulted: [被咨询人]
---

# [标题]

## 背景

为什么需要做这个决策？上下文是什么？

## 选项

### 选项 1: [方案 A]

- 优点: ...
- 缺点: ...
- 成本: ...

### 选项 2: [方案 B]

- 优点: ...
- 缺点: ...
- 成本: ...

## 决策

选择方案 [X]，理由:

1. ...
2. ...
3. ...

## 影响

- 正面: ...
- 负面: ...
- 迁移路径: ...

## 关联

- PRD: `PRD.md#section`
- 代码: `src/xxx/`
- 前一 ADR: `adr/001-xxx.md`
```

**Step 3: 创建模式文件** `docs/patterns.md`

```markdown
# Employee #1 — 可复用模式

## 模式 1: 进程内 Agent 嵌入

在 Electron 主进程中直接创建 Pi AgentSession，避免子进程/IPC 开销。

适用场景: 需要 Agent 能力且不介意 Agent 故障影响主进程稳定性
不适用: 需要独立进程隔离的场景（见 O5 Worktree 隔离）

示例:
```typescript
const session = await createAgentSession({ model, tools, cwd });
```

## 模式 2: 路由注册 (Registry Pattern)

server.ts 使用 registry 模式注册路由处理器。

适用场景: 需要模块化 HTTP 路由管理

示例:
```typescript
registerHandler((ctx, req, res) => handlePath(ctx, req, res));
```

## 模式 3: 事件桥接

AgentSession 事件通过 IPC 桥接到渲染进程。

适用场景: 需要将 Agent 端事件实时展现到 UI

示例:
```typescript
this.session.subscribe((event) => bridge.emit('e1:event', event));
```
```

**Step 4: SSOT 层级规则**
```markdown
# SSOT 层级 (Source of Truth)

| 层级 | 文件 | 内容 | 变更频率 |
|------|------|------|---------|
| L1 | PRD.md | 产品需求、功能列表 | 月度 |
| L2 | docs/adr/*.md | 架构决策及理由 | 按需 |
| L3 | docs/patterns.md | 可复用编码模式 | 按需 |
| L4 | 各 SKILL.md | 操作流程和约定 | 按需 |
| L5 | 代码注释 + 类型 | 实现细节 | 每日 |

冲突解决: L1 > L2 > L3 > L4 > L5
```

#### 文件清单
| 操作 | 路径 | 说明 |
|------|------|------|
| ★ 新建 | `docs/adr/README.md` | ADR 使用说明 |
| ★ 新建 | `docs/adr/TEMPLATE.md` | ADR 模板 |
| ★ 新建 | `docs/adr/001-in-process-pi-sdk.md` | 已有决策记录 |
| ★ 新建 | `docs/adr/002-seven-strategies.md` | 已有决策记录 |
| ★ 新建 | `docs/adr/003-http-api-over-websocket.md` | 已有决策记录 |
| ★ 新建 | `docs/patterns.md` | 可复用模式文档 |

---

## 五、P3 — 架构优化

---

### O10. server.ts 再拆分

**当前**: 1,241 行，WebSocket 处理和工具函数仍在 server.ts
**优化**: 拆分 WebSocket 到 `routes/ws.ts`，提取中间件到 `middleware/`

**具体拆分**:
```
server.ts (600行) →              routes/ws.ts (200行)
  listen()                         ws.on('connection')
  registerRoutes()                 ws.on('message')
  event forwarding                 认证检查
  lifecycle                        prompt 处理
                               →  middleware/ (300行)
                                  requireAuth.ts
                                  collectBody.ts
                                  saveHelper.ts (saveProviders, saveAssistants 等)
                                  cors.ts
```

### O11. 消除 inline import

**当前**: 8 处 `await import()`，其中 3 处合理的 Electron 依赖保留，5 处可改为 top-level

**待消除**:
```typescript
// ❌ 可改为 top-level
// agent-service.ts:163 — await import('fs')
// server.ts:58 — await import('./provider-pool')
// server.ts:1190 — await import('./provider-pool')

// ✅ 合理保留（Electron 依赖，测试环境不能 top-level）
// provider-pool.ts:178,196 — await import('@process/utils/initStorage')
// provider-pool.ts:209 — await import('@process/utils/utils')
```

---

## 六、优先级路线图

### 快速胜利（1-2 天）

| # | 优化项 | 工作量 | 核心文件数 | 影响 |
|---|--------|--------|-----------|------|
| O11 | 消除 inline import | 0.5天 | 3 | 代码质量 |
| O10 | server.ts 再拆分 | 1天 | 5 | 可维护性 |
| O9 | SSOT 决策体系 | 1天 | 6 | 长期架构健康 |
| O6 | TDD Gate | 1-2天 | 4 | 质量保障 |

### 核心升级（2-5 天）

| # | 优化项 | 工作量 | 核心文件数 | 影响 |
|---|--------|--------|-----------|------|
| O2 | Markdown 渲染 | 2-3天 | 4 | **用户直接感知** |
| O4 | Reviewer Agent | 2-3天 | 7 | Agent 质量 |
| O1 | 自动更新 | 1-2天 | 5 | 用户体验 |
| O3 | 图标库替换 | 3-5天 | 30+ | 视觉一致性 |

### 深度工程（3-8 天）

| # | 优化项 | 工作量 | 核心文件数 | 影响 |
|---|--------|--------|-----------|------|
| O7 | 统一 SQLite | 3-5天 | 10 | 数据层统一 |
| O5 | Worktree 隔离 | 3-5天 | 5 | 并行安全 |
| O8 | 遥测分析 | 2-3天 | 5 | 数据驱动 |

---

## 七、总体结论

| 项目 | 评分 | 最强项 | 最弱项 |
|------|------|--------|--------|
| **Agent 编排** | ⭐⭐⭐⭐⭐ | 7 策略 + Pi SDK 内嵌 | 缺独立审查角色 |
| **桌面体验** | ⭐⭐⭐ | 功能完整 | 缺自动更新 / Markdown 弱 |
| **工程化** | ⭐⭐⭐⭐ | 测试覆盖好 | 缺 SSOT / 遥测 |
| **架构** | ⭐⭐⭐⭐ | 路由拆分良好 | 遗留 inline import |

**最紧迫**: O1 自动更新 + O2 Markdown 渲染 — 用户直接感知的功能缺陷
**最有价值**: O4 Reviewer Agent + O6 TDD Gate — 提升 Agent 输出质量
**最长期**: O7 统一数据库 + O9 SSOT — 保障可持续性
