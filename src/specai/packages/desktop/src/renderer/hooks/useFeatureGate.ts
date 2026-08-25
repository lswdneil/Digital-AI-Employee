/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * useFeatureGate — React hook exposing the resolved feature gate for the
 * current session.
 *
 * Combines:
 *   - local AuthContext (developer/admin sessions bypass gating)
 *   - online spec-ai.cn account (plan + cloud license features)
 *
 * Returns `canUse(feature)` / `limit(feature)` plus the raw entitlements
 * for richer UI (plan badge, subscription modal, etc.).
 */

import { useMemo } from 'react';
import {
  canUseFeature,
  featureLimit,
  resolveEntitlements,
} from '@/common/specai';
import type { Entitlements, SpecAiGateFeature } from '@/common/specai';
import { useAuth } from './context/AuthContext';
import { useOnlineAuth } from './context/OnlineAuthContext';
import { useOnlineLicenseContext } from './context/OnlineLicenseContext';

export interface FeatureGate {
  /** True when the current session is a local developer/admin (full power). */
  isDeveloper: boolean;
  /** Resolved entitlements for the session. */
  entitlements: Entitlements;
  /** spec-ai.cn plan id of the online account ('free' | 'pro' | …). */
  plan: string | null;
  /** True when a paid subscription has expired — gating falls back to free. */
  subscriptionExpired: boolean;
  /** Access check for a feature. */
  canUse: (feature: SpecAiGateFeature) => boolean;
  /** Numeric limit for parallelTasks / devices / storage (GB). */
  limit: (feature: SpecAiGateFeature) => number;
}

export function useFeatureGate(): FeatureGate {
  const { user: localUser } = useAuth();
  const { user: onlineUser } = useOnlineAuth();
  const { license } = useOnlineLicenseContext();

  return useMemo<FeatureGate>(() => {
    // Local developer/admin session (not an online-bridged one) — full power.
    const isDeveloper = Boolean(localUser && !localUser.isOnline);

    // Subscription expired → the cloud has downgraded the license to Free
    // (APP-API.md §5.1). Force free entitlements and surface the flag so the
    // UI can prompt renewal. Online profile plan may still show the stale
    // paid tier until /api/me refreshes.
    const subscriptionExpired = license?.status === 'expired';

    // Online account plan: prefer the live online user profile, fall back to
    // the plan carried by a bridged local session. When expired, Free.
    const plan = subscriptionExpired
      ? 'Free'
      : (onlineUser?.plan ?? (localUser?.isOnline ? localUser.plan ?? null : null) ?? null);

    const entitlements = resolveEntitlements({
      plan,
      features: license?.features,
      isDeveloper,
    });

    return {
      isDeveloper,
      entitlements,
      plan,
      subscriptionExpired,
      canUse: (feature) => canUseFeature(entitlements, feature),
      limit: (feature) => featureLimit(entitlements, feature),
    };
  }, [license?.features, license?.status, localUser, onlineUser?.plan]);
}

export default useFeatureGate;
