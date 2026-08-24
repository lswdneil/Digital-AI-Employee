/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Regression tests for channel connection-state helpers.
 *
 * Guards the fake-connection bug: a channel plugin that is `enabled` but not
 * RUNNING (start() bailed early, e.g. missing credentials) must NOT be shown
 * as connected — same class as the WeChat accountExists-only misjudgment.
 */

import { describe, expect, it } from 'vitest';
import { isPluginChannelConnected, isWeixinConnected } from '@/renderer/pages/channels/channelConnection';
import type { IChannelPluginStatus } from '@/common/types/channel/channel';

function plugin(overrides: Partial<IChannelPluginStatus>): IChannelPluginStatus {
  return {
    id: 'lark',
    type: 'lark',
    name: 'Lark',
    enabled: false,
    connected: false,
    status: 'disconnected',
    activeUsers: 0,
    hasToken: false,
    isExtension: true,
    ...overrides,
  };
}

describe('isPluginChannelConnected', () => {
  it('is connected only when the plugin is actually running', () => {
    expect(isPluginChannelConnected(plugin({ connected: true, enabled: true }))).toBe(true);
  });

  it('is NOT connected when enabled but not running (fake-connect regression)', () => {
    // start() bailed early (missing creds) -> enabled persisted, running false
    expect(isPluginChannelConnected(plugin({ enabled: true, connected: false }))).toBe(false);
  });

  it('is NOT connected when both are false', () => {
    expect(isPluginChannelConnected(plugin({ enabled: false, connected: false }))).toBe(false);
  });

  it('is NOT connected when the plugin record is missing', () => {
    expect(isPluginChannelConnected(undefined)).toBe(false);
  });
});

describe('isWeixinConnected', () => {
  it('is connected only when the local monitor state says running', () => {
    expect(isWeixinConnected(true)).toBe(true);
    expect(isWeixinConnected(false)).toBe(false);
  });
});
