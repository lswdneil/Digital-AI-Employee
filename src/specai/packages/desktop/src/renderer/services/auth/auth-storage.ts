/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Token storage helpers for browser/localStorage-based auth.
 *
 * These are browser-only utilities (uses localStorage). For the renderer
 * process only — do not import from main-process code.
 *
 * Moved from @/common/auth/auth-storage.ts during the auth module refactor
 * (May 2026). Shared type definitions remain in @/common/auth/types.ts and
 * shared constants in @/common/auth/constants.ts.
 */

import type { JwtTokens } from '@/common/auth/types';
import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY } from '@/common/auth/auth-constants';

// ── Token storage ────────────────────────────────────────────────────

export function storeTokens(tokens: JwtTokens): void {
  try {
    localStorage.setItem(ACCESS_TOKEN_KEY, tokens.accessToken);
    if (tokens.refreshToken) {
      localStorage.setItem(REFRESH_TOKEN_KEY, tokens.refreshToken);
    }
  } catch {
    // localStorage may be unavailable (e.g. private browsing)
  }
}

export function clearStoredTokens(): void {
  try {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // noop
  }
}

export function getStoredAccessToken(): string | null {
  try {
    return localStorage.getItem(ACCESS_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredRefreshToken(): string | null {
  try {
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

// ── Cache cleanup ────────────────────────────────────────────────────

/**
 * Clear expired auth cache including tokens and any legacy auth-related
 * local storage items.
 */
export function clearAuthCache(): void {
  try {
    clearStoredTokens();

    // Clear any legacy auth-related items
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && (key.includes('auth') || key.includes('csrf') || key.includes('token') || key.includes('remember'))) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key));
  } catch (error) {
    console.error('Failed to clear auth cache:', error);
  }
}
