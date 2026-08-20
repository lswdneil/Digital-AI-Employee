/**
 * Canonical inference base URLs for built-in providers.
 *
 * Only providers whose /v1/chat/completions endpoint we trust are
 * listed; anything else falls back to caller-supplied baseUrl.
 */
export const PROVIDER_BASE_URLS: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  deepseek: "https://api.deepseek.com/v1",
  groq: "https://api.groq.com/openai/v1",
  mistral: "https://api.mistral.ai/v1",
  together: "https://api.together.xyz/v1",
  fireworks: "https://api.fireworks.ai/inference/v1",
  cerebras: "https://api.cerebras.ai/v1",
  perplexity: "https://api.perplexity.ai",
  huggingface: "https://router.huggingface.co/v1",
  zai: "https://api.z.ai/api/paas/v4",
  anthropic: "https://api.anthropic.com/v1",
  xai: "https://api.x.ai/v1",
  dashscope: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  dashscope_coding: "https://coding.dashscope.aliyuncs.com/v1",
  zhipu: "https://open.bigmodel.cn/api/paas/v4",
  moonshot: "https://api.moonshot.cn/v1",
  // Kimi Global (platform.kimi.ai) — keys are NOT interchangeable with the
  // China platform (platform.kimi.com), so it keeps its own provider id.
  "moonshot-ai": "https://api.moonshot.ai/v1",
  minimax: "https://api.minimaxi.com/v1",
  ark: "https://ark.cn-beijing.volces.com/api/v3",
  qianfan: "https://qianfan.baidubce.com/v2",
  hunyuan: "https://api.hunyuan.cloud.tencent.com/v1",
  lingyi: "https://api.lingyiwanwu.com/v1",
  stepfun: "https://api.stepfun.com/v1",
  novita: "https://api.novita.ai/openai/v1",
  poe: "https://api.poe.com/v1",
  ppio: "https://api.ppinfra.com/v3/openai",
  modelscope: "https://api-inference.modelscope.cn/v1",
  infini_ai: "https://cloud.infini-ai.com/maas/v1",
  ctyun: "https://wishub-x1.ctyun.cn/v1",
  ollama: "http://localhost:11434/v1",
  lmstudio: "http://localhost:1234/v1",
  vllm: "http://localhost:8000/v1",
  llamacpp: "http://localhost:8080/v1",
};

export function canonicalProviderBaseUrl(provider: string): string | null {
  const direct = PROVIDER_BASE_URLS[provider.toLowerCase()];
  return direct ?? null;
}

// ---------------------------------------------------------------------------
// Minimal helpers needed by existing consumers
// ---------------------------------------------------------------------------

/** Human-readable display names for built-in providers. */
const PROPER_NAMES: Record<string, string> = {
  openai: 'OpenAI', openrouter: 'OpenRouter', deepseek: 'DeepSeek',
  groq: 'Groq', mistral: 'Mistral', together: 'Together AI',
  fireworks: 'Fireworks AI', cerebras: 'Cerebras',
  perplexity: 'Perplexity', huggingface: 'Hugging Face',
  zai: 'ZAI', anthropic: 'Anthropic', xai: 'xAI',
  dashscope: 'Dashscope', dashscope_coding: 'Dashscope Coding',
  zhipu: 'Zhipu', moonshot: 'Moonshot', 'moonshot-ai': 'Moonshot (Global)',
  minimax: 'MiniMax', ark: 'Ark (Volcengine)', qianfan: 'Qianfan (Baidu)',
  hunyuan: 'Hunyuan (Tencent)', lingyi: 'Lingyi', stepfun: 'StepFun',
  novita: 'Novita', poe: 'Poe', ppio: 'PPIO', modelscope: 'ModelScope',
  infini_ai: 'InfiniAI', ctyun: 'Ctyun',
  ollama: 'Ollama', lmstudio: 'LM Studio', vllm: 'vLLM', llamacpp: 'llama.cpp',
};

export function listProviderIds(): string[] {
  return Object.keys(PROVIDER_BASE_URLS);
}

export function getProviderBaseUrl(providerId: string): string | null {
  return PROVIDER_BASE_URLS[providerId.toLowerCase()] ?? null;
}

export function providerNeedsKey(providerId: string): boolean {
  return !PROVIDERS_WITHOUT_API_KEYS.has(providerId.toLowerCase());
}

export function isProviderDiscoverable(providerId: string): boolean {
  return !['custom', 'ollama', 'lmstudio', 'vllm', 'llamacpp', 'dashscope', 'ark', 'qianfan'].includes(providerId.toLowerCase());
}

export function getProviderAuthType(providerId: string): 'bearer' | 'x-api-key' | 'none' {
  if (providerId.toLowerCase() === 'anthropic') return 'x-api-key';
  if (!providerNeedsKey(providerId)) return 'none';
  return 'bearer';
}

export function getProviderDef(providerId: string): { id: string; name: string; baseUrl: string; needsKey: boolean; authType: string; discoverable: boolean } | undefined {
  const id = providerId.toLowerCase();
  const baseUrl = PROVIDER_BASE_URLS[id];
  if (!baseUrl) return undefined;
  return {
    id,
    name: PROPER_NAMES[id] ?? (id.charAt(0).toUpperCase() + id.slice(1)),
    baseUrl,
    needsKey: providerNeedsKey(id),
    authType: getProviderAuthType(id),
    discoverable: isProviderDiscoverable(id),
  };
}

// ---------------------------------------------------------------------------
// Providers that don't need an API key (local/self-hosted)
// ---------------------------------------------------------------------------

export const PROVIDERS_WITHOUT_API_KEYS = new Set([
  "custom",
  "lmstudio",
  "ollama",
  "vllm",
  "llamacpp",
]);

export function providerDoesNotNeedApiKey(provider: string): boolean {
  return PROVIDERS_WITHOUT_API_KEYS.has(provider);
}
