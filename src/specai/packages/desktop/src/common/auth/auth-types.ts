/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Auth-domain types: user identity, JWT tokens, login/refresh results.
 */

// ── User authentication ───────────────────────────────────────────────

export type AuthStatus = 'checking' | 'authenticated' | 'unauthenticated';

export interface AuthUser {
  id: string;
  username: string;
  /** spec-ai.cn subscription plan when this is a bridged online session. */
  plan?: string;
  /** True for bridged spec-ai.cn sessions (local developer accounts are false/undefined). */
  isOnline?: boolean;
  /** True when this session authenticated with the embedded admin credential. */
  isAdmin?: boolean;
  /** spec-ai.cn account email for online sessions. */
  email?: string;
}

export interface LoginParams {
  username: string;
  password: string;
  remember?: boolean;
}

// ── JWT tokens ───────────────────────────────────────────────────────

export interface JwtTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
}

export type LoginErrorCode =
  | 'invalidCredentials'
  | 'tooManyAttempts'
  | 'serverError'
  | 'networkError'
  | 'tokenExpired'
  | 'unknown';

export interface LoginResult {
  success: boolean;
  message?: string;
  code?: LoginErrorCode;
  tokens?: JwtTokens;
  user?: AuthUser;
}

export interface RefreshTokenResult {
  success: boolean;
  tokens?: JwtTokens;
}

// ── Backend auth status response ──────────────────────────────────────

/**
 * Raw response from the backend `/api/auth/status` endpoint.
 *
 * Uses snake_case fields to match the backend wire format (Node.js HTTP
 * server). The rest of the client codebase uses camelCase — this type
 * is consumed at the HTTP boundary and converted if needed.
 */
export type AuthStatusResponse = {
  success?: boolean;
  needs_setup?: boolean;
  user_count?: number;
  is_authenticated?: boolean;
};
