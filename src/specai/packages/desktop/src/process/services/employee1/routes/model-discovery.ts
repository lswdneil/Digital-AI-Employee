/**
 * Model discovery engine.
 *
 * Hits the provider's OpenAI-compatible `/v1/models` endpoint and returns
 * the list of model IDs it advertises. Used to power autocomplete in the
 * Add/Edit Model dialog so users don't have to type the exact model ID.
 *
 * Reference: Hermes-Desktop `model-discovery.ts`
 */
import http from 'http';
import https from 'https';
import { URL } from 'url';
import { getProviderAuthType } from './provider-registry';
import type { DiscoveredModel } from './provider-types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DiscoveryStatus = 'ok' | 'no-key' | 'unsupported' | 'unknown-host' | 'error';
export type { DiscoveredModel };

export interface DiscoverResult {
  models: DiscoveredModel[];
  status: DiscoveryStatus;
  cached: boolean;
}

// ---------------------------------------------------------------------------
// Convert a model ID string to a DiscoveredModel
// ---------------------------------------------------------------------------

function toDiscoveredModel(modelId: string, provider: string): DiscoveredModel {
  // Generate a human-readable name from the model ID
  const name = modelId
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return { id: modelId, name, provider };
}

// ---------------------------------------------------------------------------
// Cache (stores raw ID strings, converts on retrieval)
// ---------------------------------------------------------------------------

interface CacheEntry {
  ids: string[];
  ts: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const _cache = new Map<string, CacheEntry>();

function cacheKey(provider: string, baseUrl: string): string {
  return `${provider.toLowerCase()}|${baseUrl.replace(/\/+$/, '').toLowerCase()}`;
}

function fromCache(provider: string, baseUrl: string): DiscoveredModel[] | null {
  const key = cacheKey(provider, baseUrl);
  const entry = _cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    _cache.delete(key);
    return null;
  }
  return entry.ids.map((id) => toDiscoveredModel(id, provider));
}

function setCache(provider: string, baseUrl: string, ids: string[]): void {
  _cache.set(cacheKey(provider, baseUrl), { ids, ts: Date.now() });
}

/** Exported for testing. */
export function clearDiscoveryCache(): void {
  _cache.clear();
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

interface DiscoveryRawResponse {
  data?: Array<{ id?: string }>;
}

function parseModelIds(body: string): string[] {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return [];
  }
  if (!json || typeof json !== 'object') return [];

  const j = json as DiscoveryRawResponse;
  // Standard OpenAI-compatible shape: { data: [{ id: "..." }, ...] }
  if (Array.isArray(j.data)) {
    const ids = j.data
      .map((item) => (item && typeof item.id === 'string' ? item.id.trim() : ''))
      .filter(Boolean);
    return [...new Set(ids)].sort();
  }

  // Some providers use { models: [...] } as a response key
  const alt = json as { models?: Array<{ id?: string }> };
  if (Array.isArray(alt.models)) {
    const ids = alt.models
      .map((item) => (item && typeof item.id === 'string' ? item.id.trim() : ''))
      .filter(Boolean);
    return [...new Set(ids)].sort();
  }

  return [];
}

function buildUrl(baseUrl: string): string {
  let trimmed = baseUrl.replace(/\/+$/, '');
  // Ensure /v1/ prefix for providers that omit it in their base URL
  if (!trimmed.includes('/v1') && !trimmed.includes('/api')) {
    trimmed += '/v1';
  }
  return `${trimmed}/models`;
}

function buildHeaders(authType: string, apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (authType === 'x-api-key') {
    headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else if (authType === 'bearer' && apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  return headers;
}

function fetchModelsHttp(url: string, headers: Record<string, string>, timeoutMs: number): Promise<string[]> {
  return new Promise((resolve) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      resolve([]);
      return;
    }

    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      {
        method: 'GET',
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || undefined,
        path: `${u.pathname}${u.search}`,
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        if (!res.statusCode || res.statusCode >= 400) {
          res.resume();
          resolve([]);
          return;
        }
        let body = '';
        res.setEncoding('utf-8');
        res.on('data', (chunk: string) => {
          body += chunk;
        });
        res.on('end', () => resolve(parseModelIds(body)));
        res.on('error', () => resolve([]));
      },
    );
    req.on('error', () => resolve([]));
    req.on('timeout', () => {
      req.destroy();
      resolve([]);
    });
    req.end();
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Discover models for a given provider by calling its `/v1/models` endpoint.
 *
 * Returns an object so the caller can distinguish "no key set yet" from
 * "the provider isn't responding" from "success but no models".
 *
 * @param provider - Canonical provider ID (e.g. 'openai', 'anthropic')
 * @param baseUrl - Base URL to call (overrides registry default)
 * @param apiKey - API key for authentication
 * @returns DiscoverResult with models tagged with provider info
 */
export async function discoverModels(
  provider: string,
  baseUrl: string,
  apiKey: string,
): Promise<DiscoverResult> {
  const lowerProvider = (provider || '').trim().toLowerCase();
  const effectiveBaseUrl = (baseUrl || '').trim().replace(/\/+$/, '');
  const effectiveKey = (apiKey || '').trim();

  if (!effectiveBaseUrl) {
    return { models: [], status: 'unknown-host', cached: false };
  }

  // Check cache
  const cached = fromCache(lowerProvider, effectiveBaseUrl);
  if (cached) {
    return { models: cached, status: 'ok', cached: true };
  }

  // Determine auth type
  const authType = getProviderAuthType(lowerProvider);

  // Check for required API key
  if (authType !== 'none' && !effectiveKey) {
    return { models: [], status: 'no-key', cached: false };
  }

  // Build URL and headers
  const url = buildUrl(effectiveBaseUrl);
  const headers = buildHeaders(authType, effectiveKey);

  // Fetch
  const ids = await fetchModelsHttp(url, headers, 10_000);

  if (ids.length > 0) {
    setCache(lowerProvider, effectiveBaseUrl, ids);
    const models = ids.map((id) => toDiscoveredModel(id, lowerProvider));
    return { models, status: 'ok', cached: false };
  }

  return { models: [], status: 'unsupported', cached: false };
}
