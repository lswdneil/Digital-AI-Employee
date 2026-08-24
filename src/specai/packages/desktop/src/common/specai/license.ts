/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * spec-ai.cn license & device API (APP-API.md §5).
 * This is the app-startup authorization core.
 */

import { SPEC_AI_LICENSE_CHECK, SPEC_AI_LICENSE_REGISTER_DEVICE, SPEC_AI_LICENSE_REMOVE_DEVICE } from './constants';
import { specAiFetch } from './client';
import type { SpecAiLicenseCheckResult, SpecAiRegisterDeviceResult } from './types';

/** Check license + list registered devices; 401 means the token expired. */
export async function checkLicense(token: string, signal?: AbortSignal): Promise<SpecAiLicenseCheckResult> {
  const body = await specAiFetch<SpecAiLicenseCheckResult>(
    SPEC_AI_LICENSE_CHECK,
    { method: 'POST', body: JSON.stringify({}) },
    { token, signal },
  );
  return body;
}

/**
 * Register (or update last-seen for) the current machine.
 * Idempotent per deviceId. Exceeding the plan's device limit returns
 * `device_limit` (403) with `detail.max` — surface a device list so the
 * user can remove an old device.
 */
export async function registerDevice(
  deviceId: string,
  name: string,
  token: string,
  signal?: AbortSignal,
): Promise<SpecAiRegisterDeviceResult> {
  return specAiFetch<SpecAiRegisterDeviceResult>(
    SPEC_AI_LICENSE_REGISTER_DEVICE,
    { method: 'POST', body: JSON.stringify({ deviceId, name }) },
    { token, signal },
  );
}

/** Remove a device from the account (frees a device slot). */
export async function removeDevice(deviceId: string, token: string, signal?: AbortSignal): Promise<void> {
  await specAiFetch<void>(
    SPEC_AI_LICENSE_REMOVE_DEVICE,
    { method: 'POST', body: JSON.stringify({ deviceId }) },
    { token, signal },
  );
}
