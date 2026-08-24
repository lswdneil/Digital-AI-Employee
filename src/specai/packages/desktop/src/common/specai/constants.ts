/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * spec-ai.cn online API constants: base URL and endpoint paths.
 * Mirrors APP-API.md (API v0.5.0).
 */

// ── Base URL ───────────────────────────────────────────────────────────

export const SPEC_AI_BASE_URL = 'https://spec-ai.cn';

/** Local storage key for the online account JWT (WebUI fallback). */
export const SPEC_AI_TOKEN_KEY = 'specai_online_token';
/** Stored online account profile (cached user info). */
export const SPEC_AI_USER_KEY = 'specai_online_user';

// ── Auth endpoints ────────────────────────────────────────────────────

export const SPEC_AI_AUTH_SEND_CODE = '/api/auth/send-code';
export const SPEC_AI_AUTH_REGISTER = '/api/auth/register';
export const SPEC_AI_AUTH_LOGIN = '/api/auth/login';
export const SPEC_AI_AUTH_ME = '/api/me';
export const SPEC_AI_AUTH_RESET_PASSWORD = '/api/auth/reset-password';
export const SPEC_AI_AUTH_CHANGE_PASSWORD = '/api/auth/change-password';
export const SPEC_AI_AUTH_REVOKE_ALL = '/api/auth/revoke-all';
export const SPEC_AI_AUTH_BIND = '/api/auth/bind';
export const SPEC_AI_AUTH_DEACTIVATE = '/api/auth/deactivate';

// ── Stats ─────────────────────────────────────────────────────────────

export const SPEC_AI_STATS = '/api/stats';

// ── Plans & subscription ─────────────────────────────────────────────

export const SPEC_AI_PLANS = '/api/plans';
export const SPEC_AI_SUBSCRIPTION = '/api/subscription';
export const SPEC_AI_SUBSCRIPTION_ORDERS = '/api/subscription/orders';
export const SPEC_AI_SUBSCRIPTION_ACTIVATE = '/api/subscription/activate';

// ── License & devices ────────────────────────────────────────────────

export const SPEC_AI_LICENSE_CHECK = '/api/license/check';
export const SPEC_AI_LICENSE_REGISTER_DEVICE = '/api/license/register-device';
export const SPEC_AI_LICENSE_REMOVE_DEVICE = '/api/license/remove-device';
