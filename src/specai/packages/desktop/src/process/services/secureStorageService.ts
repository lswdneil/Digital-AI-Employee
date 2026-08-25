/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Secure key-value storage for the renderer, backed by Electron `safeStorage`
 * (OS-level encryption: DPAPI on Windows, Keychain on macOS).
 *
 * Values are encrypted with safeStorage and persisted (base64) in a JSON
 * file under userData. Used to store the spec-ai.cn online account JWT and
 * the local auth tokens instead of plaintext localStorage (APP-API.md §7).
 */

import { app, ipcMain, safeStorage } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

const SECURE_STORE_FILE = 'secure-store.json';

function getStorePath(): string {
  return path.join(app.getPath('userData'), SECURE_STORE_FILE);
}

/** Read the encrypted store; returns {} on missing/corrupt file. */
function readStore(): Record<string, string> {
  try {
    const raw = fs.readFileSync(getStorePath(), 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
    return {};
  } catch {
    return {};
  }
}

/** Main-process side read of a secure value (no IPC needed). */
export function getSecureValue(key: string): string | null {
  if (typeof key !== 'string' || !key) return null;
  const cipher = readStore()[key];
  if (!cipher) return null;
  try {
    return safeStorage.decryptString(Buffer.from(cipher, 'base64'));
  } catch (error) {
    console.error('[secureStorage] decrypt failed:', error);
    return null;
  }
}

/** Main-process side write of a secure value (no IPC needed). */
export function setSecureValue(key: string, value: string): boolean {
  if (typeof key !== 'string' || !key || typeof value !== 'string') return false;
  if (!safeStorage.isEncryptionAvailable()) {
    console.warn('[secureStorage] safeStorage unavailable — refusing to persist in plaintext');
    return false;
  }
  try {
    const encrypted = safeStorage.encryptString(value);
    const store = readStore();
    store[key] = encrypted.toString('base64');
    writeStore(store);
    return true;
  } catch (error) {
    console.error('[secureStorage] encrypt failed:', error);
    return false;
  }
}

/** Main-process side removal of a secure value (no IPC needed). */
export function removeSecureValue(key: string): void {
  if (typeof key !== 'string' || !key) return;
  const store = readStore();
  if (!(key in store)) return;
  delete store[key];
  writeStore(store);
}

/** Persist the store atomically. */
function writeStore(store: Record<string, string>): void {
  const tmp = `${getStorePath()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store), 'utf8');
  fs.renameSync(tmp, getStorePath());
}

// Register IPC handlers lazily: the module is imported by services that also
// run under unit tests (vitest node env), where `electron` exports are
// undefined. The handlers must only bind in the real Electron main process.
function registerSecureStorageIpc(): void {
  if (!ipcMain) return;

  ipcMain.handle('secure-storage:get', (_event, key: string): string | null => {
    if (typeof key !== 'string' || !key) return null;
    const store = readStore();
    const cipher = store[key];
    if (!cipher) return null;
    try {
      return safeStorage.decryptString(Buffer.from(cipher, 'base64'));
    } catch (error) {
      console.error('[secureStorage] decrypt failed:', error);
      return null;
    }
  });

  ipcMain.handle('secure-storage:set', (_event, key: string, value: string): boolean => {
    if (typeof key !== 'string' || !key || typeof value !== 'string') return false;
    if (!safeStorage.isEncryptionAvailable()) {
      console.warn('[secureStorage] safeStorage unavailable — refusing to persist in plaintext');
      return false;
    }
    try {
      const encrypted = safeStorage.encryptString(value);
      const store = readStore();
      store[key] = encrypted.toString('base64');
      writeStore(store);
      return true;
    } catch (error) {
      console.error('[secureStorage] encrypt failed:', error);
      return false;
    }
  });

  ipcMain.handle('secure-storage:remove', (_event, key: string): void => {
    if (typeof key !== 'string' || !key) return;
    const store = readStore();
    if (!(key in store)) return;
    delete store[key];
    writeStore(store);
  });

  // ── Synchronous variants (token reads are sync call sites) ──────────────
  // Used by the renderer auth-storage via ipcRenderer.sendSync — the same
  // pattern as the existing `get-backend-port` sync bridge.

  ipcMain.on('secure-storage:get-sync', (event, key: string): void => {
    if (typeof key !== 'string' || !key) {
      event.returnValue = null;
      return;
    }
    const store = readStore();
    const cipher = store[key];
    if (!cipher) {
      event.returnValue = null;
      return;
    }
    try {
      event.returnValue = safeStorage.decryptString(Buffer.from(cipher, 'base64'));
    } catch (error) {
      console.error('[secureStorage] decrypt failed:', error);
      event.returnValue = null;
    }
  });

  ipcMain.on('secure-storage:set-sync', (event, key: string, value: string): void => {
    if (typeof key !== 'string' || !key || typeof value !== 'string') {
      event.returnValue = false;
      return;
    }
    if (!safeStorage.isEncryptionAvailable()) {
      console.warn('[secureStorage] safeStorage unavailable — refusing to persist in plaintext');
      event.returnValue = false;
      return;
    }
    try {
      const encrypted = safeStorage.encryptString(value);
      const store = readStore();
      store[key] = encrypted.toString('base64');
      writeStore(store);
      event.returnValue = true;
    } catch (error) {
      console.error('[secureStorage] encrypt failed:', error);
      event.returnValue = false;
    }
  });

  ipcMain.on('secure-storage:remove-sync', (event, key): void => {
    // IMPORTANT: every path MUST set event.returnValue — the renderer calls
    // this via ipcRenderer.sendSync, which blocks its main thread until the
    // main process replies. Previously the handler returned without setting
    // returnValue, so sendSync never resolved and the renderer froze
    // (logout hung the whole app).
    try {
      if (typeof key !== 'string' || !key) {
        event.returnValue = undefined;
        return;
      }
      const store = readStore();
      if (!(key in store)) {
        event.returnValue = undefined;
        return;
      }
      delete store[key];
      writeStore(store);
      event.returnValue = undefined;
    } catch (error) {
      console.error('[secureStorage] remove-sync failed:', error);
      event.returnValue = undefined;
    }
  });
}

registerSecureStorageIpc();
