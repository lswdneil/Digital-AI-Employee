/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Regression test for the `secure-storage:remove-sync` IPC handler.
 *
 * Root cause fixed: the handler returned WITHOUT setting `event.returnValue`
 * on every branch. The renderer calls it via `ipcRenderer.sendSync`, which
 * blocks the renderer's main thread until the main process replies — with no
 * returnValue the reply never arrives and the renderer freezes (logout hung
 * the whole app). This test asserts every code path sets `event.returnValue`
 * (including the error path), so a future edit cannot silently reintroduce
 * the freeze.
 */

import { describe, expect, it, vi } from 'vitest';

// ── Electron mock ──────────────────────────────────────────────────────
// vi.hoisted runs before vi.mock factories, so both the factory and the
// test body share the same Map / tmpdir instances. Node builtins are pulled
// in via require (import bindings are unavailable inside hoisted).
const { ipcHandlers, tmpUserData, nodeFs, nodePath, nodeOs } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fsH = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pathH = require('node:path') as typeof import('node:path');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const osH = require('node:os') as typeof import('node:os');
  return {
    ipcHandlers: new Map<string, (...args: unknown[]) => void>(),
    tmpUserData: fsH.mkdtempSync(pathH.join(osH.tmpdir(), 'specai-secure-test-')),
    nodeFs: fsH,
    nodePath: pathH,
    nodeOs: osH,
  };
});

vi.mock('electron', () => ({
  app: { getPath: () => tmpUserData },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from('enc:' + s),
    decryptString: (b: Buffer) => b.toString('utf8').replace(/^enc:/, ''),
  },
  ipcMain: {
    on: (channel: string, handler: (...args: unknown[]) => void) => {
      ipcHandlers.set(channel, handler);
    },
    handle: (_channel: string, _handler: unknown) => undefined,
  },
}));

// Import AFTER mocking electron (module registers handlers at import time).
// eslint-disable-next-line import/first
import '@/process/services/secureStorageService';

function invokeSync(channel: string, ...args: unknown[]): { returnValue: unknown; returnValueSet: boolean } {
  const handler = ipcHandlers.get(channel);
  if (!handler) throw new Error('no handler for ' + channel);
  const event = {
    returnValue: undefined,
    set returnValueSetCheck(v: unknown) {
      this.returnValue = v;
    },
  };
  // Simulate Electron: `event.returnValue` starts as a getter/setter pair;
  // after the handler runs, detect whether it was assigned.
  let setCount = 0;
  Object.defineProperty(event, 'returnValue', {
    get: () => event._rv,
    set: (v: unknown) => {
      event._rv = v;
      setCount += 1;
    },
    configurable: true,
  });
  (event as { _rv: unknown })._rv = undefined;
  handler.call(null, event, ...args);
  return { returnValue: (event as { _rv: unknown })._rv, returnValueSet: setCount > 0 };
}

describe('secure-storage:remove-sync', () => {
  it('sets event.returnValue when the key is invalid/empty', () => {
    const r = invokeSync('secure-storage:remove-sync', '');
    expect(r.returnValueSet).toBe(true);
    expect(r.returnValue).toBeUndefined();
  });

  it('sets event.returnValue when the key does not exist in the store', () => {
    // Ensure the store file is absent / empty first
    const r = invokeSync('secure-storage:remove-sync', 'definitely-missing-key');
    expect(r.returnValueSet).toBe(true);
    expect(r.returnValue).toBeUndefined();
  });

  it('sets event.returnValue when the key exists and is removed', () => {
    // Seed a value through the set-sync handler first
    invokeSync('secure-storage:set-sync', 'token-to-remove', 'secret-value');
    const r = invokeSync('secure-storage:remove-sync', 'token-to-remove');
    expect(r.returnValueSet).toBe(true);
    expect(r.returnValue).toBeUndefined();
    // and it is actually gone
    const after = invokeSync('secure-storage:get-sync', 'token-to-remove');
    expect(after.returnValue).toBeNull();
  });

  it('sets event.returnValue even when an unexpected error occurs (never hangs sendSync)', () => {
    // Corrupt the store file so readStore/writeStore throws internally;
    // the handler must still set returnValue (caught by its try/catch).
    const storePath = nodePath.join(tmpUserData, 'secure-store.json');
    nodeFs.writeFileSync(storePath, 'this is not valid json{', 'utf8');
    const r = invokeSync('secure-storage:remove-sync', 'any-key');
    expect(r.returnValueSet).toBe(true);
    expect(r.returnValue).toBeUndefined();
    nodeFs.writeFileSync(storePath, '{}', 'utf8');
  });
});
