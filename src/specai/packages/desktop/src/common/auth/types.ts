/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Auth-domain types shared across processes (renderer ↔ main).
 *
 * Organised by concern:
 *   - AuthStatus, AuthUser          → user identity & UI state
 *   - LoginParams, LoginResult      → login flow (client-side)
 *   - JwtTokens, LoginErrorCode     → JWT token & error contract
 *   - RefreshTokenResult            → token refresh response
 *
 * Server-specific types (AuthStatusResponse, DB rows) live in
 * @process/services/employee1/auth/types.ts.
 */

// ── User authentication ───────────────────────────────────────────────

export type AuthStatus = 'checking' | 'authenticated' | 'unauthenticated';

export interface AuthUser {
  id: string;
  username: string;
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
