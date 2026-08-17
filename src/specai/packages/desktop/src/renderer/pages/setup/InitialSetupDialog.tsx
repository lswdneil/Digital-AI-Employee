/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * InitialSetupDialog — Modal overlay first-run setup (DeepSeek-GUI pattern).
 *
 * Features:
 * - Provider preset cards with known base URLs and Get Key links
 * - Data-driven API key detection (no flag drift)
 * - End-to-end test connection (detect → fetch-models → chat completion probe)
 * - Live theme/language preview during setup
 * - Atomic provider save via backend API
 * - Uses explicit backend port for fetch URLs (Electron file:// compat)
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Close, PreviewCloseOne, PreviewOpen, Sun, Moon, Monitor } from '@icon-park/react';
import { Button, Message } from '@arco-design/web-react';

export type SetupMode = 'required' | 'preview';

interface Props {
  mode: SetupMode;
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// Provider presets
// ---------------------------------------------------------------------------

interface ProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  keyHint: string;
  keyUrl: string;
  keyPlaceholder: string;
}

const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    keyHint: 'Visit platform.deepseek.com to get your API key',
    keyUrl: 'https://platform.deepseek.com/usage',
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    keyHint: 'Visit platform.openai.com to get your API key',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyHint: 'Visit console.anthropic.com to get your API key',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyPlaceholder: 'sk-ant-...',
  },
  {
    id: 'ollama',
    name: 'Ollama (Local)',
    baseUrl: 'http://localhost:11434/v1',
    keyHint: 'No API key needed for local Ollama — leave blank',
    keyUrl: '',
    keyPlaceholder: 'No key needed (local)',
  },
];

const THEMES: { value: 'light' | 'dark' | 'system'; icon: typeof Sun; label: string }[] = [
  { value: 'system', icon: Monitor, label: 'System' },
  { value: 'light', icon: Sun, label: 'Light' },
  { value: 'dark', icon: Moon, label: 'Dark' },
];

const LANG_OPTIONS = [
  { code: 'zh-CN', label: '简体中文' },
  { code: 'en-US', label: 'English' },
  { code: 'ja-JP', label: '日本語' },
  { code: 'ko-KR', label: '한국어' },
];

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const InitialSetupDialog: React.FC<Props> = ({ mode, onClose }) => {
  const { t, i18n } = useTranslation();
  const isPreview = mode === 'preview';

  const [selectedPreset, setSelectedPreset] = useState<string>('deepseek');
  const [baseUrl, setBaseUrl] = useState('https://api.deepseek.com/v1');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>('system');
  // Start from the app's current language instead of hardcoding zh-CN.
  // Previously this dialog opened after login and force-switched the whole
  // UI back to Chinese whenever the user had chosen another language.
  const [locale, setLocale] = useState<string>(() => i18n.language || 'zh-CN');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testStatus, setTestStatus] = useState<'idle' | 'testing' | 'ok' | 'fail' | 'e2e-ok'>('idle');
  const [detectedProvider, setDetectedProvider] = useState<string | null>(null);
  const [detectedModels, setDetectedModels] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const preset = PROVIDER_PRESETS.find((p) => p.id === selectedPreset) ?? PROVIDER_PRESETS[0];
  const needsKey = preset.id !== 'ollama';
  const canProceed = baseUrl.trim().length > 0 && (!needsKey || apiKey.trim().length > 0);
  const canTest = baseUrl.trim().length > 0 && (!needsKey || apiKey.trim().length > 0);

  // Resolve backend API base. Electron renderer runs on file:// so relative URL fetch won't resolve.
  const apiBase = (): string => {
    try {
      const bp = (typeof window !== 'undefined' && (window as any).__backendPort) || 0;
      return bp ? `http://127.0.0.1:${bp}` : '';
    } catch { return ''; }
  };

  // Live locale preview — skip when the dialog's locale already matches the
  // app language so opening the dialog never resets the user's choice.
  useEffect(() => {
    if (locale === i18n.language) return;
    i18n.changeLanguage(locale).catch(() => {});
    document.documentElement.lang = locale;
  }, [locale, i18n]);

  const applyThemeLive = useCallback((t: 'light' | 'dark' | 'system') => {
    setTheme(t);
    const root = document.documentElement;
    if (t === 'system') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      root.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
    } else {
      root.setAttribute('data-theme', t);
    }
  }, []);

  const handleSelectPreset = useCallback((presetId: string) => {
    const p = PROVIDER_PRESETS.find((pr) => pr.id === presetId);
    if (!p) return;
    setSelectedPreset(presetId);
    setBaseUrl(p.baseUrl);
    setApiKey('');
    setTestStatus('idle');
    setDetectedProvider(null);
    setDetectedModels([]);
    setError(null);
  }, []);

  // --- test connection ---
  const handleTestConnection = useCallback(async () => {
    if (!canTest) return;
    setTesting(true);
    setTestStatus('testing');
    setError(null);
    setDetectedProvider(null);
    setDetectedModels([]);

    const base = apiBase();
    const detectUrl = `${base}/api/providers/detect`;
    const modelUrl = `${base}/api/providers/fetch-models`;

    try {
      const detectRes = await fetch(detectUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl }),
      });
      const detectData = detectRes.ok ? await detectRes.json() : {};
      const detected = detectData?.provider || detectData?.name || null;
      setDetectedProvider(detected);

      let models: string[] = [];
      try {
        const modelRes = await fetch(modelUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ baseUrl, apiKey, provider: detected || 'custom' }),
        });
        const modelData = modelRes.ok ? await modelRes.json() : {};
        models = modelData?.models?.map((m: any) => m.id || m) ?? [];
        if (models.length > 0) setDetectedModels(models);
      } catch { /* optional */ }

      if (apiKey.trim()) {
        try {
          const probePayload = { model: models[0] || 'deepseek-chat', messages: [{ role: 'user', content: 'hi' }], max_tokens: 5 };
          const probeRes = await fetch(baseUrl.replace(/\/+$/, '') + '/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
            body: JSON.stringify(probePayload),
          });
          setTestStatus(probeRes.ok ? 'e2e-ok' : 'ok');
        } catch { setTestStatus('ok'); }
      } else {
        setTestStatus('ok');
      }
    } catch {
      setTestStatus('fail');
    }
    setTesting(false);
  }, [baseUrl, apiKey, canTest]);
  // --- save (atomic: creates provider via backend API) ---
  const handleSave = useCallback(async () => {
    if (!canProceed) return;
    setSaving(true);
    setError(null);
    try {
      if (baseUrl.trim()) {
        // Auto-discover models if the user didn't click "Test" first
        let models = detectedModels;
        if (models.length === 0 && apiKey.trim()) {
          const base = apiBase();
          try {
            const modelRes = await fetch(`${base}/api/providers/fetch-models`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ baseUrl, apiKey, provider: detectedProvider || preset.id || 'custom' }),
            });
            const modelData = modelRes.ok ? await modelRes.json() : {};
            models = modelData?.models?.map((m: any) => m.id || m) ?? [];
          } catch { /* model discovery is optional */ }
        }

        // Fallback models for known providers when discovery returns nothing
        if (models.length === 0 && preset.id === 'deepseek') {
          models = ['deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-chat', 'deepseek-reasoner'];
        }

        const providerPayload: Record<string, any> = {
          name: detectedProvider || preset.id || 'custom',
          platform: detectedProvider || preset.id || 'custom',
          base_url: baseUrl,
          api_key: apiKey || '',
          models: models.length > 0 ? models : (preset.id === 'ollama' ? [] : undefined),
        };
        Object.keys(providerPayload).forEach((k) => { if (providerPayload[k] === undefined) delete providerPayload[k]; });

        const base = apiBase();
        const r = await fetch(`${base}/api/providers`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(providerPayload),
        });
        if (!r.ok) {
          const errText = await r.text().catch(() => 'unknown');
          throw new Error(`Failed to save provider (${r.status}): ${errText.substring(0, 120)}`);
        }
      }
      Message.success(t('common.setupInit.saveSuccess') || 'Setup complete!');
      onClose();
    } catch (e) {
      setError(String(e));
    }
    setSaving(false);
  }, [baseUrl, apiKey, detectedProvider, detectedModels, preset, t, onClose, canProceed]);

  const handleOpenKeyUrl = useCallback((url: string) => {
    if (!url) return;
    try { window.open(url, '_blank', 'noopener'); } catch { /* ignore */ }
  }, []);

  return (
    <div className='fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[rgba(0,0,0,0.45)] backdrop-blur-[6px] p-16px'>
      <div className='w-full max-w-600px bg-2 rd-16px border border-border-2 shadow-2xl flex flex-col max-h-[calc(100vh-32px)]'>
        {/* Header */}
        <div className='shrink-0 border-b border-border-2 px-20px py-16px'>
          <div className='flex items-start justify-between gap-12px'>
            <div>
              <div className='inline-flex items-center gap-6px rd-6px bg-primary-1 text-primary-6 px-10px py-4px text-12px font-medium'>
                {isPreview ? t('common.setupInit.previewBadge') : t('common.setupInit.requiredBadge')}
              </div>
              <h1 className='mt-12px text-20px font-bold text-t-primary m-0'>{t('common.setupInit.title')}</h1>
              <p className='mt-4px text-14px text-t-secondary m-0'>{t('common.setupInit.subtitle')}</p>
            </div>
            <button type='button' onClick={onClose} className='shrink-0 w-36px h-36px flex items-center justify-center rd-1/2 bg-3 border-none cursor-pointer text-t-tertiary hover:bg-4 hover:text-t-primary transition-colors'>
              <Close size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className='flex-1 overflow-y-auto px-20px py-16px space-y-16px'>
          {/* Provider preset cards */}
          <div className='space-y-8px'>
            <div className='text-13px font-medium text-t-primary'>AI Provider</div>
            <div className='grid grid-cols-2 gap-8px min-[560px]:grid-cols-4'>
              {PROVIDER_PRESETS.map((p) => {
                const active = selectedPreset === p.id;
                return (
                  <button
                    key={p.id}
                    type='button'
                    onClick={() => handleSelectPreset(p.id)}
                    className={`flex flex-col items-center gap-4px rd-8px py-10px px-6px border cursor-pointer text-12px transition-all
                      ${active ? 'bg-primary-1 border-primary-6 text-primary-6 font-medium shadow-sm' : 'bg-transparent border-border-2 text-t-primary hover:bg-3 hover:border-primary-3'}`}
                  >
                    <span className='text-13px font-semibold'>{p.name}</span>
                    <span className='text-11px text-t-tertiary truncate max-w-full'>{p.id === 'ollama' ? 'Local' : 'API'}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* API Key */}
          <div className='space-y-8px'>
            <div className='text-13px font-medium text-t-primary'>
              API Key {!needsKey && <span className='text-12px text-t-tertiary font-normal'>(optional for local)</span>}
            </div>
            <div className='relative'>
              <input type={showKey ? 'text' : 'password'} value={apiKey}
                onChange={e => { setApiKey(e.target.value); setTestStatus('idle'); }}
                placeholder={preset.keyPlaceholder} autoComplete='off' spellCheck={false} disabled={!needsKey}
                className='w-full h-40px rd-8px border border-border-2 bg-base px-12px pr-40px text-14px text-t-primary outline-none transition-colors focus:border-primary-6 font-mono disabled:bg-3 disabled:text-t-tertiary disabled:cursor-not-allowed' />
              {needsKey && (
                <button type='button' onClick={() => setShowKey(v => !v)}
                  className='absolute right-8px top-1/2 -translate-y-1/2 flex items-center justify-center w-28px h-28px rd-1/2 border-none bg-transparent cursor-pointer text-t-tertiary hover:text-t-primary'>
                  {showKey ? <PreviewCloseOne size={16} /> : <PreviewOpen size={16} />}
                </button>
              )}
            </div>
            {needsKey && preset.keyUrl && (
              <div className='flex items-center gap-8px rd-8px bg-3 px-12px py-8px text-12px text-t-secondary'>
                <span>{preset.keyHint}</span>
                <button type='button' onClick={() => handleOpenKeyUrl(preset.keyUrl)}
                  className='text-primary-6 hover:text-primary-7 font-medium whitespace-nowrap bg-transparent border-none cursor-pointer'>{t('common.setupInit.buyAction', { defaultValue: 'Get API Key' })} →</button>
              </div>
            )}
          </div>

          {/* Base URL + Test */}
          <div className='space-y-8px'>
            <div className='text-13px font-medium text-t-primary'>{t('common.setupInit.baseUrl', { defaultValue: 'Base URL' })}</div>
            <div className='flex gap-8px'>
              <input type='text' value={baseUrl}
                onChange={e => { setBaseUrl(e.target.value); setTestStatus('idle'); setDetectedProvider(null); }}
                placeholder='https://api.deepseek.com/v1'
                className='flex-1 h-40px rd-8px border border-border-2 bg-base px-12px text-14px text-t-primary outline-none transition-colors focus:border-primary-6' />
              <button type='button' disabled={!canTest || testing} onClick={handleTestConnection}
                className={`shrink-0 h-40px px-16px rd-8px border-none cursor-pointer text-13px font-medium transition-colors whitespace-nowrap
                  ${testStatus === 'e2e-ok' ? 'bg-success-1 text-success-6 border border-success-6' : ''}
                  ${testStatus === 'ok' ? 'bg-primary-1 text-primary-6 border border-primary-6' : ''}
                  ${testStatus === 'fail' ? 'bg-danger-1 text-danger-6 border border-danger-6' : ''}
                  ${testStatus === 'testing' ? 'bg-3 text-t-tertiary !cursor-wait' : ''}
                  ${testStatus === 'idle' || testStatus === 'testing' ? 'bg-primary-6 text-white hover:bg-primary-7' : ''}
                  ${!canTest && testStatus === 'idle' ? 'opacity-40 !cursor-not-allowed' : ''}`}>
                {testing
                  ? t('common.setupInit.testing', { defaultValue: 'Testing...' })
                  : testStatus === 'e2e-ok' || testStatus === 'ok'
                    ? t('common.setupInit.connected', { defaultValue: 'Connected' })
                    : testStatus === 'fail'
                      ? t('common.setupInit.failed', { defaultValue: 'Failed' })
                      : t('common.setupInit.test', { defaultValue: 'Test' })}
              </button>
            </div>
            {detectedProvider && (
              <div className='flex items-center gap-6px text-12px text-success-6 bg-success-1 rd-6px px-10px py-6px'>
                <span>✓</span><span>{t('common.setupInit.detectedProvider', { provider: detectedProvider, defaultValue: 'Detected: {{provider}}' })}</span>
                {detectedModels.length > 0 && <span className='text-t-tertiary'>· {t('common.setupInit.modelsCount', { count: detectedModels.length, defaultValue: '{{count}} models' })}</span>}
                {testStatus === 'e2e-ok' && <span className='text-success-6 font-medium'>· {t('common.setupInit.endToEndVerified', { defaultValue: 'End-to-end verified' })}</span>}
              </div>
            )}
          </div>

          {/* Theme */}
          <div className='space-y-8px'>
            <div className='text-13px font-medium text-t-primary'>{t('common.setupInit.theme', { defaultValue: 'Theme' })}</div>
            <div className='grid grid-cols-3 gap-8px'>
              {THEMES.map(({ value, icon: Icon }) => (
                <button key={value} type='button' onClick={() => applyThemeLive(value)}
                  className={`flex items-center justify-center gap-6px rd-8px py-8px border cursor-pointer text-13px transition-colors ${theme === value ? 'bg-primary-1 border-primary-6 text-primary-6 font-medium' : 'bg-transparent border-border-2 text-t-primary hover:bg-3'}`}>
                  <Icon size={16} /><span>{t(`common.setupInit.theme${value[0].toUpperCase()}${value.slice(1)}`, { defaultValue: value[0].toUpperCase() + value.slice(1) })}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Language */}
          <div className='space-y-8px'>
            <div className='text-13px font-medium text-t-primary'>{t('common.setupInit.language', { defaultValue: 'Language' })}</div>
            <div className='grid grid-cols-2 gap-6px min-[440px]:grid-cols-4'>
              {LANG_OPTIONS.map(l => (
                <button key={l.code} type='button' onClick={() => setLocale(l.code)}
                  className={`rd-6px px-8px py-6px text-12px border cursor-pointer transition-colors ${locale === l.code ? 'bg-primary-1 border-primary-6 text-primary-6 font-medium' : 'bg-transparent border-border-2 text-t-primary hover:bg-3'}`}>{l.label}</button>
              ))}
            </div>
          </div>

          {error && <div className='rd-8px border border-danger-2 bg-danger-1 px-12px py-8px text-13px text-danger-6'>{error}</div>}
        </div>

        {/* Footer */}
        <div className='shrink-0 border-t border-border-2 px-20px py-16px space-y-12px'>
          <div className='flex flex-col-reverse gap-8px sm:grid sm:grid-cols-[1fr_1.5fr]'>
            <Button type='secondary' className='!h-40px !rd-8px !text-14px' onClick={onClose}>
              {isPreview ? t('common.setupInit.close', { defaultValue: 'Close' }) : t('common.setupInit.skip', { defaultValue: 'Skip for now' })}
            </Button>
            <Button type='primary' className='!h-40px !rd-8px !text-14px !font-medium' loading={saving} disabled={!canProceed} onClick={handleSave}>
              {saving ? t('common.setupInit.saving', { defaultValue: 'Saving...' }) : t('common.setupInit.save', { defaultValue: 'Save & Start' })}
            </Button>
          </div>
          <p className='text-center text-12px text-t-tertiary m-0'>
            {isPreview
              ? t('common.setupInit.previewHint', { defaultValue: 'This is a preview.' })
              : t('common.setupInit.changeLater', { defaultValue: 'You can change settings later in Settings → System.' })}
          </p>
        </div>
      </div>
    </div>
  );
};
