/**
 * Default models seeded on first install + fallback model lists.
 *
 * When dynamic discovery (GET /v1/models) fails or is unavailable,
 * these curated lists provide model autocomplete so users don't have
 * to type model IDs manually.
 */
export interface DefaultModel {
  name: string;
  provider: string;
  model: string;
  baseUrl: string;
}

// ── Per-provider fallback model lists ──────────────────────────────
// Used by the frontend when dynamic discovery fails.
// Order: most capable / recommended models first.

const DEFAULT_MODELS: DefaultModel[] = [
  // ── OpenAI ──
  { name: "GPT-4o", provider: "openai", model: "gpt-4o", baseUrl: "" },
  { name: "GPT-4o Mini", provider: "openai", model: "gpt-4o-mini", baseUrl: "" },
  { name: "GPT-4.1", provider: "openai", model: "gpt-4.1", baseUrl: "" },
  { name: "GPT-4.1 Mini", provider: "openai", model: "gpt-4.1-mini", baseUrl: "" },
  { name: "GPT-4.1 Nano", provider: "openai", model: "gpt-4.1-nano", baseUrl: "" },
  { name: "o3", provider: "openai", model: "o3", baseUrl: "" },
  { name: "o4-mini", provider: "openai", model: "o4-mini", baseUrl: "" },

  // ── Anthropic ──
  { name: "Claude Sonnet 4", provider: "anthropic", model: "claude-sonnet-4-20250514", baseUrl: "" },
  { name: "Claude Haiku 3.5", provider: "anthropic", model: "claude-3-5-haiku-20241022", baseUrl: "" },
  { name: "Claude Opus 4", provider: "anthropic", model: "claude-opus-4-20250514", baseUrl: "" },

  // ── DeepSeek ──
  { name: "DeepSeek V4 Flash", provider: "deepseek", model: "deepseek-v4-flash", baseUrl: "" },
  { name: "DeepSeek V4 Pro", provider: "deepseek", model: "deepseek-v4-pro", baseUrl: "" },
  { name: "DeepSeek Chat", provider: "deepseek", model: "deepseek-chat", baseUrl: "" },
  { name: "DeepSeek R1", provider: "deepseek", model: "deepseek-reasoner", baseUrl: "" },
  { name: "DeepSeek V3", provider: "deepseek", model: "deepseek-chat", baseUrl: "" },

  // ── Google / Gemini ──
  { name: "Gemini 2.5 Pro", provider: "google", model: "gemini-2.5-pro-exp-03-25", baseUrl: "" },
  { name: "Gemini 2.5 Flash", provider: "google", model: "gemini-2.5-flash-preview-04-17", baseUrl: "" },
  { name: "Gemini 2.0 Flash", provider: "google", model: "gemini-2.0-flash", baseUrl: "" },

  // ── Groq ──
  { name: "Llama 4 Scout", provider: "groq", model: "meta-llama/llama-4-scout-17b-16e-instruct", baseUrl: "" },
  { name: "Llama 4 Maverick", provider: "groq", model: "meta-llama/llama-4-maverick-17b-128e-instruct", baseUrl: "" },
  { name: "DeepSeek R1 Distill Llama 70B", provider: "groq", model: "deepseek-r1-distill-llama-70b", baseUrl: "" },

  // ── Mistral ──
  { name: "Mistral Large", provider: "mistral", model: "mistral-large-2411", baseUrl: "" },
  { name: "Mistral Small", provider: "mistral", model: "mistral-small-2501", baseUrl: "" },
  { name: "Codestral", provider: "mistral", model: "codestral-2501", baseUrl: "" },

  // ── Together AI ──
  { name: "Llama 4 Scout (Together)", provider: "together", model: "meta-llama/Llama-4-Scout-17B-16E-Instruct", baseUrl: "" },
  { name: "DeepSeek R1 (Together)", provider: "together", model: "deepseek-ai/DeepSeek-R1", baseUrl: "" },

  // ── Fireworks ──
  { name: "Llama 4 Scout (Fireworks)", provider: "fireworks", model: "accounts/fireworks/models/llama4-scout-instruct-basic", baseUrl: "" },
  { name: "DeepSeek R1 (Fireworks)", provider: "fireworks", model: "accounts/fireworks/models/deepseek-r1", baseUrl: "" },

  // ── Cerebras ──
  { name: "Llama 4 Scout (Cerebras)", provider: "cerebras", model: "llama4-scout-17b-16e-instruct", baseUrl: "" },

  // ── Perplexity ──
  { name: "Sonar Pro", provider: "perplexity", model: "sonar-pro", baseUrl: "" },

  // ── xAI ──
  { name: "Grok 3", provider: "xai", model: "grok-3", baseUrl: "" },
  { name: "Grok 3 Mini", provider: "xai", model: "grok-3-mini", baseUrl: "" },

  // ── OpenRouter ──
  { name: "Claude Sonnet 4 (OpenRouter)", provider: "openrouter", model: "anthropic/claude-sonnet-4", baseUrl: "" },
  { name: "GPT-4o (OpenRouter)", provider: "openrouter", model: "openai/gpt-4o", baseUrl: "" },
  { name: "DeepSeek R1 (OpenRouter)", provider: "openrouter", model: "deepseek/deepseek-r1", baseUrl: "" },

  // ── ZAI ──
  { name: "DeepSeek Chat (ZAI)", provider: "zai", model: "deepseek-chat", baseUrl: "" },

  // ── Hugging Face ──
  { name: "Llama 4 Scout (HF)", provider: "huggingface", model: "meta-llama/Llama-4-Scout-17B-16E-Instruct", baseUrl: "" },
  { name: "Qwen 2.5 (HF)", provider: "huggingface", model: "Qwen/Qwen2.5-72B-Instruct", baseUrl: "" },
  // ── StepFun (阶跃星辰) ──
  { name: "Step 3.7 Flash", provider: "stepfun", model: "step-3.7-flash", baseUrl: "" },
  { name: "Step 3.5 Flash", provider: "stepfun", model: "step-3.5-flash", baseUrl: "" },
  { name: "Step 3.5 Flash (2603)", provider: "stepfun", model: "step-3.5-flash-2603", baseUrl: "" },
  { name: "Step Audio 2.5 Chat", provider: "stepfun", model: "stepaudio-2.5-chat", baseUrl: "" },
  { name: "Step Router v1", provider: "stepfun", model: "step-router-v1", baseUrl: "" },
  { name: "Step 1o Audio", provider: "stepfun", model: "step-1o-audio", baseUrl: "" },
  { name: "Step Audio 2", provider: "stepfun", model: "step-audio-2", baseUrl: "" },
  { name: "Step Audio 2 Mini", provider: "stepfun", model: "step-audio-2-mini", baseUrl: "" },
  { name: "Step Audio R1.1", provider: "stepfun", model: "step-audio-r1.1", baseUrl: "" },
];

/**
 * Get fallback model suggestions for a specific provider.
 * Returns an empty array when no curated list exists.
 */
export function getFallbackModels(provider: string): DefaultModel[] {
  const lower = provider.toLowerCase();
  return DEFAULT_MODELS.filter(
    (m) => m.provider.toLowerCase() === lower
  );
}

/**
 * Get fallback model ID strings for a specific provider.
 */
export function getFallbackModelIds(provider: string): string[] {
  return getFallbackModels(provider).map((m) => m.model);
}

/**
 * Generate fallback model suggestions for local/self-hosted providers.
 * These are common models users might be running locally.
 */
export function getLocalFallbackModels(): DefaultModel[] {
  return [
    { name: "Qwen 2.5 (7B)", provider: "ollama", model: "qwen2.5:7b", baseUrl: "" },
    { name: "Qwen 2.5 (14B)", provider: "ollama", model: "qwen2.5:14b", baseUrl: "" },
    { name: "Qwen 2.5 (32B)", provider: "ollama", model: "qwen2.5:32b", baseUrl: "" },
    { name: "Qwen 2.5 (72B)", provider: "ollama", model: "qwen2.5:72b", baseUrl: "" },
    { name: "Llama 4 Scout", provider: "ollama", model: "llama4-scout:17b", baseUrl: "" },
    { name: "Llama 3.1 (8B)", provider: "ollama", model: "llama3.1:8b", baseUrl: "" },
    { name: "Llama 3.1 (70B)", provider: "ollama", model: "llama3.1:70b", baseUrl: "" },
    { name: "DeepSeek R1 (7B)", provider: "ollama", model: "deepseek-r1:7b", baseUrl: "" },
    { name: "DeepSeek R1 (14B)", provider: "ollama", model: "deepseek-r1:14b", baseUrl: "" },
    { name: "DeepSeek R1 (32B)", provider: "ollama", model: "deepseek-r1:32b", baseUrl: "" },
    { name: "Mistral (7B)", provider: "ollama", model: "mistral:7b", baseUrl: "" },
    { name: "Codestral", provider: "ollama", model: "codestral:latest", baseUrl: "" },
    { name: "Phi-4", provider: "ollama", model: "phi4:latest", baseUrl: "" },
    { name: "Gemma 3 (12B)", provider: "ollama", model: "gemma3:12b", baseUrl: "" },
    { name: "Gemma 3 (27B)", provider: "ollama", model: "gemma3:27b", baseUrl: "" },
    // LM Studio models (same ecosystem as Ollama)
    { name: "Qwen 2.5 (7B)", provider: "lmstudio", model: "qwen2.5:7b", baseUrl: "" },
    { name: "Llama 3.1 (8B)", provider: "lmstudio", model: "llama3.1:8b", baseUrl: "" },
    { name: "DeepSeek R1 (7B)", provider: "lmstudio", model: "deepseek-r1:7b", baseUrl: "" },
  ];
}

export default DEFAULT_MODELS;
