# 1号员工 UI 规范（Brand UI Guidelines）

> 目标：整个 APP 所有界面遵循**唯一品牌文化**。本文档是唯一权威；新代码必须遵守，旧代码按此迁移。
> 配套机制：`uno.config.ts` 语义快捷类 + `scripts/audit-ui.js` 反模式检查。

## 1. 品牌语言（Brand Language）

- **主色**：`--primary-6`（品牌红褐，深色 `#c25b43` / 浅色 `#a8432e`）——按钮、选中态、强调。
- **中性层级**：`--bg-1`（页面底）< `--bg-2`（卡片）< `--bg-3`（hover/分隔）。卡片比底色深一级，hover 再深一级。
- **语义 token 优先**：禁止硬编码 hex/rgb（`#fff`、`rgba(0,0,0,…)` 等）。用 `bg-*` / `text-t-*` / `border-arco-*` / `rgb(var(--N-6))`。

## 2. 卡片语言（唯一卡片样式）

| 态 | 类 | 效果 |
|---|---|---|
| 默认 | `card` | `bg-2 + rd-12px + border-arco-2`（实色底、细边框、12px 圆角） |
| hover | 内嵌于 `card` | `hover:bg-3 + hover:border-arco-3`（**加深，不白框、不消失**） |
| 选中 | `card-selected` | `bg-primary-1 + border-primary-5` |

**规则**：
- 所有"可点击/可展开"的卡片一律用 `card`（或 `card-selected` 组合）。
- **禁止**手写 `hover:border-[var(--color-border-3)]`（白框）、`hover:bg-[var(--color-bg-2)]`（hover 消失）、`rounded-24px` 等不一致圆角。
- 卡片内可点行 hover 用 `row-hover`（`hover:bg-fill-2`）。

## 3. 按钮语言

| 类型 | 类 | 用途 |
|---|---|---|
| 主按钮 | `btn-primary`（或 Arco `type='primary'`） | 主要操作（新增/导入/提交）——品牌橙 |
| 次按钮 | Arco `type='secondary'` | 次要操作 |
| 文字按钮 | Arco `type='text'` | 行内操作 |

**规则**：主操作必须是品牌橙（Arco primary 或 `btn-primary`），**禁止默认灰色按钮承担主操作**。

## 4. 页面标题

- 设置页/功能页统一用 `SettingsPageWrapper title={...}`（h2 20px）。
- **禁止**页面内再写独立大标题（h2 28px 等）——页级标题唯一。

## 5. 间距与工具行

- 卡片内工具行（标题/搜索/按钮）用 `card-toolbar`（`flex items-center justify-between gap-12px mb-16px`）。
- 组件之间**禁止贴靠**（如搜索框贴横线）——至少 12px 间距。

## 6. 交互反馈

- 所有可交互元素 hover 有明确反馈（背景加深或边框微亮），**不消失、不出现突兀白框**。
- 点击有 tactile 反馈（Arco 默认）。

## 7. 防复发审计

`node scripts/audit-ui.js` 扫描反模式，任何命中即视为 bug：

```bash
# 扫描全项目反模式（白框 hover / hover 消失 / 硬编码色 / 非统一圆角）
node scripts/audit-ui.js
```

| 反模式 | 原因 |
|---|---|
| `hover:border-[var(--color-border-3)]` | 白框 |
| `hover:!bg-[var(--color-bg-2)]` | hover 消失 |
| `#fff` / `rgba(0,0,0` / `#e81123` 等硬编码 | 非语义色 |
| `rounded-2[0-9]px` | 圆角不统一（除胶囊按钮） |
| 页面内独立 28px 大标题 | 与页级标题冲突 |
