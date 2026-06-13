# Lesson: Electron 渲染进程中使用 Node.js API 导致白屏

## 问题

在 1号员工 的 React 设置页面组件 `PhoneSettings.tsx` 中，`useEffect` 内调用了 `process.cwd()`。

这段代码虽然写在 `useEffect`（组件渲染后执行）中，但在 Electron 的渲染进程中，**没有 ErrorBoundary 包裹时，`useEffect` 内的未捕获异常会导致整个 React 组件树崩溃 → 全白屏**。

## 根因

1. Electron 启用 `contextIsolation: true`（安全默认）后，渲染进程的 `process` 全局对象是受限的 Electron polyfill，**没有 `cwd()` 方法**
2. 调用 `process.cwd()` 抛 `TypeError: process.cwd is not a function`
3. 该错误没有被任何 `ErrorBoundary` 捕获，冒泡到根组件导致崩溃
4. 应用表现为"白屏"（无 UI 渲染）

## 修复

```typescript
// ❌ 错误 — 渲染进程没有 process.cwd()
setWorkspaceRoot(process.cwd() || '');

// ✅ 正确 — 可选链 + try-catch 兜底
try { setWorkspaceRoot(String((process as any)?.cwd?.() || '')); } catch {}
```

## 后续如何规避

### 规则 1: 渲染进程禁止直接使用 Node.js API

在启用了 `contextIsolation` 的 Electron 应用中，**渲染进程不直接访问 Node.js API**。需要通过以下方式：

- **IPC bridge**（推荐）：通过 `contextBridge` 暴露的 API 调用主进程功能
- **安全检测**：当必须使用 `process` 时，用可选链 `(process as any)?.cwd?.()` 避免崩溃

### 规则 2: 每个懒加载页面组件需要 ErrorBoundary

`React.lazy` + `<Suspense>` 只能捕获**模块加载错误**，不能捕获**渲染错误**。需要使用 `componentDidCatch` / `getDerivedStateFromError` 包裹：

```tsx
class PageErrorBoundary extends React.Component<{children:React.ReactNode}, {error:Error|null}> {
  state = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[Page] render error:', error); }
  render() {
    if (this.state.error) return <ErrorFallback error={this.state.error} />;
    return this.props.children;
  }
}
```

### 规则 3: 主进程 vs 渲染进程 API 清单

| API | 主进程 | 渲染进程 (contextIsolation) |
|-----|--------|---------------------------|
| `process.cwd()` | ✅ 可用 | ❌ 不存在 |
| `process.env` | ✅ 可用 | ❌ 不存在（需要预加载注入） |
| `require()` | ✅ 可用 | ❌ 不存在 |
| `fs` 模块 | ✅ 可用 | ❌ 不存在 |
| `path` 模块 | ✅ 可用 | ❌ 不存在 |
| `electron` 模块 | ✅ `import` | ❌ 需通过 `contextBridge` |
| `fetch` | ✅ 可用 | ✅ 可用（Chromium 原生） |
| `setTimeout` | ✅ 可用 | ✅ 可用 |
| 浏览器标准 API | ✅ 可用 | ✅ 可用 |

### 规则 4: 代码审查要点

审查新添加的设置页/组件时，检查：

1. ❌ 是否有 `process.cwd()`、`require()`、`fs.xxx()`、`electron.xxx` 等渲染进程不安全调用
2. ❌ 是否有未包裹 ErrorBoundary 的 `React.lazy` 组件
3. ❌ 是否有在 `useEffect` 中可能抛异常的同步操作（如同步 `JSON.parse`、无效的对象属性访问）

### 规则 5: 构建验证

在 CI/本地构建后，用 `grep` 搜索渲染进程源码中不应出现的 Node.js API：

```bash
grep -rn "process\.cwd\|process\.env\[" packages/desktop/src/renderer --include="*.tsx" --include="*.ts"
```

## 相关文件

- `packages/desktop/src/renderer/pages/settings/PhoneSettings.tsx` — 发生问题的文件
- `packages/desktop/electron.vite.config.ts` — Electron Vite 配置
