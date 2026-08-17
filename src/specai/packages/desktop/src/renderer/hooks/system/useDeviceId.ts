/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * useDeviceId — device identity tied to the online physical NIC's MAC.
 *
 * The device ID is a one-way SHA-256 of (normalized MAC + app salt), truncated
 * to 16 hex chars formatted XXXX-XXXX-XXXX-XXXX. The raw MAC is never shown or
 * uploaded. Per product decision the ID is generated once and then kept stable
 * (persisted via configService → backend settings), so swapping NICs does not
 * churn the count on the future cloud dashboard.
 */

import { useCallback, useEffect, useState } from 'react';
import { ipcBridge } from '@/common';
import { configService } from '@/common/config/configService';

const DEVICE_ID_KEY = 'deviceId';
const DEVICE_ID_SALT = 'specai-employee-1-device-v1';

/** Format 16 lowercase hex chars as XXXX-XXXX-XXXX-XXXX (uppercase). */
function formatDeviceId(hex16: string): string {
  const upper = hex16.toUpperCase();
  return `${upper.slice(0, 4)}-${upper.slice(4, 8)}-${upper.slice(8, 12)}-${upper.slice(12, 16)}`;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function computeAndPersistDeviceId(): Promise<string | null> {
  try {
    await configService.whenReady();
    const existing = configService.get(DEVICE_ID_KEY);
    if (typeof existing === 'string' && existing.length > 0) return existing;

    const mac = await ipcBridge.device.getOnlineMac.invoke();
    if (!mac) return null;
    const hash = await sha256Hex(`${mac}:${DEVICE_ID_SALT}`);
    const deviceId = formatDeviceId(hash.slice(0, 16));
    await configService.set(DEVICE_ID_KEY, deviceId);
    return deviceId;
  } catch (error) {
    console.error('[useDeviceId] Failed to resolve device id:', error);
    return null;
  }
}

export function useDeviceId(): { deviceId: string | null; loading: boolean } {
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    computeAndPersistDeviceId()
      .then((id) => {
        if (!cancelled) setDeviceId(id);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => refresh(), [refresh]);

  return { deviceId, loading };
}

export default useDeviceId;
