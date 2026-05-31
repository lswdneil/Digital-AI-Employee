# Employee #1 主题背景重设计 — 需求文档

## 概述

Employee #1（1号员工）桌面应用内置 **9 套 CSS 主题**，每套主题包含：
- **Light / Dark 双模式** 颜色变量
- **一张封面图**（在设置页面的主题选择器中展示）

当前主题使用旧 AionUI 的封面图，需要重新设计替换。

---

## 技术规范

### 封面图片要求

| 属性 | 规格 |
|------|------|
| **格式** | PNG |
| **尺寸** | 300×200 px（宽高比 3:2） |
| **色彩空间** | sRGB |
| **最大文件** | < 200KB |
| **风格** | 扁平插画 / 渐变抽象 / 低多边形。**不含文字** |
| **文件命名** | `{theme-id}.png`（见下方各主题） |

### CSS 变量结构

每套主题需要定义两套 CSS 变量（`:root[data-theme="light"]` 和 `:root[data-theme="dark"]`），覆盖以下分类：

| 分类 | 变量数 | 说明 |
|------|--------|------|
| **Primary Colors** | 6 | 主色调、浅色变体、深色变体 |
| **Brand Colors** | 5 | 品牌色、背景、悬停 |
| **Backgrounds** | 10+ | `--color-bg-1` ~ `--bg-10`，从亮到暗渐变 |
| **Text Colors** | 4 | 主要文字、次要文字、禁用文字 |
| **Border Colors** | 3 | 边框颜色渐变 |
| **Semantic Colors** | 4 | success / warning / error / info |
| **Interactive States** | 2 | hover / active 背景色 |
| **Fill Colors** | 5 | 填充色、对话框背景等 |

**参考文件**: `presets/default.css` 包含全部变量列表。

---

## 9 套主题详情

### 1. Default（默认主题）
| 属性 | 值 |
|------|-----|
| **ID** | `default-theme` |
| **封面** | `default-theme.png` |
| **风格定位** | 专业、干净、企业级 |
| **色调方向** | **蓝紫色系** — 主色 `#165dff`，品牌 `#7583b2` |
| **Light 氛围** | 明亮白底，浅灰背景层 |
| **Dark 氛围** | 深灰底，蓝紫点缀 |
| **封面图建议** | 蓝色渐变 + 几何线条，简洁科技感 |
| **当前封面** | ❌ 旧 AionUI 紫灰色块 |

### 2. Misaka Mikoto Theme（御坂美琴）
| 属性 | 值 |
|------|-----|
| **ID** | `misaka-mikoto-theme` |
| **封面** | `misaka-mikoto-theme.png` |
| **风格定位** | 动漫角色主题、活力 |
| **色调方向** | **黄棕系** — 主色 `#d4a017` |
| **Light 氛围** | 暖米白底，金色点缀 |
| **Dark 氛围** | 深棕底，琥珀色高亮 |
| **封面图建议** | 棕色/金色闪电纹样 + 暖色渐变 |
| **当前封面** | ❌ 旧角色图 |

### 3. Hello Kitty
| 属性 | 值 |
|------|-----|
| **ID** | `hello-kitty` |
| **封面** | `hello-kitty.png` |
| **风格定位** | 可爱、粉嫩、少女 |
| **色调方向** | **粉色系** — 主色 `#ff6b9d` |
| **Light 氛围** | 粉白底，柔美 |
| **Dark 氛围** | 深粉紫底 |
| **封面图建议** | 粉色渐变 + 圆润装饰元素 |
| **当前封面** | ❌ 旧角色图 |

### 4. Retro Windows（复古 Windows）
| 属性 | 值 |
|------|-----|
| **ID** | `retro-windows` |
| **封面** | `retro-windows.png` |
| **风格定位** | 怀旧、像素风、Windows 95/XP 复古 |
| **色调方向** | **青绿/灰色系** — 主色 `#3a6ea5` |
| **Light 氛围** | 经典灰绿界面 |
| **Dark 氛围** | 深色终端风格 |
| **封面图建议** | 像素风格窗口元素 + 复古蓝绿渐变 |
| **当前封面** | ❌ 旧 Windows 主题图 |

### 5. Y2K 电子账本
| 属性 | 值 |
|------|-----|
| **ID** | `retroma-y2k-jp-v42-pure` |
| **封面** | `y2k-ledger-cover.png` |
| **风格定位** | Y2K 千禧风、霓虹、数字感 |
| **色调方向** | **紫/蓝/粉渐变** |
| **Light 氛围** | 浅紫底，霓虹点缀 |
| **Dark 氛围** | 深紫黑底，荧光色高亮 |
| **封面图建议** | 霓虹渐变 + 数字/网格元素 |
| **当前封面** | ❌ 旧账本风格图 |

### 6. Retroma Obsidian Book（黑曜石之书）
| 属性 | 值 |
|------|-----|
| **ID** | `retroma-obsidian-book` |
| **封面** | `obsidian-book-cover.png` |
| **风格定位** | 暗黑幻想、魔法书、神秘 |
| **色调方向** | **深紫/金** — 主色 `#8b5cf6` |
| **Light 氛围** | 深色阅读模式 |
| **Dark 氛围** | 纯黑底，紫金点缀 |
| **封面图建议** | 深色纹理 + 金色装饰线条 |
| **当前封面** | ❌ 旧书本纹理图 |

### 7. Discourse Horizon（话语地平线）
| 属性 | 值 |
|------|-----|
| **ID** | `discourse-horizon` |
| **封面** | `discourse-horizon.png`（需新建）|
| **风格定位** | 现代、学术、对话感 |
| **色调方向** | **蓝绿系** — 主色 `#0891b2` |
| **Light 氛围** | 清爽蓝白 |
| **Dark 氛围** | 深海蓝底 |
| **封面图建议** | 水平渐变的蓝色/青色，地平线意象 |
| **当前封面** | ❌ **无封面图**（使用默认占位图）|

### 8. Glittering Input Field（闪耀输入框）
| 属性 | 值 |
|------|-----|
| **ID** | `glittering-input-field` |
| **封面** | `glittering-input-field.png`（需新建）|
| **风格定位** | 炫光、科技感、动态感 |
| **色调方向** | **黑/金/白** — 主色 `#f59e0b` |
| **Light 氛围** | 白底，金色高亮 |
| **Dark 氛围** | 黑底，金色/白色发光 |
| **封面图建议** | 闪烁星光效果 + 深色背景 |
| **当前封面** | ❌ **无封面图**（使用默认占位图）|

### 9. Pi Teal（Pi 品牌色）
| 属性 | 值 |
|------|-----|
| **ID** | `pi-teal` |
| **封面** | `pi-teal.png`（需新建）|
| **风格定位** | Employee #1 品牌色、专业、信任感 |
| **色调方向** | **Teal 青绿色** — 主色 `#5a8080` |
| **Light 氛围** | 浅青绿底，自然柔和 |
| **Dark 氛围** | 深青绿底，沉稳 |
| **封面图建议** | 青绿色渐变 + 简约几何 |
| **当前封面** | ❌ **无封面图**（使用默认占位图）|

---

## 输出交付物

### 需提供的 9 个文件

| 文件名 | 对应主题 | 备注 |
|--------|---------|------|
| `default-theme.png` | Default | 替换现有旧图 |
| `misaka-mikoto-theme.png` | Misaka Mikoto | 替换 |
| `hello-kitty.png` | Hello Kitty | 替换 |
| `retro-windows.png` | Retro Windows | 替换 |
| `y2k-ledger-cover.png` | Y2K 电子账本 | 替换 |
| `obsidian-book-cover.png` | Obsidian Book | 替换 |
| `discourse-horizon.png` | Discourse Horizon | **新建** — 当前无图 |
| `glittering-input-field.png` | Glittering Input Field | **新建** — 当前无图 |
| `pi-teal.png` | Pi Teal | **新建** — 当前无图 |

### 放入路径

所有文件放入 `src/AionUi/packages/desktop/src/renderer/assets/themes/`。

### 代码集成

接收设计师交付的 9 个 PNG 文件后，需要更新 `themeCovers.ts`：

- 为 `discourse-horizon`、`glittering-input-field`、`pi-teal` 三个主题**添加 import**
- 将 `piTealCover` 的默认占位图替换为实际导入

---

## 设计原则

1. **功能优先** — 封面图仅作为主题选择器中的视觉预览，不应干扰 CSS 颜色变量的可读性
2. **风格写意** — 使用渐变、抽象形状、低多边形而非具体插图
3. **不含文字** — 封面图上不出现任何文字（主题名称在 UI 中已显示）
4. **双模式兼容** — 封面图使用中性/渐变背景，在 Light/Dark 模式下均能清晰显示
5. **品牌一致** — 保持 Employee #1 / SPEC.AI 的整体视觉语言
