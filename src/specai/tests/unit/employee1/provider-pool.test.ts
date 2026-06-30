/**
 * ProviderPool — Unit Tests (mocked Pi SDK + ProcessConfig)
 *
 * Tests platform → Pi provider mapping through the public getModel() API,
 * and ProviderPool.initialize() with a mocked ProcessConfig and Pi SDK.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Hoisted mock references (accessible from vi.mock factory and test blocks)
// ---------------------------------------------------------------------------

const mockProcessConfigGet = vi.fn().mockResolvedValue([]);

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock('@earendil-works/pi-ai', () => ({
  getModel: vi.fn((provider: string, modelId: string) => {
    // Simulate Pi SDK — throw for known-unknown combos so safeGetModel returns null
    if (modelId === 'ghost') throw new Error('model not found');
    return { id: modelId, provider, name: `${provider}/${modelId}` };
  }),
}));

vi.mock('@process/utils/initStorage', () => ({
  ProcessConfig: {
    get: mockProcessConfigGet,
    set: vi.fn(),
  },
}));

vi.mock('@process/utils/utils', () => ({
  getDataPath: vi.fn(() => '/tmp/test-data'),
}));

// ---------------------------------------------------------------------------
// Subject under test
// ---------------------------------------------------------------------------

import { ProviderPool } from '@process/services/employee1/provider-pool';
import { getModel } from '@earendil-works/pi-ai';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ProviderPool — platform → Pi provider mapping', () => {
  let pool: ProviderPool;

  beforeEach(() => {
    vi.clearAllMocks();
    pool = new ProviderPool({ autoDetect: false });
  });

  it('maps openai correctly', () => {
    pool.getModel('openai', 'gpt-4o');
    expect(getModel).toHaveBeenCalledWith('openai', 'gpt-4o');
  });

  it('maps anthropic correctly', () => {
    pool.getModel('anthropic', 'claude-3');
    expect(getModel).toHaveBeenCalledWith('anthropic', 'claude-3');
  });

  it('maps gemini to google', () => {
    pool.getModel('gemini', 'gemini-pro');
    expect(getModel).toHaveBeenCalledWith('google', 'gemini-pro');
  });

  it('maps deepseek correctly', () => {
    pool.getModel('deepseek', 'deepseek-chat');
    expect(getModel).toHaveBeenCalledWith('deepseek', 'deepseek-chat');
  });

  it('maps xai correctly', () => {
    pool.getModel('xai', 'grok-1');
    expect(getModel).toHaveBeenCalledWith('xai', 'grok-1');
  });

  it('maps groq correctly', () => {
    pool.getModel('groq', 'mixtral');
    expect(getModel).toHaveBeenCalledWith('groq', 'mixtral');
  });

  it('maps cerebras correctly', () => {
    pool.getModel('cerebras', 'cerebras-model');
    expect(getModel).toHaveBeenCalledWith('cerebras', 'cerebras-model');
  });

  it('maps openrouter correctly', () => {
    pool.getModel('openrouter', 'any-model');
    expect(getModel).toHaveBeenCalledWith('openrouter', 'any-model');
  });

  it('maps mistral correctly', () => {
    pool.getModel('mistral', 'mistral-large');
    expect(getModel).toHaveBeenCalledWith('mistral', 'mistral-large');
  });

  it('maps minimax correctly', () => {
    pool.getModel('minimax', 'minimax-model');
    expect(getModel).toHaveBeenCalledWith('minimax', 'minimax-model');
  });

  it('maps azure to azure-openai-responses', () => {
    pool.getModel('azure', 'gpt-4');
    expect(getModel).toHaveBeenCalledWith('azure-openai-responses', 'gpt-4');
  });

  it('maps bedrock to amazon-bedrock', () => {
    pool.getModel('bedrock', 'claude');
    expect(getModel).toHaveBeenCalledWith('amazon-bedrock', 'claude');
  });

  it('maps moonshot to moonshotai', () => {
    pool.getModel('moonshot', 'moonshot-v1');
    expect(getModel).toHaveBeenCalledWith('moonshotai', 'moonshot-v1');
  });

  it('passes through unknown platforms', () => {
    pool.getModel('unknown-vendor', 'model-x');
    expect(getModel).toHaveBeenCalledWith('unknown-vendor', 'model-x');
  });

  it('covers all known platforms without throwing', () => {
    const platforms = [
      'openai', 'anthropic', 'deepseek', 'gemini', 'xai', 'groq',
      'cerebras', 'openrouter', 'mistral', 'minimax', 'azure', 'bedrock', 'moonshot',
    ];
    for (const p of platforms) {
      expect(() => pool.getModel(p, 'test-model')).not.toThrow();
    }
  });
});

describe('ProviderPool — initialize()', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads providers from ProcessConfig and sets current model', async () => {
    mockProcessConfigGet.mockResolvedValue([
      { id: 'openai', platform: 'openai', name: 'OpenAI', models: ['gpt-4o'], enabled: true },
    ]);
    const p = new ProviderPool(); // autoDetect: true by default

    await p.initialize();

    expect(p.getProviders()).toHaveLength(1);
    expect(p.getProviders()[0].id).toBe('openai');
    expect(p.getCurrentModel()).toBeDefined();
  });

  it('handles empty provider list', async () => {
    mockProcessConfigGet.mockResolvedValue([]);
    const p = new ProviderPool();

    await p.initialize();

    expect(p.getProviders()).toHaveLength(0);
  });

  it('skips disabled providers', async () => {
    mockProcessConfigGet.mockResolvedValue([
      { id: 'openai', platform: 'openai', name: 'OpenAI', models: ['gpt-4o'], enabled: true },
      { id: 'xai', platform: 'xai', name: 'xAI', models: ['grok-1'], enabled: false },
    ]);
    const p = new ProviderPool();

    await p.initialize();

    expect(p.getProviders()).toHaveLength(1);
    expect(p.getProviders()[0].id).toBe('openai');
  });

  it('falls back to default model when autoDetect is false', async () => {
    const p = new ProviderPool({ autoDetect: false });

    await p.initialize();

    expect(p.getCurrentModel()).toBeDefined();
  });

  it('handles ProcessConfig.get rejection gracefully', async () => {
    mockProcessConfigGet.mockRejectedValue(new Error('storage error'));
    const p = new ProviderPool();

    // Should not throw — loadFromStorage catches and falls through
    await p.initialize();
    expect(p.getProviders()).toHaveLength(0);
  });
});

describe('ProviderPool — getModel / setModel', () => {
  let pool: ProviderPool;

  beforeEach(() => {
    vi.clearAllMocks();
    pool = new ProviderPool({ autoDetect: false });
  });

  it('getModel returns null for unrecognised provider/model combo', () => {
    const result = pool.getModel('openai', 'ghost');
    expect(result).toBeNull();
  });

  it('getModel returns a model for recognised combos', () => {
    const result = pool.getModel('openai', 'gpt-4o');
    expect(result).not.toBeNull();
    expect(result!.id).toBe('gpt-4o');
  });

  it('setModel sets the current model for available combo', async () => {
    await pool.setModel('openai', 'gpt-4o');
    expect(pool.getCurrentModel()).toBeDefined();
    expect(pool.getCurrentModel()!.id).toBe('gpt-4o');
  });

  it('setModel throws for unavailable model', async () => {
    await expect(pool.setModel('openai', 'ghost')).rejects.toThrow(/not available/i);
  });
});

describe('ProviderPool — getProviders without load', () => {
  it('returns empty array when nothing is loaded', () => {
    const pool = new ProviderPool({ autoDetect: false });
    expect(pool.getProviders()).toEqual([]);
  });
});
