/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Auth-domain constants: API endpoints and localStorage keys.
 */

// ── Auth endpoints ────────────────────────────────────────────────────

export const AUTH_USER_ENDPOINT = '/api/auth/user';
export const AUTH_LOGIN_ENDPOINT = '/api/auth/login';
export const AUTH_LOGOUT_ENDPOINT = '/api/auth/logout';
export const AUTH_REFRESH_ENDPOINT = '/api/auth/refresh';
export const AUTH_SETUP_ENDPOINT = '/api/auth/setup';
export const AUTH_STATUS_ENDPOINT = '/api/auth/status';
/** Bridge a spec-ai.cn online token into a local session. */
export const AUTH_ONLINE_SESSION_ENDPOINT = '/api/auth/online-session';
/** Login with the embedded admin credential (EXE resource). */
export const AUTH_ADMIN_LOGIN_ENDPOINT = '/api/auth/admin-login';

// ── JWT ───────────────────────────────────────────────────────────────

export const ACCESS_TOKEN_KEY = 'specai_access_token';
export const REFRESH_TOKEN_KEY = 'specai_refresh_token';
