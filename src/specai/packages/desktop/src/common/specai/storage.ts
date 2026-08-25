/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * spec-ai.cn online account token storage.
 *
 * Desktop (Electron): persists the JWT through the main process using
 * `safeStorage` (OS-level encryption, per APP-API.md §7) via the preload
 * bridge `window.electronAPI.secureStorage`.
 * WebUI (browser): falls back to localStorage (no safeStorage available).
 */

import { SPEC_AI_TOKEN_KEY, SPEC_AI_USER_KEY } from './constants';
import type { SpecAiUser } from './types';

// ── Secure storage bridge (desktop) ───────────────────────────────────

interface SecureStorageBridge {
  getItem?: (key: string) => Promise<string | null> | string | null;
  setItem?: (key: string, value: string) => Promise<void> | void;
  removeItem?: (key: string) => Promise<void> | void;
}

function getBridge(): SecureStorageBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  const api = (window as unknown as { electronAPI?: { secureStorage?: SecureStorageBridge } }).electronAPI;
  return api?.secureStorage;
}

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
}

async function getItem(key: string): Promise<string | null> {
  const bridge = getBridge();
  if (bridge?.getItem) {
    return (await bridge.getItem(key)) ?? null;
  }
  if (hasLocalStorage()) {
    return localStorage.getItem(key);
  }
  return null;
}

async function setItem(key: string, value: string): Promise<void> {
  const bridge = getBridge();
  if (bridge?.setItem) {
    await bridge.setItem(key, value);
    return;
  }
  if (hasLocalStorage()) {
    localStorage.setItem(key, value);
  }
}

async function removeItem(key: string): Promise<void> {
  const bridge = getBridge();
  if (bridge?.removeItem) {
    await bridge.removeItem(key);
    return;
  }
  if (hasLocalStorage()) {
    localStorage.removeItem(key);
  }
}

// ── Token & user profile ──────────────────────────────────────────────

/** Generic secure value get (reused by other modules needing safeStorage). */
export async function secureStoreGet(key: string): Promise<string | null> {
  return getItem(key);
}

/** Generic secure value set (reused by other modules needing safeStorage). */
export async function secureStoreSet(key: string, value: string): Promise<void> {
  await setItem(key, value);
}

/** Generic secure value remove (reused by other modules). */
export async function secureStoreRemove(key: string): Promise<void> {
  await removeItem(key);
}

export async function getStoredOnlineToken(): Promise<string | null> {
  return getItem(SPEC_AI_TOKEN_KEY);
}

export async function storeOnlineToken(token: string): Promise<void> {
  await setItem(SPEC_AI_TOKEN_KEY, token);
}

export async function clearStoredOnlineToken(): Promise<void> {
  await removeItem(SPEC_AI_TOKEN_KEY);
  await removeItem(SPEC_AI_USER_KEY);
}

export async function getStoredOnlineUser(): Promise<SpecAiUser | null> {
  const raw = await getItem(SPEC_AI_USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SpecAiUser;
  } catch {
    return null;
  }
}

export async function storeOnlineUser(user: SpecAiUser): Promise<void> {
  await setItem(SPEC_AI_USER_KEY, JSON.stringify(user));
}
