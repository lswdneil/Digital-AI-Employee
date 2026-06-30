/**
 * Unit tests for provider system (Hermes-Desktop compatible).
 * Run: npx vitest run tests/unit/provider-system/provider-system.test.ts
 */
import { describe, it, expect } from 'vitest';

// ── Provider Registry ───────────────────────────────────────────────

describe('Provider Registry', () => {
  it('getProviderDef returns known providers with correct names', async () => {
    const mod = await import('../../../packages/desktop/src/process/services/employee1/routes/provider-registry');
    const openai = mod.getProviderDef('openai');
    expect(openai).toBeDefined();
    expect(openai!.baseUrl).toBe('https://api.openai.com/v1');
    expect(openai!.needsKey).toBe(true);
    expect(openai!.name).toBe('OpenAI');

    const deepseek = mod.getProviderDef('deepseek');
    expect(deepseek).toBeDefined();
    expect(deepseek!.name).toBe('DeepSeek');
    expect(deepseek!.baseUrl).toBe('https://api.deepseek.com/v1');

    const anthropic = mod.getProviderDef('anthropic');
    expect(anthropic).toBeDefined();
    expect(anthropic!.name).toBe('Anthropic');

    const ollama = mod.getProviderDef('ollama');
    expect(ollama).toBeDefined();
    expect(ollama!.needsKey).toBe(false);
    expect(ollama!.discoverable).toBe(false);
  });

  it('listProviderIds returns all registered providers', async () => {
    const mod = await import('../../../packages/desktop/src/process/services/employee1/routes/provider-registry');
    const ids = mod.listProviderIds();
    expect(ids).toContain('openai');
    expect(ids).toContain('deepseek');
    expect(ids).toContain('anthropic');
    expect(ids.length).toBeGreaterThanOrEqual(12);
  });

  it('canonicalProviderBaseUrl returns correct URLs', async () => {
    const mod = await import('../../../packages/desktop/src/process/services/employee1/routes/provider-registry');
    expect(mod.canonicalProviderBaseUrl('deepseek')).toBe('https://api.deepseek.com/v1');
    expect(mod.canonicalProviderBaseUrl('unknown')).toBeNull();
  });

  it('providerNeedsKey classifies correctly', async () => {
    const mod = await import('../../../packages/desktop/src/process/services/employee1/routes/provider-registry');
    expect(mod.providerNeedsKey('openai')).toBe(true);
    expect(mod.providerNeedsKey('ollama')).toBe(false);
    expect(mod.providerNeedsKey('custom')).toBe(false);
  });

  it('PROVIDERS_WITHOUT_API_KEYS includes local providers', async () => {
    const mod = await import('../../../packages/desktop/src/process/services/employee1/routes/provider-registry');
    expect(mod.providerDoesNotNeedApiKey('ollama')).toBe(true);
    expect(mod.providerDoesNotNeedApiKey('lmstudio')).toBe(true);
    expect(mod.providerDoesNotNeedApiKey('openai')).toBe(false);
  });
});

// ── Detect Provider ─────────────────────────────────────────────────

describe('Detect Provider', () => {
  it('detects providers from known URLs', async () => {
    const mod = await import('../../../packages/desktop/src/process/services/employee1/routes/detect-provider');
    expect(mod.detectProviderFromUrl('https://api.openai.com/v1')).toBe('openai');
    expect(mod.detectProviderFromUrl('https://api.anthropic.com/v1')).toBe('anthropic');
    expect(mod.detectProviderFromUrl('https://api.deepseek.com/v1')).toBe('deepseek');
    expect(mod.detectProviderFromUrl('https://api.groq.com/openai/v1')).toBe('groq');
    expect(mod.detectProviderFromUrl('https://openrouter.ai/api/v1')).toBe('openrouter');
  });

  it('detects local providers from URLs and ports', async () => {
    const mod = await import('../../../packages/desktop/src/process/services/employee1/routes/detect-provider');
    expect(mod.detectProviderFromUrl('http://localhost:11434')).toBe('ollama');
    expect(mod.detectProviderFromUrl('http://localhost:1234/v1')).toBe('lmstudio');
    expect(mod.detectProviderFromUrl('http://192.168.1.100:8080')).toBe('custom');
    expect(mod.detectProviderFromUrl('https://unknown.example.com')).toBeNull();
  });

  it('detectProviderWithInfo returns full info', async () => {
    const mod = await import('../../../packages/desktop/src/process/services/employee1/routes/detect-provider');
    const result = mod.detectProviderWithInfo('https://api.openai.com/v1');
    expect(result).toBeDefined();
    expect(result!.providerId).toBe('openai');
    expect(result!.name).toBe('OpenAI');
  });
});

// ── Model Discovery ─────────────────────────────────────────────────

describe('Model Discovery', () => {
  it('discoverModels returns empty array for unknown host', async () => {
    const mod = await import('../../../packages/desktop/src/process/services/employee1/routes/model-discovery');
    const result = await mod.discoverModels('unknown', '', '');
    expect(result.models).toEqual([]);
    expect(result.status).toBe('unknown-host');
  });

  it('discoverModels returns no-key status when key missing', async () => {
    const mod = await import('../../../packages/desktop/src/process/services/employee1/routes/model-discovery');
    const result = await mod.discoverModels('openai', 'https://api.openai.com/v1', '');
    expect(result.status).toBe('no-key');
    expect(result.models).toEqual([]);
  });
});

// ── Default Models ──────────────────────────────────────────────────

describe('Default Models', () => {
  it('default-models.ts has expected structure', async () => {
    const mod = await import('../../../packages/desktop/src/process/services/employee1/routes/default-models');
    const defaults = mod.default;
    expect(Array.isArray(defaults)).toBe(true);
    expect(defaults.length).toBeGreaterThan(0);
    for (const dm of defaults) {
      expect(dm).toHaveProperty('name');
      expect(dm).toHaveProperty('provider');
      expect(dm).toHaveProperty('model');
    }
  });
});
