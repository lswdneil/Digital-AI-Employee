/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Token storage helpers for browser/localStorage-based auth.
 *
 * These are pure functions with no React dependencies — usable from
 * any context (renderer hooks, process-side helpers, etc.).
 *
 * ⚠ All localStorage access is guarded by `typeof window === 'undefined'`
 * to prevent silent failures when these functions are accidentally imported
 * into the Electron main process (where localStorage is unavailable).
 * In that case, all getters return `null` and mutators are no-ops.
 */

import type { JwtTokens } from './auth-types';
import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY } from './auth-constants';

// ── Guards ────────────────────────────────────────────────────────────

/** True when running in a browser-like environment with localStorage. */
function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
}

// ── Token storage ────────────────────────────────────────────────────

export function storeTokens(tokens: JwtTokens): void {
  if (!hasLocalStorage()) return;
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
  if (!hasLocalStorage()) return;
  try {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // noop
  }
}

export function getStoredAccessToken(): string | null {
  if (!hasLocalStorage()) return null;
  try {
    return localStorage.getItem(ACCESS_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredRefreshToken(): string | null {
  if (!hasLocalStorage()) return null;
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
  if (!hasLocalStorage()) return;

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
