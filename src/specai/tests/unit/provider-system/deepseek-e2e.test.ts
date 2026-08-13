/**
 * DeepSeek E2E verification test (uses real API key).
 * Tests the full chain: registry → discovery → model resolution.
 * Run: DEEPSEEK_KEY=sk-xxx npx vitest run tests/unit/provider-system/deepseek-e2e.test.ts
 */
import { describe, it, expect, beforeAll } from 'vitest';

const DEEPSEEK_KEY = process.env.DEEPSEEK_KEY || '';

describe('DeepSeek E2E', () => {
  beforeAll(() => {
    if (!DEEPSEEK_KEY) {
      console.warn('⚠️  DEEPSEEK_KEY not set — skipping real API calls');
    }
  });

  // ── 1. Provider Registry ──────────────────────────────────────────

  it('provider-registry has deepseek with correct baseUrl', async () => {
    const { PROVIDER_BASE_URLS, getProviderDef } = await import(
      '../../../packages/desktop/src/process/services/employee1/routes/provider-registry'
    );
    expect(PROVIDER_BASE_URLS.deepseek).toBe('https://api.deepseek.com/v1');
    const def = getProviderDef('deepseek');
    expect(def).toBeDefined();
    expect(def!.name).toBe('DeepSeek');
    expect(def!.baseUrl).toBe('https://api.deepseek.com/v1');
  });

  // ── 2. Provider Detection ─────────────────────────────────────────

  it('detect-provider detects deepseek URL', async () => {
    const { detectProviderFromUrl, detectProviderWithInfo } = await import(
      '../../../packages/desktop/src/process/services/employee1/routes/detect-provider'
    );
    expect(detectProviderFromUrl('https://api.deepseek.com/v1')).toBe('deepseek');
    const info = detectProviderWithInfo('https://api.deepseek.com/v1');
    expect(info).toBeDefined();
    expect(info!.providerId).toBe('deepseek');
    expect(info!.name).toBe('DeepSeek');
  });

  // ── 3. Model Discovery (REAL API CALL) ────────────────────────────

  it('discoverModels fetches real models from DeepSeek API', async () => {
    if (!DEEPSEEK_KEY) return; // skip without key
    
    const { discoverModels } = await import(
      '../../../packages/desktop/src/process/services/employee1/routes/model-discovery'
    );
    
    const result = await discoverModels('deepseek', 'https://api.deepseek.com/v1', DEEPSEEK_KEY);
    
    console.log(`\n  Discovery status: ${result.status}`);
    console.log(`  Models found: ${result.models.length}`);
    console.log(`  Cached: ${result.cached}`);
    
    expect(result.status).toBe('ok');
    expect(result.models.length).toBeGreaterThan(0);
    
    // Models should have provider info for logo matching
    const first = result.models[0];
    expect(first.provider).toBe('deepseek');
    expect(first.id).toBeTruthy();
    expect(first.name).toBeTruthy();
    
    // Log the discovered models
    result.models.slice(0, 5).forEach(m => console.log(`  - ${m.id}`));
  });

  // ── 4. Pi SDK Model Resolution ────────────────────────────────────

  it('Pi SDK resolves DeepSeek model', async () => {
    const pi = await import('@earendil-works/pi-ai');
    
    const providers = pi.getProviders();
    expect(providers).toContain('deepseek');
    
    // Use latest model from Pi SDK
    const model = pi.getModel('deepseek', 'deepseek-v4-flash');
    expect(model).toBeDefined();
    expect(model!.baseUrl).toContain('deepseek.com');
    expect(model!.api).toBe('openai-completions'); // OpenAI-compatible API
  });

  it('safeGetModel falls back to first available model', async () => {
    const { safeGetModel } = await import(
      '../../../packages/desktop/src/process/services/employee1/provider-pool'
    );
    
    // Model ID that exists
    const found = safeGetModel('deepseek', 'deepseek-v4-flash');
    expect(found).toBeDefined();
    expect(found!.id).toBe('deepseek-v4-flash');
    
    // Model ID that does NOT exist — should fall back to first available
    const fallback = safeGetModel('deepseek', 'deepseek-chat');
    expect(fallback).toBeDefined();
    expect(fallback!.id).not.toBe('deepseek-chat'); // fallback to different ID
    expect(fallback!.id).toBe('deepseek-v4-flash'); // first available
  });

  // ── 5. Frontend Logo Matching ─────────────────────────────────────

  it('frontend getProviderLogo finds DeepSeek SVG', async () => {
    const { getProviderLogo } = await import(
      '../../../packages/desktop/src/renderer/utils/model/modelPlatforms'
    );
    
    // Same call as AddPlatformModal
    const logo = getProviderLogo({ name: 'DeepSeek', platform: 'deepseek' });
    expect(logo).toBeTruthy();
    expect(logo).toContain('deepseek.svg');
  });

  // ── 6. Provider Pool Integration ──────────────────────────────────

  it('ProviderPool can use DeepSeek model', async () => {
    const { ProviderPool } = await import(
      '../../../packages/desktop/src/process/services/employee1/provider-pool'
    );
    
    const pool = new ProviderPool({
      defaultModel: 'deepseek-v4-flash',
      defaultProvider: 'deepseek',
      autoDetect: false,
    });
    
    // Manually add a DeepSeek provider entry
    (pool as any)._providers = [{
      id: 'deepseek',
      name: 'DeepSeek',
      type: 'deepseek',
      models: [{ id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash', provider: 'deepseek' }],
      isAvailable: true,
    }];
    
    await pool.initialize();
    const model = pool.getCurrentModel();
    expect(model).toBeDefined();
    expect(model!.id).toBe('deepseek-v4-flash');
    
    // Verify the model resolves to deepseek provider
    const resolved = pool.getModel('deepseek', 'deepseek-v4-flash');
    expect(resolved).toBeDefined();
    expect(resolved!.baseUrl).toContain('deepseek.com');
  });

  // ── 7. Default Models ─────────────────────────────────────────────

  it('default-models includes DeepSeek Chat', async () => {
    const mod = await import('../../../packages/desktop/src/process/services/employee1/routes/default-models');
    const defaults = mod.default;
    const deepseekChat = defaults.find((d: any) => d.provider === 'deepseek' && d.model === 'deepseek-chat');
    expect(deepseekChat).toBeDefined();
    expect(deepseekChat.model).toBe('deepseek-chat');
  });
});
