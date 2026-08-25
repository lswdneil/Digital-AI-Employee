/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Feature gating for the desktop app driven by the spec-ai.cn account tier.
 *
 * Model (product decision):
 *   - Unregistered            → login page only (no app access).
 *   - Free (online registered) → basic features usable but restricted:
 *                                parallel 1, storage 2GB, no hardware,
 *                                no Hands-Free, no team/channels.
 *   - Paid tiers (Lite/Pro/Max when shipped; Pro today) → per cloud
 *     `features` from /api/license/check (dynamic — never hardcoded here).
 *   - Local developer/admin    → full power (skips gating, ignores plan).
 *
 * The cloud returns the authoritative `features` (maxParallelTasks,
 * maxDevices, hardwareAccess, prioritySupport, storageGb). When they are
 * absent (offline / before first check) we fall back to the REQ-001
 * baseline matrix. `handsFree` / `teamChannels` have no cloud field yet —
 * they are derived from "paid" (plan !== free) until REQ-001 ships fields
 * for them; the types below are shaped so extending is additive.
 */

export type SpecAiGateFeature =
  | 'parallelTasks'
  | 'devices'
  | 'hardware'
  | 'handsFree'
  | 'teamChannels'
  | 'email'
  | 'storage'
  | 'prioritySupport';

/** Resolved entitlements for the current session. */
export interface Entitlements {
  maxParallelTasks: number;
  maxDevices: number;
  hardwareAccess: boolean;
  prioritySupport: boolean;
  storageGb: number;
  handsFree: boolean;
  teamChannels: boolean;
  /** Email assistant (MCP-based mail automation). Pro-only for now. */
  email: boolean;
}

export interface ResolveEntitlementsInput {
  /** spec-ai.cn plan id ('free' | 'pro' | future 'lite'/'max'). */
  plan: string | null | undefined;
  /** Cloud license features (authoritative when present). */
  features: SpecAiLicenseFeaturesLike | null | undefined;
  /** True for local developer/admin sessions (skips gating). */
  isDeveloper: boolean;
}

/** Structural subset of SpecAiLicenseFeatures (avoid circular import). */
export interface SpecAiLicenseFeaturesLike {
  maxParallelTasks: number;
  maxDevices: number;
  hardwareAccess: boolean;
  prioritySupport: boolean;
  storageGb: number;
}

// ── Fallback baselines (REQ-001 matrix; used only when cloud features
//    are missing, e.g. offline or before the first license/check) ──────

const FREE_FALLBACK: Entitlements = {
  maxParallelTasks: 1,
  maxDevices: 1,
  hardwareAccess: false,
  prioritySupport: false,
  storageGb: 2,
  handsFree: false,
  teamChannels: false,
  email: false,
};

const PAID_FALLBACK: Entitlements = {
  maxParallelTasks: 5,
  maxDevices: 3,
  hardwareAccess: true,
  prioritySupport: true,
  storageGb: 100,
  handsFree: true,
  teamChannels: true,
  email: true,
};

const DEVELOPER_ENTITLEMENTS: Entitlements = {
  maxParallelTasks: 10,
  maxDevices: 5,
  hardwareAccess: true,
  prioritySupport: true,
  storageGb: 500,
  handsFree: true,
  teamChannels: true,
  email: true,
};

/** A plan id that grants paid-tier access (any non-free tier). */
function isPaidPlan(plan: string | null | undefined): boolean {
  // The cloud may return 'free' or 'Free' (license/check is capitalized) —
  // compare case-insensitively so a free account is never treated as paid.
  return typeof plan === 'string' && plan.trim() !== '' && plan.toLowerCase() !== 'free';
}

/**
 * Resolve entitlements for the current session.
 *
 * Priority:
 *   1. Local developer/admin → full power (plan and cloud ignored).
 *   2. Cloud features (from license/check) → authoritative for the five
 *      cloud fields; handsFree/teamChannels derived from paid plan.
 *   3. Fallback baseline per plan when cloud features are unavailable.
 */
export function resolveEntitlements(input: ResolveEntitlementsInput): Entitlements {
  if (input.isDeveloper) return { ...DEVELOPER_ENTITLEMENTS };

  const features = input.features;
  if (features) {
    const paid = isPaidPlan(input.plan);
    return {
      maxParallelTasks: features.maxParallelTasks,
      maxDevices: features.maxDevices,
      hardwareAccess: features.hardwareAccess,
      prioritySupport: features.prioritySupport,
      storageGb: features.storageGb,
      handsFree: paid,
      teamChannels: paid,
      // Email assistant has no cloud field yet (like handsFree/teamChannels) —
      // derived from the paid plan until REQ-001 ships a field for it.
      email: paid,
    };
  }

  return { ...(isPaidPlan(input.plan) ? PAID_FALLBACK : FREE_FALLBACK) };
}

/** Feature → boolean access check. */
export function canUseFeature(entitlements: Entitlements, feature: SpecAiGateFeature): boolean {
  switch (feature) {
    case 'parallelTasks':
      return entitlements.maxParallelTasks >= 1;
    case 'devices':
      return entitlements.maxDevices >= 1;
    case 'hardware':
      return entitlements.hardwareAccess;
    case 'handsFree':
      return entitlements.handsFree;
    case 'teamChannels':
      return entitlements.teamChannels;
    case 'email':
      return entitlements.email;
    case 'storage':
      return entitlements.storageGb >= 1;
    case 'prioritySupport':
      return entitlements.prioritySupport;
    default:
      return false;
  }
}

/** Numeric limit for a feature (parallelTasks / devices / storage in GB). */
export function featureLimit(entitlements: Entitlements, feature: SpecAiGateFeature): number {
  switch (feature) {
    case 'parallelTasks':
      return entitlements.maxParallelTasks;
    case 'devices':
      return entitlements.maxDevices;
    case 'storage':
      return entitlements.storageGb;
    default:
      return 0;
  }
}
