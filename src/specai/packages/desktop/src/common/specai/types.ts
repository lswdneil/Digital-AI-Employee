/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * spec-ai.cn online API domain types.
 * Mirrors APP-API.md (API v0.5.0) wire shapes.
 */

// ── Account ───────────────────────────────────────────────────────────

export type SpecAiAuthMethod = 'email' | 'phone';

export type SpecAiSendCodePurpose = 'register' | 'login' | 'reset' | 'bind';

export interface SpecAiUser {
  id: number;
  email: string | null;
  phone: string | null;
  /** Plan id — dynamic ('free' | 'pro' today; Lite/Pro/Max after REQ-001). */
  plan: string;
  planExpiresAt: number | null;
  hasPassword: boolean;
  createdAt: number;
}

export interface SpecAiLoginResult {
  token: string;
  user: SpecAiUser;
}

// ── Stats ─────────────────────────────────────────────────────────────

export interface SpecAiLoginMethodStat {
  method: SpecAiAuthMethod;
  count: number;
}

export interface SpecAiRecentLogin {
  method: SpecAiAuthMethod;
  ip: string;
  ua: string;
  at: number;
}

export interface SpecAiStats {
  totalLogins: number;
  lastLoginAt: number | null;
  uniqueDevices: number;
  methods: SpecAiLoginMethodStat[];
  recentLogins: SpecAiRecentLogin[];
}

// ── Plans & subscription ──────────────────────────────────────────────

export interface SpecAiPlan {
  /** Plan id — dynamic ('free' | 'pro' today; Lite/Pro/Max after REQ-001). */
  id: string;
  monthlyCents: number;
  yearlyCents: number;
}

export interface SpecAiPlansResponse {
  plans: SpecAiPlan[];
  days: { monthly: number; yearly: number };
}

export type SpecAiSubscriptionStatus = 'active' | 'expired' | 'none';

export interface SpecAiSubscription {
  plan: string;
  expiresAt: number | null;
  status: SpecAiSubscriptionStatus;
}

export type SpecAiOrderPeriod = 'monthly' | 'yearly';
export type SpecAiOrderStatus = 'pending' | 'paid' | 'cancelled';

export interface SpecAiOrder {
  orderNo: string;
  plan: string;
  period: SpecAiOrderPeriod;
  amountCents: number;
  currency: string;
  status: SpecAiOrderStatus;
  provider: string | null;
  createdAt: number;
  paidAt: number | null;
}

export interface SpecAiCreateOrderResult {
  order: SpecAiOrder;
  payment: { provider: string | null; status: string; message: string };
  devMode: boolean;
}

// ── License & devices ────────────────────────────────────────────────

export interface SpecAiLicenseFeatures {
  maxParallelTasks: number;
  maxDevices: number;
  hardwareAccess: boolean;
  prioritySupport: boolean;
  storageGb: number;
}

export type SpecAiLicenseStatus = 'active' | 'expired' | 'none';

export interface SpecAiDevice {
  deviceId: string;
  name: string;
  lastSeenAt: number;
  createdAt: number;
}

export interface SpecAiLicenseCheckResult {
  license: {
    plan: string;
    status: SpecAiLicenseStatus;
    expiresAt: number | null;
    features: SpecAiLicenseFeatures;
  };
  devices: SpecAiDevice[];
}

export interface SpecAiRegisterDeviceResult {
  ok: true;
  allowed: boolean;
  max: number;
  devices: SpecAiDevice[];
}

// ── Error codes (APP-API.md §1) ───────────────────────────────────────

export type SpecAiErrorCode =
  | 'invalid_email'
  | 'invalid_phone'
  | 'invalid_password'
  | 'code_required'
  | 'code_invalid'
  | 'code_used'
  | 'code_expired'
  | 'invalid_target'
  | 'already_registered'
  | 'bad_credentials'
  | 'account_not_registered'
  | 'account_not_found'
  | 'invalid_method'
  | 'unauthorized'
  | 'too_many_attempts'
  | 'too_many_requests'
  | 'account_disabled'
  | 'invalid_plan'
  | 'plan_free'
  | 'order_not_found'
  | 'order_already_paid'
  | 'device_limit'
  | 'invalid_device'
  | 'forbidden'
  | 'payment_not_configured'
  | 'db_unavailable'
  | 'internal'
  | 'not_found'
  | 'unknown';
