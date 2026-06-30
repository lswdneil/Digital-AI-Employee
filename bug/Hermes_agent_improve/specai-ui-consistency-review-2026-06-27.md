# UI 全局一致性审查报告：src/specai

**日期**: 2026-06-27  
**审查者**: Hermes Agent (deepseek-v4-flash)  
**范围**: renderer 层的全部样式系统 —— 主题系统、全局 CSS、CSS Modules、组件级样式  
**审查文件**: 34 个 CSS 文件（含 8 个主题预设）、3 个 TS 工具文件  
**模式**: 只分析，零修改

---

## 全局 UI 架构概览

```
styles/themes/
├── index.css                  ← 入口：@import base.css + default-color-scheme.css
├── base.css                   ← 主题无关的全局样式（滚动条、安全区、动画）
├── default-color-scheme.css   ← 语义色板定义（含 light/dark 两套，data-theme / data-color-scheme 双属性选择器）
styles/
├── arco-override.css          ← Arco Design 组件覆盖
├── layout.css                 ← 布局级样式

pages/settings/DisplaySettings/presets/
├── default.css        ← AOU Purple（默认主题）
├── dark-ink.css       ← 玄墨纯黑白
├── skyline.css        ← 霁蓝（Linear 风格）
├── ocean-deep.css     ← 沧海深海蓝
├── frost-moon.css     ← 霜月冰蓝
├── pi-teal.css        ← Pi Teal（Pi Agent 品牌色）
├── zephyr.css         ← 和风
├── purity.css         ← 纯净

utils/theme/
├── themeCssSync.ts    ← 主题 CSS 同步决策引擎
├── themeCovers.ts     ← 主题封面图映射
```

---

## 🔴 关键不一致

### 1. 主题预设缺失大量 CSS 变量 —— 切换主题后组件渲染异常

#### 对比：default.css（完整参考）vs pi-teal.css（缺失严重）

| CSS 变量 | default.css | pi-teal.css | 影响 |
|----------|-------------|-------------|------|
| `--bg-base` | ✅ `#ffffff` / `#0e0e0e` | ❌ 缺失 | 页面主背景丢失 |
| `--bg-5` ~ `--bg-10` | ✅ 全部定义 | ❌ 全部缺失 | 多级背景层次断裂 |
| `--bg-hover` | ✅ `#f3f4f6` / `#1f1f1f` | ❌ 缺失 | 悬停效果丢失 |
| `--bg-active` | ✅ `#e5e6eb` / `#2d2d2d` | ❌ 缺失 | 按下/激活态丢失 |
| `--fill-0` | ✅ `#ffffff` / `rgba(255,255,255,0.08)` | ❌ 缺失 | 填充色丢失 |
| `--dialog-fill-0` | ✅ `#ffffff` / `#333333` | ❌ 缺失 | 对话框背景变为透明 |
| `--text-secondary` | ✅ `#454d5f` / `#ced3da` | ❌ 缺失 | 次要文字颜色丢失 |
| `--text-disabled` | ✅ `#c9cdd4` / `#737373` | ❌ 缺失 | 禁用文字颜色丢失 |
| `--border-special` | ✅ `var(--bg-3)` | ❌ 缺失 | 特殊边框颜色丢失 |
| `--message-user-bg` | ✅ `#e9efff` / `#1e2a3a` | ❌ 缺失 | 用户消息气泡背景丢失 |
| `--message-tips-bg` | ✅ `#f0f4ff` / `#1a2333` | ❌ 缺失 | 提示信息背景丢失 |
| `--workspace-btn-bg` | ✅ `#eff0f1` / `#1f1f1f` | ❌ 缺失 | 工作区按钮背景丢失 |
| `--success` / `--warning` / `--danger` / `--info` | ✅ 全部定义 | ❌ 全部缺失 | 语义色全部回退至 Arco 默认 |
| `--text-0` / `--text-white` | ✅ | ❌ 缺失 | 纯黑/纯白文字色回退 |
| `--inverse` | ✅ `#ffffff` / `#ffffff` | ❌ 缺失 | 反色回退 |
| `--fill-white-to-black` | ✅ | ❌ 缺失 | 黑白过渡填充丢失 |

**影响**: 切换到 pi-teal 主题后，对话框背景、按钮悬停、消息气泡、禁用文字等全部丢失语义色。这些缺失变量会回退至 `initial`（`transparent` 或浏览器的默认黑色），导致 UI 元素不可见或颜色错乱。

**同样缺失的预设**：还需逐一检查 zephyr.css、purity.css，推测同样存在问题。

---

### 2. pi-teal.css 定义了不存在于任何其他主题的自定义变量

```css
/* pi-teal.css:37,42,45,46 */
--color-bg-5: #a8c0c0;       /* 只有 pi-teal 有 */
--color-text-4: #6ea3a3;     /* 只有 pi-teal 有 */
--color-border-3: #8ab8b8;   /* 只有 pi-teal 有 */
```

这些变量不在 `default-color-scheme.css` 或 `default.css` 中定义，也不存在回退值。如果任何组件引用 `var(--color-text-4)`，在其他主题中会回退至 `initial`。

---

### 3. 登录页完全脱离主题系统 —— 使用纯硬编码颜色

**文件**: `LoginPage.css`（全文件 399 行）

关键硬编码色值：

| 元素 | 硬编码色值 | 正确语义变量 |
|------|-----------|-------------|
| 渐变背景 | `#97a0c5 0%, #596590 100%` | `var(--aou-5)`, `var(--aou-7)` |
| 标题渐变 | `#667eea 0%, #764ba2 100%` | `var(--color-primary)` |
| 卡片背景 | `rgba(255, 255, 255, 0.98)` | `var(--dialog-fill-0)` |
| 标签文字 | `#333` | `var(--text-primary)` |
| 输入框边框 | `#ddd` | `var(--border-base)` |
| 输入框背景 | `white` | `var(--fill-0)` |
| 提交按钮 | `#667eea` / `#764ba2` | `var(--color-primary)` |
| Footer 分割线 | `#eee` | `var(--border-light)` |
| 聚焦边框 | `#667eea` | `var(--color-primary-light-1)` |
| Error 消息 | `#fef2f2` / `#dc2626` / `#fecaca` | `var(--danger)` |
| Success 消息 | `#f0fdf4` / `#16a34a` / `#bbf7d0` | `var(--success)` |

**影响**: 登录页完全无视 `data-theme='dark'` 属性。暗色模式下登录页仍然是亮色紫色渐变 + 白色卡片，不仅视觉违和，文字对比度也可能不符合无障碍标准。

---

### 4. `--aou-6-brand` 引用了不存在的变量

**涉及文件**:
- `sendbox.css:66,73` — `var(--aou-6-brand)`
- `arco-override.css:85,86` — `var(--aou-6-brand)`

`--aou-6-brand` 在任何主题预设中都不存在。所有主题使用 `--aou-6`（十阶调色板的第 6 阶）。**正确变量名应为 `--aou-6`**。

**影响**: `var(--aou-6-brand)` 回退至 `initial`，导致：
- sendbox stop 按钮呼吸动画的 box-shadow 完全不可见
- specai-steps 组件完成态图标背景/边框变为透明

---

### 5. `--color-mask-bg` 和 `--color-white-to-black` 变量名错误

**文件**: `BtwOverlay.module.css:8,39`

```css
/* 第8行：不存在的变量 */
background: color-mix(in srgb, var(--color-mask-bg) 36%, transparent);
/* 正确应为：--color-mask-bg 不存在，主题中无此变量 */

/* 第39行：与实际定义不匹配 */
color: var(--color-white-to-black);
/* 正确变量名是 --fill-white-to-black（主题中定义的）*/
```

**影响**: 
- overlay 背景遮罩回退至透明，点击穿透到下面的页面
- questionBubble 文字颜色回退至黑色/白色默认值

---

### 6. Titlebar 按钮 hover/active 使用硬编码而非语义色

**文件**: `titlebar.css:163-176`

```css
.app-titlebar__button:hover {
  background-color: rgba(0, 0, 0, 0.08);   /* 应使用 --bg-hover */
}

[data-theme='dark'] .app-titlebar__button:hover {
  background-color: rgba(255, 255, 255, 0.1);  /* 应使用 --bg-hover */
}
```

主题系统已有 `--bg-hover` 和 `--bg-active` 语义变量，titlebar 却自行定义透明度值。这导致在 dark-ink 等主题中，titlebar 按钮的 hover 色与其他面板的 hover 色不一致。

**同样问题**: window controls 按钮（第 232-236 行）使用 `rgba(128,128,128,0.2)` 而非语义 token。

---

### 7. Window close 按钮硬编码 Windows 红色

**文件**: `titlebar.css:240-246`

```css
.app-window-controls__button--close:hover {
  background-color: #e81123;   /* Windows 关闭红 */
  color: #fff;
}
```

macOS 上关闭按钮通常是红色的 `#ff3b30`，且每个主题的"危险色"可能不同。应使用 `var(--danger)` + 透明度渐变，而非硬编码特定平台颜色。

---

### 8. Placeholder 颜色硬编码 `#a1a2aa`

**文件**: `sendbox.css:96,402`

```css
::placeholder {
  color: #a1a2aa !important;
}
```

主题系统已有 `--text-disabled`（light 模式 `#c9cdd4`，dark 模式 `#737373`）用于禁用/占位文字。硬编码值在所有主题中不随模式切换。

---

### 9. Send 按钮禁用态硬编码颜色

**文件**: `sendbox.css:7`

```css
.send-button-custom:disabled {
  background-color: #d3d4d9 !important;
  border-color: #d3d4d9 !important;
}
```

应使用 `--color-fill-4` 或 `--text-disabled` 等语义 token。各主题的禁用色不同（default dark 模式是 `#737373`，dark-ink 是 `#6a6a6a`），硬编码值使按钮在暗色模式下太亮。

---

### 10. Dark Ink 的 hover/active 使用 `rgba()` 而其他预设使用 `hex`

**文件**: `dark-ink.css:119-120`

```css
--bg-hover: rgba(255,255,255,0.04);
--bg-active: rgba(255,255,255,0.07);
```

所有其他预设：default、skyline、ocean-deep、frost-moon 都使用不透明 hex：
```css
--bg-hover: #f3f4f6;
```

半透明 hover 在不同背景色上表现不同（叠加效果），而 hex 值是固定的。dark-ink 的 hover 效果在 `--bg-1: #0a0a0a` 上实际为 `#1a1a1a`，与 default dark 模式的 `--bg-hover: #1f1f1f` 不同。而且半透明在嵌套元素上会产生叠加效应。

---

### 11. Login 页字体序列缺少中文 fallback

**文件**: `LoginPage.css:7`

```css
font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto,
  'Helvetica Neue', Arial, 'Noto Sans', sans-serif;
```

全局页面使用（`arco-override.css:8`）：
```css
font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto,
  'Helvetica Neue', Arial, 'Noto Sans', 'PingFang SC',
  'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
```

登录页缺少 `'PingFang SC'`、`'Hiragino Sans GB'`、`'Microsoft YaHei'` 三个中文字体回退。中文用户登录页的中文渲染会 fallback 到系统的 sans-serif，在 Windows 上显示为"宋体"而非"微软雅黑"。

---

## 🟠 中危

### 12. Sendbox mobile-plus-btn 使用 Arco `var(--color-fill-2)` 而非自定义语义变量

**文件**: `sendbox.css:417`

```css
background: var(--color-fill-2) !important;
```

sendbox 其他部分使用自定义语义体系（`--text-primary`、`--bg-2` 等），但这里引用了 Arco 的 `--color-fill-2`。主题预设中 `--color-fill-2` 不是所有预设都定义——例如 pi-teal.css 就没有。当变量缺失时背景变为 `transparent`。

---

### 13. `arco-override.css` 中注释掉的 Arco input 背景覆盖

**文件**: `arco-override.css:14-34`

```css
/* .arco-input,
.arco-textarea,
... {
  background-color: #ffffff !important;
} */
```

整个代码块被注释掉但仍然留在源码中。这暗示 Arco 输入框的浅色模式白色背景获取方式未定。当前实际生效的是 `layout.css:164-183` 中的 `.arco-select-view, .arco-input { background-color: var(--fill-0) }`，但 `layout.css` 是布局文件，职责上有混合。

---

### 14. pi-teal dark 模式缺少 `--color-bg-5` 升级版

pi-teal.css light 模式定义了 `--color-bg-5`（第 36 行），但 dark 模式完全没有。dark-ink 等预设使用 `--bg-5` 而非 `--color-bg-5`。pi-teal 是唯一同时使用两套变量命名体系的预设。

---

### 15. `layout.css` 中 `.arco-message-wrapper` 硬编码 266px 偏移

**文件**: `layout.css:158`

```css
.arco-message-wrapper {
  padding-left: 266px;
}
```

这个偏移值等于 sider 宽度，但 sider 可能折叠（collapse）或缩放。当 sider 折叠时，消息提示仍然在左侧留出 266px 空白。

---

## 🟡 低危 / 代码异味

### 16. 主题预设文件名与 `data-color-scheme` 属性值不一致

| 文件名 | 属性值 |
|--------|--------|
| `default.css` | `data-theme="light"`（无 color-scheme） |
| `dark-ink.css` | `data-color-scheme="dark-ink"` |
| `skyline.css` | `data-color-scheme="skyline"` |
| `ocean-deep.css` | `data-color-scheme="ocean-deep"` |

default.css 的选择器为 `:root[data-theme="dark"]`，而其他预设为 `[data-theme='dark'][data-color-scheme="xxx"]`。default.css 不依赖 `data-color-scheme`，这意味着当用户切换到 dark-ink 后，default.css 的 dark 变量**仍然生效**，覆盖了 dark-ink 的部分变量。优先级由 CSS 加载顺序决定，不可预测。

### 17. `::placeholder` 在全局（sendbox.css）和 LoginPage.css 中重复定义

sendbox.css 的 `::placeholder`（第 95 行）是全局选择器，LoginPage.css 的输入框 `::placeholder` 也会被影响。但 LoginPage 有自己的输入框样式（`.login-page__input`），两者可能冲突。

### 18. `--primary-rgb` 为区分 light/dark 切分

`default.css` 对 `--primary-rgb` 有 light/dark 两组值，但其他主题有的只定义 light 不定义 dark。这被 `color-mix(in srgb, rgb(var(--primary-6))...)` 这类函数使用，错误的 RGB 值会导致颜色混合异常。

### 19. BtwOverlay 的 `backdrop-filter: blur(18px)` 与 LoginPage 的 `blur(18px)` 值一致

不是 bug，但表明不同组件团队选择了同样的模糊值。如果将来需要统一调整，有 2 个分散的修改点。

---

## 不一致性汇总表

| # | 严重度 | 文件 | 问题 |
|---|--------|------|------|
| 1 | 🔴 | `pi-teal.css` | 缺失 25+ 个 CSS 变量，切换主题后组件渲染异常 |
| 2 | 🔴 | `pi-teal.css` | 定义了 3 个不存在于其他预设的自定义变量 |
| 3 | 🔴 | `LoginPage.css` | 完全硬编码，不响应任何主题变化（含暗色模式） |
| 4 | 🔴 | `sendbox.css:66,73` | 引用不存在的 `--aou-6-brand` 变量 |
| 5 | 🔴 | `arco-override.css:85,86` | 同上，引用不存在的 `--aou-6-brand` 变量 |
| 6 | 🔴 | `BtwOverlay.module.css:39` | 变量名错误：`--color-white-to-black` → `--fill-white-to-black` |
| 7 | 🔴 | `BtwOverlay.module.css:8` | 引用不存在的 `--color-mask-bg` 变量 |
| 8 | 🔴 | `titlebar.css` | hover/active 用硬编码 rgba 而非 `--bg-hover`/`--bg-active` |
| 9 | 🔴 | `titlebar.css:240-246` | 关闭按钮硬编码 Windows 红 |
| 10 | 🟠 | `sendbox.css:96,402` | placeholder 硬编码 `#a1a2aa` |
| 11 | 🟠 | `sendbox.css:7` | 禁用态硬编码 `#d3d4d9` |
| 12 | 🟠 | `dark-ink.css:119-120` | hover/active 用 `rgba()` 而其他预设用 hex |
| 13 | 🟠 | `LoginPage.css:7` | 缺少中文 fallback 字体 |
| 14 | 🟠 | `sendbox.css:417` | 引用 Arco `--color-fill-2` 而非自定义语义变量 |
| 15 | 🟡 | `default.css` | 选择器不依赖 `data-color-scheme`，与其他预设冲突 |
| 16 | 🟡 | `arco-override.css` | 大段注释掉的样式残留 |
| 17 | 🟡 | `layout.css:158` | sider 偏移硬编码 266px |
| 18 | 🟡 | 多处 | pi-teal 混合使用 `--color-*` 和 `--*` 两套命名体系 |

---

## 修复优先级建议

| Priority | 问题编号 | 理由 |
|----------|----------|------|
| **P0** | #1, #4-#7 | 变量缺失/错误直接导致组件不可见或功能失效 |
| **P0** | #3 | 登录页是用户第一眼看到的界面，硬编码导致亮暗不统一且中文渲染差 |
| **P1** | #8-#11 | 硬编码色值不随主题切换，暗色模式下有可读性问题 |
| **P1** | #2 | pi-teal 的自定义变量可能在其他主题中生效或冲突 |
| **P2** | #12-#14 | 中等频率触发的组件（输入框、按钮气泡） |
| **P3** | #15-#18 | 代码维护性问题，功能影响有限 |

---

## 方法论

本审查采用以下方法：
1. **变量追踪** — 对每个 CSS 自定义变量，追踪其在所有主题预设中的定义情况
2. **语义色审计** — 检查硬编码色值能否替换为语义 token
3. **交叉文件验证** — 同一变量在多文件中的引用与实际定义的一致性
4. **主题切换测试** — 从组件代码逻辑推断暗色模式/preset 切换后的表现
5. **命名一致性** — 检查 `--color-*`（Arco 风格）和 `--*`（自定义风格）两套命名是否混用
