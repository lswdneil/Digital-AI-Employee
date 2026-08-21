/**
 * Provider detection — infer provider ID from a base URL.
 *
 * Used by the Add/Edit Model dialog to pre-fill the provider dropdown
 * when the user enters a custom base URL, so they don't end up saving
 * with the dialog's default provider.
 *
 * Reference: Hermes-Desktop `detect-provider.ts`
 */
import { getProviderDef } from './provider-registry';

/**
 * Extract the hostname from a URL string.
 * Accepts both full URLs and bare host:port.
 */
function extractHost(rawUrl: string): string | null {
  const url = rawUrl.trim().toLowerCase();
  if (!url) return null;
  // Strip scheme and path; accept bare host:port too
  const stripped = url.replace(/^https?:\/\//, '').split('/')[0];
  if (!stripped) return null;
  return stripped.split(':')[0] || null;
}

/**
 * Check if a hostname is a private/loopback address.
 */
function isPrivateOrLoopback(host: string): boolean {
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') {
    return true;
  }
  // RFC1918 IPv4 ranges
  if (host.startsWith('10.')) return true;
  if (host.startsWith('192.168.')) return true;
  // 172.16.0.0 – 172.31.255.255
  const m = host.match(/^172\.(\d+)\./);
  if (m) {
    const second = parseInt(m[1], 10);
    if (second >= 16 && second <= 31) return true;
  }
  // .local mDNS hostnames
  if (host.endsWith('.local')) return true;
  // Docker internal hostnames
  if (host.endsWith('.docker.internal') || host === 'host.docker.internal') return true;
  return false;
}

/**
 * Known Provider URL Patterns
 *
 * Each entry is a pair: a regex test against the full URL, and the
 * resulting provider ID. The first match wins.
 */
const URL_PATTERNS: Array<{ test: RegExp; provider: string }> = [
  { test: /(^|\/\/)openrouter\.ai(\/|:|$)/, provider: 'openrouter' },
  { test: /(^|\/\/)api\.anthropic\.com(\/|:|$)/, provider: 'anthropic' },
  { test: /(^|\/\/)api\.openai\.com(\/|:|$)/, provider: 'openai' },
  { test: /(^|\/\/)api\.deepseek\.com(\/|:|$)/, provider: 'deepseek' },
  { test: /(^|\/\/)api\.groq\.com(\/|:|$)/, provider: 'groq' },
  { test: /(^|\/\/)api\.mistral\.ai(\/|:|$)/, provider: 'mistral' },
  { test: /(^|\/\/)api\.together\.xyz(\/|:|$)/, provider: 'together' },
  { test: /(^|\/\/)api\.fireworks\.ai(\/|:|$)/, provider: 'fireworks' },
  { test: /(^|\/\/)api\.cerebras\.ai(\/|:|$)/, provider: 'cerebras' },
  { test: /(^|\/\/)api\.perplexity\.ai(\/|:|$)/, provider: 'perplexity' },
  { test: /(^|\/\/)api\.x\.ai(\/|:|$)/, provider: 'xai' },
  // Chinese providers — keep these in sync with PROVIDER_BASE_URLS
  // (provider-registry.ts). A platform saved as `custom` with one of these
  // base URLs must resolve to its real provider so the API key is actually
  // sent (custom is treated as a no-key platform and would 401 otherwise).
  { test: /(^|\/\/)api\.minimaxi\.com(\/|:|$)/, provider: 'minimax' },
  { test: /(^|\/\/)api\.siliconflow\.cn(\/|:|$)/, provider: 'siliconflow' },
  { test: /(^|\/\/)api\.siliconflow\.com(\/|:|$)/, provider: 'siliconflow' },
  { test: /(^|\/\/)dashscope\.aliyuncs\.com(\/|:|$)/, provider: 'dashscope' },
  { test: /(^|\/\/)open\.bigmodel\.cn(\/|:|$)/, provider: 'zhipu' },
  { test: /(^|\/\/)api\.moonshot\.cn(\/|:|$)/, provider: 'moonshot' },
  { test: /(^|\/\/)api\.moonshot\.ai(\/|:|$)/, provider: 'moonshot-ai' },
  { test: /(^|\/\/)api\.stepfun\.com(\/|:|$)/, provider: 'stepfun' },
  { test: /(^|\/\/)api\.lingyiwanwu\.com(\/|:|$)/, provider: 'lingyi' },
  { test: /(^|\/\/)api\.hunyuan\.cloud\.tencent\.com(\/|:|$)/, provider: 'hunyuan' },
  { test: /(^|\/\/)ark\.cn-beijing\.volces\.com(\/|:|$)/, provider: 'ark' },
  { test: /(^|\/\/)qianfan\.baidubce\.com(\/|:|$)/, provider: 'qianfan' },
  { test: /(^|\/\/)api\.z\.ai(\/|:|$)/, provider: 'zai' },
  { test: /(^|\/\/)api\.novita\.ai(\/|:|$)/, provider: 'novita' },
  { test: /(^|\/\/)api\.poe\.com(\/|:|$)/, provider: 'poe' },
  { test: /(^|\/\/)api\.ppinfra\.com(\/|:|$)/, provider: 'ppio' },
  { test: /(^|\/\/)api-inference\.modelscope\.cn(\/|:|$)/, provider: 'modelscope' },
  { test: /(^|\/\/)cloud\.infini-ai\.com(\/|:|$)/, provider: 'infini_ai' },
  { test: /(^|\/\/)wishub-x1\.ctyun\.cn(\/|:|$)/, provider: 'ctyun' },
];

/**
 * Well-known local-LLM ports and their provider IDs.
 */
const PORT_PROVIDERS: Record<string, string> = {
  '11434': 'ollama',
  '1234': 'lmstudio',
  '8000': 'custom',   // vLLM
  '8080': 'custom',   // llama.cpp
};

/**
 * Detect the provider ID from a base URL.
 *
 * Returns the canonical provider ID if detected, or `null` when the URL
 * doesn't match any known pattern (caller should leave the provider
 * field untouched or default to `custom`).
 */
export function detectProviderFromUrl(rawUrl: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const url = rawUrl.trim().toLowerCase();

  // 1. Check known URL patterns (hostname match)
  for (const { test, provider } of URL_PATTERNS) {
    if (test.test(url)) return provider;
  }

  // 2. Check port-based detection for local servers
  const portMatch = url.match(/:(\d+)(\/|$)/);
  if (portMatch) {
    const port = portMatch[1];
    if (PORT_PROVIDERS[port]) return PORT_PROVIDERS[port];
  }

  // 3. Private/loopback addresses → custom
  const host = extractHost(url);
  if (host && isPrivateOrLoopback(host)) return 'custom';

  return null;
}

/**
 * Detect provider and also return its display-friendly base URL hint.
 */
export function detectProviderWithInfo(rawUrl: string): {
  providerId: string | null;
  baseUrl: string;
  name: string;
} | null {
  const providerId = detectProviderFromUrl(rawUrl);
  if (!providerId) return null;

  const def = getProviderDef(providerId);
  if (def) {
    return {
      providerId: def.id,
      baseUrl: def.baseUrl,
      name: def.name,
    };
  }

  return { providerId, baseUrl: '', name: providerId };
}
