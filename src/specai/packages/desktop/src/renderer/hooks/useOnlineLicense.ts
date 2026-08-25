/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Online (spec-ai.cn) license sync for the desktop app.
 *
 * On startup (when the online account token is present) it registers the
 * current machine device and checks the license, caching the result locally
 * so the app can start offline with the last known entitlements.
 *
 * Features gating (maxParallelTasks/hardwareAccess/storageGb …) is deferred
 * to a later phase; this phase only wires register-device + license/check
 * and surfaces device-limit overflows.
 */

import { configService } from '@/common/config/configService';
import { SpecAiError, checkLicense, registerDevice, removeDevice } from '@/common/specai';
import type { SpecAiDevice, SpecAiLicenseCheckResult } from '@/common/specai';
import { Message } from '@arco-design/web-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDeviceId } from '@/renderer/hooks/system/useDeviceId';
import { useTranslation } from 'react-i18next';

const LICENSE_CACHE_KEY = 'online.licenseCache';
const DEVICE_NAME = 'PC';

type LicenseStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface OnlineLicenseState {
  license: SpecAiLicenseCheckResult['license'] | null;
  devices: SpecAiDevice[];
  status: LicenseStatus;
  deviceLimitReached: boolean;
  maxDevices: number;
  refresh: () => Promise<void>;
  /** Remove a registered device, freeing a slot (e.g. after device_limit). */
  removeDevice: (deviceId: string) => Promise<{ success: boolean; error?: string }>;
}

export function useOnlineLicense(token: string | null): OnlineLicenseState {
  const { t } = useTranslation();
  const { deviceId, loading: deviceIdLoading } = useDeviceId();
  const [license, setLicense] = useState<SpecAiLicenseCheckResult['license'] | null>(null);
  const [devices, setDevices] = useState<SpecAiDevice[]>([]);
  const [status, setStatus] = useState<LicenseStatus>('idle');
  const [deviceLimitReached, setDeviceLimitReached] = useState(false);
  const [maxDevices, setMaxDevices] = useState(1);
  const warnedRef = useRef(false);

  const refresh = useCallback(async () => {
    if (!token || !deviceId) return;
    setStatus('loading');
    try {
      await registerDevice(deviceId, DEVICE_NAME, token);
      const check = await checkLicense(token);
      setLicense(check.license);
      setDevices(check.devices);
      setMaxDevices(check.license.features.maxDevices);
      setDeviceLimitReached(false);
      setStatus('ready');
      // Cache for offline startup.
      try {
        configService.set(LICENSE_CACHE_KEY, JSON.stringify({ license: check.license, devices: check.devices, checkedAt: Date.now() }));
      } catch {
        // caching is best-effort
      }
    } catch (error) {
      if (error instanceof SpecAiError && error.code === 'device_limit') {
        const detail = error.detail as { max?: number } | undefined;
        setDeviceLimitReached(true);
        setMaxDevices(detail?.max ?? 1);
        setStatus('error');
        if (!warnedRef.current) {
          warnedRef.current = true;
          Message.error(t('login.online.deviceLimitReached', { max: detail?.max ?? 1 }));
        }
      } else {
        // Network/unauthorized — keep the cached license if any; surface
        // nothing loud (startup should not block on the online API).
        setStatus('error');
      }
    }
  }, [deviceId, t, token]);

  const removeRegisteredDevice = useCallback(
    async (deviceIdToRemove: string): Promise<{ success: boolean; error?: string }> => {
      if (!token) return { success: false, error: 'no-token' };
      try {
        await removeDevice(deviceIdToRemove, token);
        // Refresh the device list + license after removal.
        const check = await checkLicense(token);
        setDevices(check.devices);
        setLicense(check.license);
        setMaxDevices(check.license.features.maxDevices);
        setDeviceLimitReached(false);
        setStatus('ready');
        try {
          configService.set(LICENSE_CACHE_KEY, JSON.stringify({ license: check.license, devices: check.devices, checkedAt: Date.now() }));
        } catch {
          // caching is best-effort
        }
        return { success: true };
      } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : String(error) };
      }
    },
    [token]
  );

  // Restore cached license first (offline-friendly), then refresh online.
  useEffect(() => {
    if (!token) {
      setLicense(null);
      setDevices([]);
      setStatus('idle');
      return;
    }
    try {
      const cached = configService.get(LICENSE_CACHE_KEY);
      if (typeof cached === 'string') {
        const parsed = JSON.parse(cached) as { license: SpecAiLicenseCheckResult['license']; devices: SpecAiDevice[] };
        if (parsed?.license) {
          setLicense(parsed.license);
          setDevices(parsed.devices ?? []);
          setStatus('ready');
        }
      }
    } catch {
      // corrupt cache — ignore
    }
    if (!deviceIdLoading) {
      void refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh identity depends on deviceId; only re-run on token/device readiness
  }, [deviceIdLoading, token]);

  return { license, devices, status, deviceLimitReached, maxDevices, refresh, removeDevice: removeRegisteredDevice };
}
