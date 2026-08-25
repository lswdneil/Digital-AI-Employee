/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import {
  canUseFeature,
  featureLimit,
  resolveEntitlements,
} from '@/common/specai/gates';
import type { Entitlements } from '@/common/specai/gates';

const FREE_FEATURES = {
  maxParallelTasks: 1,
  maxDevices: 1,
  hardwareAccess: false,
  prioritySupport: false,
  storageGb: 2,
  email: false,
};

const PRO_FEATURES = {
  maxParallelTasks: 5,
  maxDevices: 3,
  hardwareAccess: true,
  prioritySupport: true,
  storageGb: 100,
  email: true,
};

describe('resolveEntitlements', () => {
  it('gives local developers full power regardless of plan/features', () => {
    const e = resolveEntitlements({ plan: 'free', features: FREE_FEATURES, isDeveloper: true });
    expect(e.hardwareAccess).toBe(true);
    expect(e.handsFree).toBe(true);
    expect(e.teamChannels).toBe(true);
    expect(e.maxParallelTasks).toBe(10);
    expect(e.storageGb).toBe(500);
  });

  it('uses cloud features for a free online account', () => {
    const e = resolveEntitlements({ plan: 'free', features: FREE_FEATURES, isDeveloper: false });
    expect(e.maxParallelTasks).toBe(1);
    expect(e.storageGb).toBe(2);
    expect(e.hardwareAccess).toBe(false);
    // handsFree/teamChannels/email are paid-only until the cloud ships fields
    expect(e.handsFree).toBe(false);
    expect(e.teamChannels).toBe(false);
    expect(e.email).toBe(false);
  });

  it('uses cloud features for a paid online account', () => {
    const e = resolveEntitlements({ plan: 'pro', features: PRO_FEATURES, isDeveloper: false });
    expect(e.maxParallelTasks).toBe(5);
    expect(e.storageGb).toBe(100);
    expect(e.hardwareAccess).toBe(true);
    expect(e.handsFree).toBe(true);
    expect(e.teamChannels).toBe(true);
    expect(e.email).toBe(true);
  });

  it('falls back to the free baseline when cloud features are missing', () => {
    const e = resolveEntitlements({ plan: 'free', features: null, isDeveloper: false });
    expect(e).toEqual({
      maxParallelTasks: 1,
      maxDevices: 1,
      hardwareAccess: false,
      prioritySupport: false,
      storageGb: 2,
      handsFree: false,
      teamChannels: false,
      email: false,
    });
  });

  it('falls back to the paid baseline when cloud features are missing but plan is paid', () => {
    const e = resolveEntitlements({ plan: 'pro', features: undefined, isDeveloper: false });
    expect(e.maxParallelTasks).toBe(5);
    expect(e.hardwareAccess).toBe(true);
    expect(e.handsFree).toBe(true);
    expect(e.teamChannels).toBe(true);
  });

  it('treats any non-free plan as paid (future Lite/Max tiers included)', () => {
    const lite = resolveEntitlements({ plan: 'Lite', features: null, isDeveloper: false });
    expect(lite.handsFree).toBe(true);
    const max = resolveEntitlements({ plan: 'Max', features: null, isDeveloper: false });
    expect(max.teamChannels).toBe(true);
  });

  it('treats a capitalized "Free" plan as free (cloud license/check returns "Free")', () => {
    const e = resolveEntitlements({ plan: 'Free', features: FREE_FEATURES, isDeveloper: false });
    expect(e.handsFree).toBe(false);
    expect(e.teamChannels).toBe(false);
    expect(e.hardwareAccess).toBe(false);
    const fb = resolveEntitlements({ plan: 'Free', features: null, isDeveloper: false });
    expect(fb.maxParallelTasks).toBe(1);
    expect(fb.handsFree).toBe(false);
  });
});

describe('canUseFeature', () => {
  it('checks boolean features', () => {
    const free: Entitlements = { ...FREE_FEATURES, handsFree: false, teamChannels: false };
    expect(canUseFeature(free, 'hardware')).toBe(false);
    expect(canUseFeature(free, 'handsFree')).toBe(false);
    expect(canUseFeature(free, 'teamChannels')).toBe(false);
    expect(canUseFeature(free, 'email')).toBe(false);
    expect(canUseFeature(free, 'prioritySupport')).toBe(false);

    const pro: Entitlements = { ...PRO_FEATURES, handsFree: true, teamChannels: true };
    expect(canUseFeature(pro, 'hardware')).toBe(true);
    expect(canUseFeature(pro, 'handsFree')).toBe(true);
    expect(canUseFeature(pro, 'teamChannels')).toBe(true);
    expect(canUseFeature(pro, 'email')).toBe(true);
  });

  it('treats parallelTasks as usable when limit >= 1', () => {
    const e: Entitlements = { ...FREE_FEATURES, handsFree: false, teamChannels: false };
    expect(canUseFeature(e, 'parallelTasks')).toBe(true);
    const zero: Entitlements = { ...e, maxParallelTasks: 0 };
    expect(canUseFeature(zero, 'parallelTasks')).toBe(false);
  });
});

describe('featureLimit', () => {
  it('returns numeric limits for parallelTasks/devices/storage', () => {
    const e: Entitlements = { ...PRO_FEATURES, handsFree: true, teamChannels: true };
    expect(featureLimit(e, 'parallelTasks')).toBe(5);
    expect(featureLimit(e, 'devices')).toBe(3);
    expect(featureLimit(e, 'storage')).toBe(100);
  });
});
