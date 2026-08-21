/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * ProviderPool — multi-LLM provider pool for Employee #1.
 *
 * Loads provider configurations from the app's storage system (ProcessConfig
 * or a JSON file fallback) and creates Pi SDK Model references for each
 * available provider/model combination. Supports switching between models
 * at runtime.
 *
 * @see phase1-full.md Task A
 */

import { getModel, getModels, type Model } from '@earendil-works/pi-ai';
import * as path from 'path';
import * as fs from 'fs/promises';

/**
 * Runtime-safe wrapper around getModel for dynamic provider/model lookups.
 *
 * Uses Pi SDK's getModel with proper type parameters rather than
 * casting through `unknown` -> `any`. The Pi SDK signature uses
 * generic constraints at compile time; at runtime all arguments are
 * strings, so we call with string typing and catch mismatches gracefully.
 */
export function safeGetModel(provider: string, modelId: string, baseUrl?: string): Model<string> | null {
  try {
    // Try Pi SDK's built-in model registry first
    const model = (getModel as (p: string, m: string) => Model<string>)(provider, modelId);
    if (model) return model;

    // Model ID not found — try any model under this provider
    const models = (getModels as (p: string) => Model<string>[])(provider);
    if (models && models.length > 0) {
      console.warn(`[ProviderPool] Model "${modelId}" not found for "${provider}", using first available: "${models[0].id}"`);
      return models[0];
    }

    // Provider not found in Pi SDK — create a dynamic OpenAI-compatible model
    // This handles custom providers, Ollama, LM Studio, etc.
    console.warn(`[ProviderPool] Provider "${provider}" not in Pi SDK, creating dynamic model`);
    const dynModel = {
      id: modelId,
      name: modelId.replace(/-/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase()),
      api: 'openai-completions',
      provider,
      baseUrl: baseUrl || `https://api.${provider}.com/v1`,
      compat: 'openai',
      reasoning: false,
      thinkingLevelMap: { off: 'off', minimal: 'off', low: 'off', medium: 'off', high: 'off', xhigh: 'off' },
      input: ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 4096,
      maxTokens: 4096,
    } as unknown as Model<string>;
    return dynModel;
  } catch (err) {
    console.warn(`[ProviderPool] safeGetModel failed for ${provider}/${modelId}:`, err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ProviderPoolOptions {
  /** Default model to use when no preference is set. */
  defaultModel?: string;
  /** Default provider ID. */
  defaultProvider?: string;
  /** Whether to auto-detect available providers. */
  autoDetect?: boolean;
}

export interface ProviderInfo {
  id: string;
  name: string;
  type: string;
  models: ModelInfo[];
  isAvailable: boolean;
  baseUrl?: string;
  /** API key (kept for injecting into the Pi SDK auth storage at runtime). */
  apiKey?: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
}

/**
 * Maps IProvider.platform values from storage to Pi KnownProvider strings.
 * Unknown platforms are passed through as-is; Pi may reject them at runtime.
 */
const PLATFORM_TO_PI_PROVIDER: Record<string, string> = {
  openai: 'openai',
  anthropic: 'anthropic',
  deepseek: 'deepseek',
  gemini: 'google',
  xai: 'xai',
  groq: 'groq',
  cerebras: 'cerebras',
  openrouter: 'openrouter',
  mistral: 'mistral',
  minimax: 'minimax',
  azure: 'azure-openai-responses',
  bedrock: 'amazon-bedrock',
  moonshot: 'moonshotai',
  'moonshot-ai': 'moonshotai',
};

/**
 * Providers not natively supported by Pi SDK that use an OpenAI-compatible API.
 * For these, safeGetModel will fall back to using the first available model
 * from the same Pi provider or create a bare model entry.
 */
const OPENAI_COMPATIBLE_PROVIDERS = new Set([
  'together', 'fireworks', 'perplexity', 'novita',
  'siliconflow', 'zhipu', 'ark', 'qianfan',
  'hunyuan', 'lingyi', 'ppio', 'modelscope',
]);

// ---------------------------------------------------------------------------
// ProviderPool
// ---------------------------------------------------------------------------

export class ProviderPool {
  private _providers: ProviderInfo[] = [];
  currentModel?: Model<string>;
  private options: Required<ProviderPoolOptions>;

  constructor(options?: ProviderPoolOptions) {
    this.options = {
      defaultModel: options?.defaultModel ?? 'claude-sonnet-4-20250514',
      defaultProvider: options?.defaultProvider ?? 'anthropic',
      autoDetect: options?.autoDetect ?? true,
    };
  }

  /**
   * Initialize: load providers from storage, set the current model from defaults.
   */
  async initialize(): Promise<void> {
    if (this.options.autoDetect) {
      await this.loadFromStorage();
    }
    console.log(`[ProviderPool] initialize: loaded ${this._providers.length} provider(s):`, this._providers.map((p) => `${p.type}(${(p.models || []).length}m)`).join(', '));

    // Priority 1: Use the first available provider loaded from storage
    // (user-configured provider with API key etc.)
    if (this._providers.length > 0 && this._providers[0]?.models?.length > 0) {
      const provider = this._providers[0];
      const modelId = provider.models[0].id;
      this.currentModel = safeGetModel(provider.type, modelId, (provider as any).baseUrl) ?? undefined;
      if (this.currentModel) return;
    }

    // Priority 2: Fall back to the configured default
    const piProvider = PLATFORM_TO_PI_PROVIDER[this.options.defaultProvider] ?? this.options.defaultProvider;
    this.currentModel = safeGetModel(piProvider, this.options.defaultModel) ?? undefined;
  }

  /**
   * Reload providers from storage and refresh the current model.
   * Call this after a user adds/updates/deletes a provider via the UI.
   * Does NOT re-initialize the Pi SDK session, but makes new models available.
   */
  async reload(): Promise<void> {
    await this.loadFromStorage();
    // Priority 1: Use the first available provider from reloaded storage
    // (user-configured provider with API key etc.)
    if (this._providers.length > 0 && this._providers[0]?.models?.length > 0) {
      const provider = this._providers[0];
      const modelId = provider.models[0].id;
      this.currentModel = safeGetModel(provider.type, modelId, (provider as any).baseUrl) ?? undefined;
      if (this.currentModel) return;
    }
    // Priority 2: Fall back to refreshing the existing model (if any)
    if (this.currentModel) {
      const existing = this.currentModel;
      const refreshed = this.getModel(existing.provider || '', existing.id || '');
      if (refreshed) this.currentModel = refreshed;
    }
  }

  /** Get all available providers. */
  getProviders(): ProviderInfo[] {
    return [...this._providers];
  }

  /**
   * Get a Pi SDK Model reference for the given provider and model ID.
   * Returns null if the provider/model combo is not recognised by Pi.
   */
  getModel(providerId: string, modelId: string): Model<any> | null {
    const piProvider = PLATFORM_TO_PI_PROVIDER[providerId] ?? providerId;
    return safeGetModel(piProvider, modelId);
  }

  /** Get the current active model. */
  getCurrentModel(): Model<any> | undefined {
    return this.currentModel;
  }

  /** Switch to a different model. Persists the selection. */
  async setModel(providerId: string, modelId: string): Promise<void> {
    const model = this.getModel(providerId, modelId);
    if (!model) {
      throw new Error(`Model "${modelId}" is not available for provider "${providerId}"`);
    }
    this.currentModel = model;

    // Persist the selection
    try {
      const { ProcessConfig } = await import('@process/utils/initStorage');
      const configAccess = ProcessConfig as unknown as { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<unknown> };
      await configAccess.set('employee1.defaultModel', { id: providerId, use_model: modelId });
    } catch {
      // Persistence is best-effort
    }
  }

  // -----------------------------------------------------------------------
  // Internal
  // -----------------------------------------------------------------------

  /** Load provider configs from storage. */
  private async loadFromStorage(): Promise<void> {
    let rawProviders: unknown[] | null = null;

    // Primary: ProcessConfig
    try {
      const { ProcessConfig } = await import('@process/utils/initStorage');
      const configAccess = ProcessConfig as unknown as { get(key: string): Promise<unknown> };
      const stored = await configAccess.get('providers');
      if (Array.isArray(stored) && stored.length > 0) {
        rawProviders = stored;
        console.log(`[ProviderPool] loadFromStorage: got ${rawProviders.length} provider(s) from ProcessConfig`);
      } else {
        console.log(`[ProviderPool] loadFromStorage: ProcessConfig providers empty (${JSON.stringify(stored)?.slice(0, 80)})`);
      }
    } catch (err) {
      console.error(`[ProviderPool] loadFromStorage: ProcessConfig read failed:`, err);
    }

    // Fallback: JSON file (same file as server.ts saveProviders).
    // Also used as primary source when ProcessConfig returns empty.
    // The server.saveProviders() writes to this file but NOT to ProcessConfig.
    if (!rawProviders || rawProviders.length === 0) {
      try {
        const { getDataPath } = await import('@process/utils/utils');
      const filePath = path.join(getDataPath(), 'employee1-providers.json');
      const content = await fs.readFile(filePath, 'utf-8');
        // Strip a UTF-8 BOM if present — PowerShell Set-Content -Encoding
        // UTF8 (and some editors) write one, and JSON.parse rejects it,
        // which silently emptied the provider list and made every prompt
        // fall back to the anthropic default ("No API key found").
        const cleaned = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
        const parsed = JSON.parse(cleaned);
        rawProviders = Array.isArray(parsed) ? parsed : (parsed as Record<string, unknown>).providers as unknown[];
        console.log(`[ProviderPool] loadFromStorage: read ${rawProviders.length} provider(s) from ${filePath}`);
      } catch (err) {
        console.error(`[ProviderPool] loadFromStorage: file read FAILED:`, err);
        rawProviders = [];
      }
    }

    // Build provider info list
    this._providers = [];
    for (const p of rawProviders) {
      const entry = p as Record<string, unknown>;
      if (entry.enabled === false) continue;

      let providerType = String(entry.platform ?? entry.type ?? '');

      // If the saved platform is 'custom' (or empty), try to detect the actual
      // provider from the base_url. This handles users who selected "Custom"
      // from the dropdown when setting up e.g. DeepSeek, causing Pi SDK to
      // look for CUSTOM_API_KEY which doesn't exist.
      if (!providerType || providerType === 'custom') {
        const baseUrl = String(entry.base_url ?? '');
        if (baseUrl) {
          try {
            const { detectProviderFromUrl } = await import('./routes/detect-provider');
            const detected = detectProviderFromUrl(baseUrl);
            if (detected && detected !== 'custom') {
              console.log(`[ProviderPool] Detected provider "${detected}" from URL "${baseUrl}" (was "${providerType}")`);
              providerType = detected;
            }
          } catch {
            // detection is best-effort
          }
        }
      }
      const rawModels = entry.models;
      const modelIds: string[] = Array.isArray(rawModels)
        ? rawModels.map((m: unknown) => (typeof m === 'string' ? m : String((m as Record<string, unknown>).id ?? '')))
        : [];

      const models: ModelInfo[] = modelIds.map((id) => ({
        id,
        name: id,
        // ⚠️ 必须用 providerType（如 'deepseek'）而非 entry.id（UUID），
        // 否则 safeGetModel 会用 UUID 去 Pi SDK 查 provider，永远查不到
        provider: providerType,
      }));

      this._providers.push({
        id: String(entry.id ?? providerType),
        name: String(entry.name ?? providerType),
        type: providerType,
        models,
        isAvailable: true,
        baseUrl: String(entry.base_url ?? entry.baseUrl ?? ''),
        apiKey: String(entry.api_key ?? entry.apiKey ?? ''),
      });
    }
  }

  // -----------------------------------------------------------------------
  // Global singleton — created once at startup, reload() when providers change
  // -----------------------------------------------------------------------
  private static _instance: ProviderPool | null = null;

  /**
   * Get the global singleton instance. Creates and initializes on first call.
   */
  static async getInstance(): Promise<ProviderPool> {
    if (!ProviderPool._instance) {
      ProviderPool._instance = new ProviderPool({ autoDetect: true });
      await ProviderPool._instance.initialize();
    }
    return ProviderPool._instance;
  }

  /**
   * Reload the global singleton (call after provider CRUD).
   */
  static async reloadInstance(): Promise<void> {
    if (ProviderPool._instance) {
      await ProviderPool._instance.reload();
    } else {
      ProviderPool._instance = new ProviderPool({ autoDetect: true });
      await ProviderPool._instance.initialize();
    }
  }

  /**
   * Reset the singleton (for testing or full refresh).
   */
  static resetInstance(): void {
    ProviderPool._instance = null;
  }
}
