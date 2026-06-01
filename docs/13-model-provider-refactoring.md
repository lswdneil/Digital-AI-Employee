# 模型供应商系统重构 — 技术设计文档

**日期**: 2026-06-01  
**状态**: Draft  
**参考**: Hermes-Desktop `provider-registry.ts`, `model-discovery.ts`, `models.ts`

---

## 1. 现状与问题

### 1.1 当前架构

```
前端选择平台 (modelPlatforms.ts ~40个硬编码)
  → POST /api/providers/fetch-models (routes/providers.ts)
    → if (platform.includes('openai')) → push('gpt-4o')
    → else if (platform.includes('deepseek')) → push('deepseek-chat')
    → else → push('gpt-4o')          ← DeepSeek 因为 platform='custom' 永远进 else
  → 返回固定 1-2 个模型
```

### 1.2 关键问题

| # | 问题 | 影响 | 严重度 |
|---|------|------|--------|
| 1 | **模型列表硬编码** — 所有模型在 `routes/providers.ts` 写死 | 用户永远看不到真实可用模型（如 DeepSeek 返回 GPT-4o） | P0 |
| 2 | **Platform 映射丢失** — DeepSeek 的 `platform:'custom'` 导致平台检测失效 | DeepSeek 永远走 else 分支 | P0 |
| 3 | **无动态发现** — 从不调用 provider 的 `/v1/models` 接口 | 模型列表随时间失效 | P1 |
| 4 | **无 URL 检测** — 用户需要手动从40个平台下拉选择 | 体验差，容易选错 | P1 |
| 5 | **本地模型不支持** — Ollama/LMStudio 需要 API key 才能用 | 本地模型用户无法使用 | P1 |
| 6 | **平台列表硬编码** — `modelPlatforms.ts` 包含 logo URL / i18n key | 每次新增平台需改代码 | P2 |

---

## 2. 目标架构

### 2.1 设计原则

1. **数据驱动** — Provider 信息由注册表管理，非硬编码
2. **动态发现** — 模型通过 provider 的 API 实时获取
3. **渐进降级** — 发现失败时使用内置 fallback 列表
4. **零中断迁移** — 现有已保存的 provider 数据保持兼容
5. **不改 UI 布局** — AddPlatformModal/EditModeModal 组件结构不变

### 2.2 新增文件

| 文件 | 用途 |
|------|------|
| `routes/provider-registry.ts` | Provider 注册表 + URL 检测 |
| `routes/model-discovery.ts` | 动态模型发现引擎 |
| `routes/detect-provider.ts` | Provider 自动检测 |

### 2.3 修改文件

| 文件 | 变更 |
|------|------|
| `routes/providers.ts` | 重写 `fetch-models` 使用动态发现 |
| `server.ts` | 移除旧的 `POST /api/providers/:id/models` 硬编码 |
| `renderer/hooks/agent/useModeModeList.ts` | 适配新响应格式 + 加载状态 |
| `renderer/utils/model/modelPlatforms.ts` | 精简为只保留展示用元数据 |

---

## 3. 详细设计

### 3.1 Provider 注册表 (`routes/provider-registry.ts`)

```typescript
// Provider 定义
interface ProviderDef {
  id: string;
  name: string;
  baseUrl: string;           // 规范 base_url
  needsKey: boolean;         // 是否需要 API key
  authType: 'bearer' | 'x-api-key' | 'none';
  discoverable: boolean;     // 是否支持 /v1/models 发现
}

// 内置 Provider 注册表
const BUILTIN_PROVIDERS: Record<string, ProviderDef> = {
  openai:     { id:'openai',     name:'OpenAI',     baseUrl:'https://api.openai.com/v1',            needsKey:true,  authType:'bearer',    discoverable:true },
  anthropic:  { id:'anthropic',  name:'Anthropic',  baseUrl:'https://api.anthropic.com/v1',         needsKey:true,  authType:'x-api-key', discoverable:true },
  deepseek:   { id:'deepseek',   name:'DeepSeek',   baseUrl:'https://api.deepseek.com/v1',          needsKey:true,  authType:'bearer',    discoverable:true },
  groq:       { id:'groq',       name:'Groq',       baseUrl:'https://api.groq.com/openai/v1',       needsKey:true,  authType:'bearer',    discoverable:true },
  openrouter: { id:'openrouter', name:'OpenRouter', baseUrl:'https://openrouter.ai/api/v1',         needsKey:true,  authType:'bearer',    discoverable:true },
  ollama:     { id:'ollama',     name:'Ollama',     baseUrl:'http://localhost:11434/v1',            needsKey:false, authType:'none',      discoverable:true },
  lmstudio:   { id:'lmstudio',   name:'LM Studio',  baseUrl:'http://localhost:1234/v1',             needsKey:false, authType:'none',      discoverable:true },
  custom:     { id:'custom',     name:'自定义',      baseUrl:'',                                    needsKey:false, authType:'none',      discoverable:false },
};

// 规范 base_url 查询
function getBaseUrl(providerId: string): string | null;

// 是否需要 API key
function needsApiKey(providerId: string): boolean;
```

### 3.2 Provider 自动检测 (`routes/detect-provider.ts`)

基于 URL 内容推断 provider：

```typescript
// URL → provider ID
// api.openai.com → 'openai'
// api.anthropic.com → 'anthropic'
// api.deepseek.com → 'deepseek'
// localhost:11434 → 'ollama'
// 私有IP → 'custom'
// 未知 → null
function detectProviderFromUrl(url: string): string | null;
```

### 3.3 动态模型发现 (`routes/model-discovery.ts`)

```typescript
interface DiscoverResult {
  models: string[];
  status: 'ok' | 'no-key' | 'unsupported' | 'unknown-host' | 'error';
  cached: boolean;
}

async function discoverModels(
  provider: string,
  baseUrl: string,
  apiKey: string,
): Promise<DiscoverResult> {
  // 1. 缓存检查（5分钟 TTL）
  // 2. 参数验证
  // 3. 选择认证方式
  // 4. GET {baseUrl}/models
  // 5. 解析响应
  // 6. 缓存 + 返回
}

// 清理缓存（供测试用）
function clearDiscoveryCache(): void;
```

**支持的响应格式：**

| 格式 | 示例 |
|------|------|
| OpenAI | `{ data: [{ id: 'gpt-4o' }, { id: 'gpt-4o-mini' }] }` |
| Anthropic | `{ data: [{ id: 'claude-sonnet-4-20250514' }] }` |
| 备用格式 | `{ models: [{ id: '...' }] }` |

### 3.4 API 端点改造 (`routes/providers.ts`)

**POST /api/providers/fetch-models** (重写):

```typescript
collectBody(req, res, async (body) => {
  const { platform, base_url, api_key, try_fix } = JSON.parse(body);
  const effectiveBaseUrl = base_url || getBaseUrl(platform);
  
  if (!effectiveBaseUrl) {
    // 未知 provider，返回 fallback 列表
    res.end(JSON.stringify({ success: true, data: { models: FALLBACK_MODELS, status: 'fallback' } }));
    return;
  }
  
  const result = await discoverModels(platform, effectiveBaseUrl, api_key);
  
  if (result.status === 'ok' && result.models.length > 0) {
    res.end(JSON.stringify({ success: true, data: { models: result.models, status: 'ok' } }));
  } else {
    // 发现失败，使用 fallback
    const fallback = getFallbackModels(platform);
    res.end(JSON.stringify({ success: true, data: { models: fallback, status: result.status } }));
  }
});
```

**POST /api/providers/fetch-models** 新增 URL 检测能力:

```typescript
// 如果传了 base_url 但没有 platform（或 platform='custom'），尝试检测
const detectedProvider = base_url ? detectProviderFromUrl(base_url) : null;
const effectivePlatform = detectedProvider || platform;
```

### 3.5 Fallback 模型列表 (`routes/provider-registry.ts`)

当动态发现失败时使用的后备列表：

```typescript
const FALLBACK_MODELS: Record<string, string[]> = {
  openai:     ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'gpt-4.1-nano'],
  anthropic:  ['claude-sonnet-4-20250514', 'claude-haiku-3-5', 'claude-opus-4-5'],
  deepseek:   ['deepseek-chat', 'deepseek-reasoner'],
  groq:       ['llama-3.3-70b-versatile', 'mixtral-8x7b-32768'],
  openrouter: [],  // OpenRouter 有 200+ 模型，不设 fallback
  ollama:     [],  // 本地模型无法预测
  default:    ['gpt-4o', 'claude-sonnet-4-20250514', 'deepseek-chat'],
};
```

### 3.6 前端适配

**useModeModeList.ts:**

```typescript
// 新响应格式: { models: string[], status: string }
// 兼容老格式: { models: [{id, name}] }
const rawModels = result.models || [];
const modelList = rawModels.map(m => {
  if (typeof m === 'string') return { label: m, value: m };
  return { label: m.name || m.id, value: m.id || m };
});
```

**AddPlatformModal.tsx:**

- base_url 输入后自动检测 provider
- 检测到已知 provider 时自动选中对应平台
- 无 key provider 隐藏 API key 输入框

---

## 4. 实施计划

### Phase 1: 核心注册表 + 发现引擎 (6h)

| 步骤 | 文件 | 描述 |
|------|------|------|
| 1.1 | `routes/provider-registry.ts` | 创建 Provider 注册表 + 工具函数 |
| 1.2 | `routes/detect-provider.ts` | URL → provider ID 检测 |
| 1.3 | `routes/model-discovery.ts` | 动态模型发现引擎 |
| 1.4 | 测试 | 单元测试 + 手动验证 |

### Phase 2: 端点改造 (4h)

| 步骤 | 文件 | 描述 |
|------|------|------|
| 2.1 | `routes/providers.ts` | 重写 fetch-models 端点 |
| 2.2 | `server.ts` | 清理旧的 :id/models 硬编码 |
| 2.3 | 测试 | API 回归测试 |

### Phase 3: 前端适配 (4h)

| 步骤 | 文件 | 描述 |
|------|------|------|
| 3.1 | `useModeModeList.ts` | 适配新响应格式 |
| 3.2 | `AddPlatformModal.tsx` | URL 检测 + 无 key 支持 |
| 3.3 | 测试 | UI 验证 |

### Phase 4: 清理 (2h)

| 步骤 | 文件 | 描述 |
|------|------|------|
| 4.1 | `modelPlatforms.ts` | 精简前端平台列表 |
| 4.2 | 文档 | 更新相关文档 |
| 4.3 | 回归测试 | 全链路验证 |

---

## 5. 迁移策略

### 向后兼容

1. **API 响应格式**: `data.models` 保持为数组，兼容旧前端
2. **Provider ID**: 新增 `provider_id` 字段，旧数据 `platform` 字段保持
3. **已保存模型**: 所有已存储的 `IProvider` 数据格式不变

### 回滚方案

如果新系统出现问题：
1. `routes/providers.ts` 恢复到旧版硬编码版本
2. 禁用 `model-discovery.ts` 中的 HTTP 调用
3. 恢复旧版 fallback
