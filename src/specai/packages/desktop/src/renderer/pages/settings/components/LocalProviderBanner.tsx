/**
 * @license
 * Copyright 2026 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * LocalProviderBanner — auto-detect Ollama/LM Studio and one-click add.
 */

import { ipcBridge } from '@/common';
import { uuid } from '@/common/utils';
import type { IProvider } from '@/common/config/storage';
import { Button, Message, Spin } from '@arco-design/web-react';
import { Loading } from '@icon-park/react';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

type DetectedLocal = {
  id: string;
  name: string;
  baseUrl: string;
  models: Array<{ model: string; name: string }>;
  needsKey: boolean;
};

const LOCAL_PROVIDER_LOGOS: Record<string, string> = {
  ollama: '🦙',
  lmstudio: '🎯',
};

const LocalProviderBanner: React.FC<{ onProviderAdded: () => void }> = ({ onProviderAdded }) => {
  const { t } = useTranslation();
  const [detected, setDetected] = useState<DetectedLocal[]>([]);
  const [scanning, setScanning] = useState(true);
  const [addingId, setAddingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setScanning(true);
    ipcBridge.mode.detectLocal.invoke().then((result) => {
      if (!cancelled) {
        setDetected(Array.isArray(result) ? result : []);
        setScanning(false);
      }
    }).catch(() => {
      if (!cancelled) setScanning(false);
    });
    return () => { cancelled = true; };
  }, []);

  if (scanning) return null;
  if (detected.length === 0) return null;

  const handleAdd = async (provider: DetectedLocal) => {
    setAddingId(provider.id);
    try {
      const newProvider: IProvider = {
        id: uuid(),
        name: provider.name,
        platform: provider.id,
        base_url: provider.baseUrl,
        api_key: '',
        models: provider.models.map((m) => m.model),
      };
      await ipcBridge.mode.createProvider.invoke(newProvider);
      Message.success(t('settings.localProviderAdded', `${provider.name} added successfully`));
      onProviderAdded();
    } catch {
      Message.error(t('settings.localProviderAddFailed', `Failed to add ${provider.name}`));
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className='px-16px mb-12px'>
      {detected.map((provider) => (
        <div
          key={provider.id}
          className='flex items-center justify-between px-16px py-12px rd-12px border border-solid border-[rgba(var(--primary-6),0.18)] bg-[rgba(var(--primary-6),0.06)] gap-12px'
        >
          <div className='flex items-center gap-10px min-w-0'>
            <span className='text-24px leading-none shrink-0'>
              {LOCAL_PROVIDER_LOGOS[provider.id] || '🤖'}
            </span>
            <div className='min-w-0'>
              <div className='text-14px font-medium text-t-primary'>
                {provider.name} {t('settings.localProviderDetected', 'detected')}
              </div>
              <div className='text-12px text-t-tertiary mt-2px truncate'>
                {provider.baseUrl} · {provider.models.length} {t('settings.modelsAvailable', 'models available')}
              </div>
            </div>
          </div>
          <Button
            type='primary'
            size='small'
            className='!rounded-10px shrink-0'
            loading={addingId === provider.id}
            onClick={() => void handleAdd(provider)}
          >
            {t('settings.addProvider', 'Add')}
          </Button>
        </div>
      ))}
    </div>
  );
};

export default LocalProviderBanner;
