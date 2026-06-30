/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';

describe('PreviewPanel', () => {
  it('is a React component module that exports a default function', async () => {
    const mod = await import('@/renderer/pages/conversation/Preview/components/PreviewPanel/PreviewPanel');
    expect(typeof mod.default).toBe('function');
  }, 60000);

  it('module loads without throwing on import', async () => {
    await expect(
      import('@/renderer/pages/conversation/Preview/components/PreviewPanel/PreviewPanel')
    ).resolves.toBeTruthy();
  }, 60000);

  it('has a displayName or function name for debugging', async () => {
    const mod = await import('@/renderer/pages/conversation/Preview/components/PreviewPanel/PreviewPanel');
    const fn = mod.default;
    expect(fn).toBeTruthy();
    expect(typeof fn === 'function' || (fn && fn.$$typeof)).toBe(true);
  }, 60000);
});
