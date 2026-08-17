/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * changeLanguage() contract after the persistence-failure fix:
 * - The language switch must complete even when the backend PUT fails (401
 *   while signed out), the choice must still be written to localStorage (fast
 *   hint for next boot) and broadcast to the main process.
 * - On success the backend is persisted as the single source of truth.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/common/config/configService', () => ({
  configService: {
    whenReady: vi.fn().mockResolvedValue(undefined),
    get: vi.fn().mockReturnValue(undefined),
    set: vi.fn().mockRejectedValue(new Error('ConfigService PUT /api/settings/client failed (401): Unauthorized')),
    setLocal: vi.fn(),
    subscribe: vi.fn(),
    remove: vi.fn(),
    setBatch: vi.fn(),
  },
}));

vi.mock('@/common', () => ({
  ipcBridge: {
    systemSettings: {
      languageChanged: { on: vi.fn() },
      changeLanguage: { invoke: vi.fn().mockResolvedValue(undefined) },
    },
  },
}));

import { ipcBridge } from '@/common';
import { configService } from '@/common/config/configService';
import { changeLanguage } from '@/renderer/services/i18n';

const mockedConfigService = vi.mocked(configService, true);
const mockedIpc = vi.mocked(ipcBridge, true);

describe('changeLanguage', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    // Reset default mock behavior for each test
    mockedConfigService.set.mockRejectedValue(
      new Error('ConfigService PUT /api/settings/client failed (401): Unauthorized')
    );
    mockedIpc.systemSettings.changeLanguage.invoke.mockResolvedValue(undefined);
  });

  it('switches and writes localStorage + broadcasts even when backend persistence fails (401)', async () => {
    await expect(changeLanguage('ja-JP')).resolves.toBeUndefined();
    // The choice must survive a reload even though the backend rejected it
    expect(localStorage.getItem('i18nextLng')).toBe('ja-JP');
    expect(mockedIpc.systemSettings.changeLanguage.invoke).toHaveBeenCalledWith({ language: 'ja-JP' });
  });

  it('persists to backend when it accepts the write', async () => {
    mockedConfigService.set.mockResolvedValue(undefined);
    await expect(changeLanguage('ko-KR')).resolves.toBeUndefined();
    expect(mockedConfigService.set).toHaveBeenCalledWith('language', 'ko-KR');
    expect(localStorage.getItem('i18nextLng')).toBe('ko-KR');
    expect(mockedIpc.systemSettings.changeLanguage.invoke).toHaveBeenCalledWith({ language: 'ko-KR' });
  });

  it('does not swallow an actual switch failure (invalid locale falls back)', async () => {
    await expect(changeLanguage('xx-XX')).resolves.toBeUndefined();
    // normalizeLanguageCode falls back to DEFAULT_LANGUAGE (en-US)
    expect(localStorage.getItem('i18nextLng')).toBe('en-US');
  });
});
