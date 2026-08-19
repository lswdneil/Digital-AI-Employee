/**
 * Provider CRUD route handler — extracted from server.ts.
 *
 * Uses the dynamic model discovery engine to fetch available models from
 * the provider's /v1/models endpoint instead of hardcoded model lists.
 * Falls back to curated fallback lists when discovery is unavailable.
 */
import { collectBody } from '../utils';
import type http from 'http';
import type { RouteCtx } from './registry';
import { registerHandler } from './registry';
import { discoverModels } from './model-discovery';
import { detectProviderFromUrl, detectProviderWithInfo } from './detect-provider';
import { getProviderBaseUrl, listProviderIds, getProviderDef } from './provider-registry';
import { getFallbackModels, getLocalFallbackModels } from './default-models';

registerHandler((ctx: RouteCtx, req: http.IncomingMessage, res: http.ServerResponse, pathname: string, url: string): boolean => {
  const { providers, requireAuth, generateId, saveProviders, injectProviderEnv, reloadProviderPool } = ctx;
  // GET /api/providers
  if (req.method === 'GET' && pathname === '/api/providers') {
    const pList = Array.from(providers.values()).map((p) => ({
      ...p,
      // Renderer expects models as string[], never undefined
      models: Array.isArray(p.models) ? p.models : [],
    }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: pList }));
    return true;
  }

  // POST /api/providers
  if (req.method === 'POST' && pathname === '/api/providers') {
    const user = requireAuth(req, res);
    if (!user) return true;
    collectBody(req, res, (body: string) => {
      try {
        const data = JSON.parse(body);
        const provider = { ...data, id: generateId(), platform: data.platform || '', name: data.name || '', base_url: data.base_url || '', api_key: data.api_key || '', models: Array.isArray(data.models) ? data.models : [] };
        // Guard against PUT overwriting models via Object.assign
        if (!Array.isArray(provider.models)) provider.models = [];
        providers.set(provider.id, provider);
        saveProviders();
        if (provider.api_key) injectProviderEnv(provider.platform || provider.type || '', provider.api_key, provider.base_url);
        ctx.agentService?.syncProviderApiKeys?.().catch(() => {});
        reloadProviderPool().catch(() => {});
        // Auto-set default model to first available model
        const firstModel = Array.isArray(provider.models) && provider.models.length > 0 ? provider.models[0] : null;
        if (firstModel) {
          import('@process/utils/initStorage').then(({ ProcessConfig }: any) => {
            (ProcessConfig as any).set('aionrs.defaultModel', { id: provider.platform || provider.type || '', use_model: firstModel }).catch(() => {});
          }).catch(() => {});
        }
        // Warm up agent session with the new model
        (async () => {
          try {
            const { ProviderPool } = await import('../provider-pool');
            const pool = await ProviderPool.getInstance();
            const model = pool.getCurrentModel();
            if (model) {
              const st = ctx.agentService.getState();
              if (st.modelProvider !== model.provider || st.currentModelName !== model.id) {
                await ctx.agentService.initialize({ model });
              }
            }
          } catch (e) { /* warmup is best-effort */ }
        })();
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: provider }));
      } catch { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Invalid JSON' })); }
    });
    return true;
  }

  // GET /api/providers/list — Return all built-in provider definitions
  // Used by the frontend to populate the platform selection dropdown dynamically.
  if (req.method === 'GET' && pathname === '/api/providers/list') {
    const providerList = listProviderIds()
      .map((id) => getProviderDef(id))
      .filter((p): p is NonNullable<typeof p> => p !== undefined)
      .map((p) => ({
        id: p.id,
        name: p.name,
        baseUrl: p.baseUrl,
        needsKey: p.needsKey,
        discoverable: p.discoverable,
      }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: providerList }));
    return true;
  }

  // POST /api/providers/detect-local
  // Detect locally running LLM servers (Ollama on :11434, LM Studio on :1234).
  // Returns list of detected providers not yet configured.
  if (req.method === 'POST' && pathname === '/api/providers/detect-local') {
    (async () => {
      const probes: Array<{ id: string; name: string; port: number; url: string }> = [
        { id: 'ollama', name: 'Ollama', port: 11434, url: 'http://127.0.0.1:11434' },
        { id: 'lmstudio', name: 'LM Studio', port: 1234, url: 'http://127.0.0.1:1234' },
      ];
      const existingIds = new Set(Array.from(providers.values()).map((p) => (p.platform || '').toLowerCase()));
      const results: Array<{ id: string; name: string; baseUrl: string; models: Array<{ model: string; name: string }>; needsKey: boolean }> = [];
      for (const probe of probes) {
        if (existingIds.has(probe.id)) continue;
        try {
          const resp = await fetch(`${probe.url}/v1/models`, { signal: AbortSignal.timeout(2000) });
          if (resp.ok) {
            const fallback = getLocalFallbackModels().filter((m) => m.provider === probe.id);
            results.push({
              id: probe.id,
              name: probe.name,
              baseUrl: probe.url,
              models: fallback.map((m) => ({ model: m.model, name: m.name })),
              needsKey: false,
            });
          }
        } catch { /* not running */ }
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, data: results }));
    })().catch((err) => {
      console.error('[Providers] detect-local failed:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Local detection failed' }));
    });
    return true;
  }

  // POST /api/providers/detect
  // Auto-detect provider from a base URL, returning the provider ID and info.
  if (req.method === 'POST' && pathname === '/api/providers/detect') {
    collectBody(req, res, (body: string) => {
      try {
        const { base_url } = JSON.parse(body);
        const detected = detectProviderWithInfo(base_url || '');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: detected }));
      } catch {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: null }));
      }
    });
    return true;
  }

  // POST /api/providers/fetch-models
  // Dynamically discover models from the provider's /v1/models endpoint.
  // Returns empty array when discovery fails — user types model name manually.
  if (req.method === 'POST' && pathname === '/api/providers/fetch-models') {
    const user = requireAuth(req, res);
    if (!user) return true;
    collectBody(req, res, async (body: string) => {
      try {
        const data = JSON.parse(body);
        const rawPlatform = (data.platform || '').trim();
        const rawBaseUrl = (data.base_url || '').trim();
        const apiKey = (data.api_key || '').trim();

        // Resolve effective base URL
        let effectiveBaseUrl = rawBaseUrl || getProviderBaseUrl(rawPlatform) || '';

        // Detect provider from URL if platform is 'custom'
        let effectivePlatform = rawPlatform;
        if ((!rawPlatform || rawPlatform === 'custom') && rawBaseUrl) {
          const detected = detectProviderFromUrl(rawBaseUrl);
          if (detected) {
            effectivePlatform = detected;
            if (!rawBaseUrl) {
              effectiveBaseUrl = getProviderBaseUrl(detected) || '';
            }
          }
        }

        // Dynamic discovery
        if (effectiveBaseUrl) {
          const result = await discoverModels(effectivePlatform, effectiveBaseUrl, apiKey);
          // When discovery fails or returns empty, include fallback curated models
          const fallback = result.models.length === 0
            ? getFallbackModels(effectivePlatform)
            : [];
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            success: true,
            data: {
              models: result.models,
              fallback,
              status: result.status,
              detected_platform: effectivePlatform !== rawPlatform ? effectivePlatform : undefined,
            },
          }));
          return;
        }

        // No base URL — return fallback model list
        const fallback = getFallbackModels(effectivePlatform);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { models: fallback, status: 'fallback' } }));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
      }
    });
    return true;
  }

  // PUT /api/providers/:id
  const putMatch = pathname.match(/^\/api\/providers\/([^/]+)$/);
  if (req.method === 'PUT' && putMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const existing = providers.get(putMatch[1]);
    if (!existing) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    collectBody(req, res, (body: string) => {
      try {
        const updates = JSON.parse(body);
        // Preserve models: never let an update overwrite with undefined
        const { models: _, ...safeUpdates } = updates;
        Object.assign(existing, safeUpdates);
        if (updates.models !== undefined) existing.models = updates.models;
        if (!Array.isArray(existing.models)) existing.models = [];
        providers.set(putMatch[1], existing);
        saveProviders();
        if (updates.api_key) {
          // Clear old env var first so the new key takes effect
          const oldPlatform = existing.platform || existing.type || '';
          if (oldPlatform) {
            const oldKeyName = oldPlatform.toUpperCase() + '_API_KEY';
            delete process.env[oldKeyName];
          }
          injectProviderEnv(existing.platform || existing.type || '', updates.api_key, existing.base_url);
          ctx.agentService?.syncProviderApiKeys?.().catch(() => {});
        }
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: { ...existing, models: Array.isArray(existing.models) ? existing.models : [] } }));
      } catch { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Invalid JSON' })); }
    });
    return true;
  }

  // DELETE /api/providers/:id
  if (req.method === 'DELETE' && putMatch) {
    if (!providers.has(putMatch[1])) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    providers.delete(putMatch[1]);
    saveProviders();
    reloadProviderPool().catch(() => {});
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data: null }));
    return true;
  }

  return false;
});
