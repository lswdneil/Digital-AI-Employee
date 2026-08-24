/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Token storage helpers for local (employee1) auth.
 *
 * Desktop (Electron): tokens are persisted through the main process using
 * `safeStorage` (OS-level encryption) via the preload bridge
 * `window.electronAPI.secureStorage` — synchronous IPC keeps the original
 * synchronous signatures so call sites (httpBridge, configService,
 * AuthContext) stay unchanged.
 * WebUI (browser): falls back to localStorage (no safeStorage available).
 *
 * These are pure functions with no React dependencies — usable from
 * any context (renderer hooks, process-side helpers, etc.).
 */

import type { JwtTokens } from './auth-types';
import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY } from './auth-constants';

// ── Guards ────────────────────────────────────────────────────────────

interface SyncSecureStorageBridge {
  getItemSync?: (key: string) => string | null;
  setItemSync?: (key: string, value: string) => boolean;
  removeItemSync?: (key: string) => void;
}

/** True when the Electron desktop preload exposes the sync secure storage. */
function hasSyncSecureStorage(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = (window as unknown as { electronAPI?: { secureStorage?: SyncSecureStorageBridge } }).electronAPI
    ?.secureStorage;
  return Boolean(bridge?.getItemSync && bridge?.setItemSync && bridge?.removeItemSync);
}

/** True when running in a browser-like environment with localStorage. */
function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
}

function secureGet(key: string): string | null {
  if (!hasSyncSecureStorage()) return null;
  try {
    const bridge = (window as unknown as { electronAPI?: { secureStorage?: SyncSecureStorageBridge } }).electronAPI!
      .secureStorage!;
    return bridge.getItemSync!(key);
  } catch {
    return null;
  }
}

function secureSet(key: string, value: string): boolean {
  if (!hasSyncSecureStorage()) return false;
  try {
    const bridge = (window as unknown as { electronAPI?: { secureStorage?: SyncSecureStorageBridge } }).electronAPI!
      .secureStorage!;
    return bridge.setItemSync!(key, value);
  } catch {
    return false;
  }
}

function secureRemove(key: string): void {
  if (!hasSyncSecureStorage()) return;
  try {
    const bridge = (window as unknown as { electronAPI?: { secureStorage?: SyncSecureStorageBridge } }).electronAPI!
      .secureStorage!;
    bridge.removeItemSync!(key);
  } catch {
    // noop
  }
}

// ── Token storage ────────────────────────────────────────────────────

export function storeTokens(tokens: JwtTokens): void {
  // Desktop: prefer OS-level encrypted storage.
  const accessStored = secureSet(ACCESS_TOKEN_KEY, tokens.accessToken);
  const refreshStored = tokens.refreshToken ? secureSet(REFRESH_TOKEN_KEY, tokens.refreshToken) : true;

  if (!accessStored || !refreshStored) {
    // safeStorage unavailable (or non-desktop) — fall back to localStorage.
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
}

export function clearStoredTokens(): void {
  secureRemove(ACCESS_TOKEN_KEY);
  secureRemove(REFRESH_TOKEN_KEY);
  if (!hasLocalStorage()) return;
  try {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // noop
  }
}

export function getStoredAccessToken(): string | null {
  const secure = secureGet(ACCESS_TOKEN_KEY);
  if (secure !== null) return secure;
  if (!hasLocalStorage()) return null;
  try {
    return localStorage.getItem(ACCESS_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredRefreshToken(): string | null {
  const secure = secureGet(REFRESH_TOKEN_KEY);
  if (secure !== null) return secure;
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
  clearStoredTokens();

  if (!hasLocalStorage()) return;

  try {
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
