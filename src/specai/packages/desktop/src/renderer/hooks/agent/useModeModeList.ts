import { ipcBridge } from '@/common';
import useSWR from 'swr';

// Gemini 模型排序函数：Pro 优先，版本号降序
const sortGeminiModels = (models: { label: string; value: string }[]) => {
  return models.toSorted((a, b) => {
    const aPro = a.value.toLowerCase().includes('pro');
    const bPro = b.value.toLowerCase().includes('pro');

    if (aPro && !bPro) return -1;
    if (!aPro && bPro) return 1;

    const extractVersion = (name: string) => {
      const match = name.match(/(\d+\.?\d*)/);
      return match ? parseFloat(match[1]) : 0;
    };

    const aVersion = extractVersion(a.value);
    const bVersion = extractVersion(b.value);

    if (aVersion !== bVersion) {
      return bVersion - aVersion;
    }

    return a.value.localeCompare(b.value);
  });
};

const useModeModeList = (
  platform: string,
  base_url?: string,
  api_key?: string,
  try_fix?: boolean,
  bedrock_config?: {
    auth_method: 'accessKey' | 'profile';
    region: string;
    access_key_id?: string;
    secret_access_key?: string;
    profile?: string;
  },
  /** 递增此值可强制刷新（解决 Form.useWatch 闭包过期问题） */
  refreshToken?: number
) => {
  return useSWR(
    [platform + '/models', refreshToken ?? 0, { platform, base_url, api_key, try_fix, bedrock_config }],
    async ([_url, _token, { platform, base_url, api_key, try_fix, bedrock_config }]): Promise<{
      models: Array<{ label: string; value: string; provider?: string }>;
      fix_base_url?: string;
    }> => {
      // No-key providers (Ollama, LM Studio) don't need an API key
      const isNoKeyProvider = ['ollama', 'lmstudio', 'vllm', 'llamacpp'].includes(platform?.toLowerCase() || '');
      const hasUsableCredentials = platform === 'bedrock' ? !!bedrock_config : (!!api_key || isNoKeyProvider);

      if (hasUsableCredentials) {
        const res = await ipcBridge.mode.fetchModelList.invoke({
          base_url,
          api_key: api_key ?? '',
          try_fix,
          platform,
          bedrock_config,
        });

        // Normalize response to a standard model array
        // New format: { models: string[], status: 'ok'|'fallback', detected_platform? }
        // Old format: { models: [{id, name}] }
        // Legacy format: raw [...] array
        let rawModels: Array<string | { id: string; name: string }> = [];
        let fallbackModels: Array<{ id: string; name: string; provider?: string }> = [];

        if (Array.isArray(res)) {
          // Legacy: raw array
          rawModels = res;
        } else if (res && typeof res === 'object') {
          const obj = res as unknown as Record<string, unknown>;
          if (Array.isArray(obj.models)) {
            rawModels = obj.models as Array<string | { id: string; name: string }>;
          }
          // Fallback models returned when dynamic discovery fails
          if (Array.isArray(obj.fallback)) {
            fallbackModels = (obj.fallback as Array<{ model?: string; name?: string; provider?: string }>).map((f) => ({
              id: f.model || '',
              name: f.name || f.model || '',
              provider: f.provider,
            })).filter((f) => f.id);
          }
        }

        // When discovery returns no models, use fallbacks
        if (rawModels.length === 0 && fallbackModels.length > 0) {
          rawModels = fallbackModels;
        }

        let modelList = rawModels.map((v) => {
          // Handle both string and object formats
          if (typeof v === 'string') {
            return { label: v, value: v };
          }
          const entry = v as { id: string; name?: string; provider?: string };
          return {
            label: entry.name || entry.id,
            value: entry.id || entry.name || '',
            provider: entry.provider,
          };
        });

        // Gemini 优化排序
        if (platform?.includes('gemini')) {
          modelList = sortGeminiModels(modelList);
        }

        // 返回修复的 base_url（如果存在）
        if (res && typeof res === 'object' && !Array.isArray(res)) {
          const fixedBaseUrl = (res as unknown as Record<string, unknown>).fixed_base_url;
          if (fixedBaseUrl && typeof fixedBaseUrl === 'string') {
            return { models: modelList, fix_base_url: fixedBaseUrl };
          }
        }

        return { models: modelList };
      }

      return { models: [] };
    }
  );
};

export default useModeModeList;
