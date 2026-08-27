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

/** 管理员首次登录时间戳的存储 key（与主进程 admin-first-login.json 对应）。 */
const ADMIN_FIRST_LOGIN_KEY = 'specai_admin_first_login_at';

/** 管理员会话有效期（天）。 */
const ADMIN_SESSION_DAYS = 30;

/** 读取本地记录的管理员首次登录时间（ms epoch），无记录返回 null。 */
function getAdminFirstLoginAt(): number | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(ADMIN_FIRST_LOGIN_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** 管理员会话是否已过期（首次登录 + 30 天）。 */
function isAdminSessionExpired(): boolean {
  const first = getAdminFirstLoginAt();
  if (first === null) return false; // 无记录（旧版/异常）——不主动锁死，服务端登录时兜底
  return Date.now() - first > ADMIN_SESSION_DAYS * 24 * 60 * 60 * 1000;
}

export interface FeatureGate {
  /** True when the current session is an embedded admin credential (full power). */
  isDeveloper: boolean;
  /** True when an admin credential session has expired (30 days since first login). */
  adminExpired: boolean;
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

  // Admin credential sessions (isAdmin, local) are full-power but expire 30
  // days after first login; computed outside the memo so it can feed both the
  // entitlements resolution and the returned flag.
  const isAdminSession = Boolean(localUser && localUser.isAdmin === true);
  const adminExpired = isAdminSession && isAdminSessionExpired();

  return useMemo<FeatureGate>(() => {
    // Full power is EXCLUSIVE to embedded admin credential sessions
    // (isAdmin, local, isOnline=false). Local developer accounts created via
    // the removed setup flow no longer bypass gating — they resolve to Free.
    // Admin sessions expire 30 days after first login: once expired, drop to
    // Free entitlements (server rejects admin login too).
    const isDeveloper = Boolean(localUser && localUser.isAdmin === true) && !adminExpired;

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
      adminExpired,
      entitlements,
      plan,
      subscriptionExpired,
      canUse: (feature) => canUseFeature(entitlements, feature),
      limit: (feature) => featureLimit(entitlements, feature),
    };
  }, [adminExpired, license?.features, license?.status, localUser, onlineUser?.plan]);
}

export default useFeatureGate;
