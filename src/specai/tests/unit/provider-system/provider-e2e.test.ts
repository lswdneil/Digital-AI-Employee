/**
 * E2E verification: provider list + logo matching + Pi SDK compatibility.
 * Run: npx vitest run tests/unit/provider-system/provider-e2e.test.ts
 */
import { describe, it, expect } from 'vitest';

// ── Frontend logo matching ─────────────────────────────────────────

describe('Frontend logo matching', () => {
  it('getProviderLogo finds DeepSeek logo by name', async () => {
    const { getProviderLogo } = await import(
      '../../../packages/desktop/src/renderer/utils/model/modelPlatforms'
    );
    const logo = getProviderLogo({ name: 'DeepSeek' });
    expect(logo).toBeTruthy();
    expect(logo).toContain('deepseek.svg');
  });

  it('getProviderLogo finds logos for all providers', async () => {
    const { getProviderLogo } = await import(
      '../../../packages/desktop/src/renderer/utils/model/modelPlatforms'
    );
    // Known providers that have logo files
    const providers = [
      { name: 'OpenAI', id: 'openai', file: 'openai.svg' },
      { name: 'Anthropic', id: 'anthropic', file: 'anthropic.svg' },
      { name: 'DeepSeek', id: 'deepseek', file: 'deepseek.svg' },
    ];
    for (const p of providers) {
      const logo = getProviderLogo({ name: p.name, platform: p.id });
      expect(logo).toBeTruthy();
      expect(logo).toContain(p.file);
    }
  });
});

// ── Provider list merge logic ───────────────────────────────────────

describe('Provider list merge logic', () => {
  it('simulates AddPlatformModal merge', async () => {
    const reg = await import('../../../packages/desktop/src/process/services/employee1/routes/provider-registry');
    const { MODEL_PLATFORMS, getProviderLogo } = await import(
      '../../../packages/desktop/src/renderer/utils/model/modelPlatforms'
    );

    // Backend providers (same as GET /api/providers/list)
    const backendProviders = reg.listProviderIds().map((id) => reg.getProviderDef(id)).filter(Boolean);
    const merged = backendProviders.map((bp) => ({
      value: bp!.id,
      name: bp!.name,
      logo: getProviderLogo({ name: bp!.name, platform: bp!.id }),
      platform: bp!.id,
    }));

    // Add special platforms only
    const existingIds = new Set(merged.map((m) => m.value));
    for (const mp of MODEL_PLATFORMS) {
      const isSpecial = ['new-api', 'gemini', 'gemini-vertex-ai', 'bedrock'].includes(mp.platform)
        || (mp.platform === 'custom' && mp.value === 'custom');
      if (isSpecial && !existingIds.has(mp.value)) {
        merged.push({ value: mp.value, name: mp.name, logo: mp.logo, platform: mp.platform });
      }
    }

    // Verify key providers present with logos
    const deepseek = merged.find((p) => p.value === 'deepseek');
    expect(deepseek).toBeDefined();
    expect(deepseek!.name).toBe('DeepSeek');
    expect(deepseek!.logo).toContain('deepseek.svg');

    const openai = merged.find((p) => p.value === 'openai');
    expect(openai).toBeDefined();
    expect(openai!.logo).toContain('openai.svg');

    // No duplicates
    expect(merged.filter((p) => p.value === 'openai').length).toBe(1);
    expect(merged.filter((p) => p.value === 'deepseek').length).toBe(1);

    // Reasonable count
    expect(merged.length).toBeGreaterThan(10);
    expect(merged.length).toBeLessThan(65);
  });
});

// ── Pi SDK compatibility ────────────────────────────────────────────

describe('Pi SDK provider compatibility', () => {
  it('Pi SDK has deepseek provider', async () => {
    const pi = await import('@earendil-works/pi-ai');
    expect(pi.getProviders()).toContain('deepseek');
    const models = pi.getModels('deepseek');
    expect(models.length).toBeGreaterThan(0);
    const model = pi.getModel('deepseek', 'deepseek-v4-flash');
    expect(model).toBeDefined();
    expect(model!.baseUrl).toContain('deepseek.com');
  });
});
