/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it, vi } from 'vitest';
import { generateId, collectBody, MAX_BODY_SIZE } from '@process/services/employee1/utils';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { EventEmitter } from 'node:events';

function deferred() {
  let resolve: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve: resolve! };
}

describe('generateId', () => {
  it('returns a UUID v4 formatted string', () => {
    const id = generateId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('returns unique values on successive calls', () => {
    const ids = new Set(Array.from({ length: 100 }, () => generateId()));
    expect(ids.size).toBe(100);
  });
});

describe('MAX_BODY_SIZE', () => {
  it('is 5 MB', () => {
    expect(MAX_BODY_SIZE).toBe(5 * 1024 * 1024);
  });
});

describe('collectBody', () => {
  function createMockReq(body: string, emitError = false): IncomingMessage {
    const req = new EventEmitter() as unknown as IncomingMessage;
    (req as any).destroy = () => { /* no-op */ };
    const buf = Buffer.from(body, 'utf-8');
    const chunkSize = Math.max(1, Math.floor(buf.length / 3));

    // Use process.nextTick to fire after collectBody registers handlers,
    // but avoid nested setImmediate that can leak between tests.
    process.nextTick(() => {
      for (let i = 0; i < buf.length; i += chunkSize) {
        const end = Math.min(i + chunkSize, buf.length);
        req.emit('data', buf.subarray(i, end));
      }
      if (emitError) {
        req.emit('error', new Error('stream error'));
      } else {
        req.emit('end');
      }
    });
    return req;
  }

  function createMockRes(): ServerResponse {
    const res = new EventEmitter() as unknown as ServerResponse;
    res.writeHead = vi.fn().mockReturnThis();
    res.end = vi.fn();
    (res as any).headersSent = false;
    return res;
  }

  it('collects a complete body string', () => {
    const { promise, resolve } = deferred();
    const req = createMockReq('hello world');
    const res = createMockRes();
    collectBody(req, res, (body) => {
      expect(body).toBe('hello world');
      resolve();
    });
    return promise;
  });

  it('rejects oversized bodies with 413', () => {
    const { promise, resolve } = deferred();
    const bigBody = 'x'.repeat(MAX_BODY_SIZE + 1);
    const req = createMockReq(bigBody);
    const res = createMockRes();
    res.writeHead = vi.fn((status: number) => {
      expect(status).toBe(413);
      resolve();
      return res;
    });
    collectBody(req, res, () => {
      // Should not be called
      expect(true).toBe(false);
    });
    return promise;
  });

  it('handles empty body', () => {
    const { promise, resolve } = deferred();
    const req = createMockReq('');
    const res = createMockRes();
    collectBody(req, res, (body) => {
      expect(body).toBe('');
      resolve();
    });
    return promise;
  });

  it('handles request error gracefully', () => {
    const { promise, resolve } = deferred();
    const req = createMockReq('test', true);
    const res = createMockRes();
    res.writeHead = vi.fn((status: number) => {
      expect(status).toBe(400);
      resolve();
      return res;
    });
    collectBody(req, res, () => {
      // Should not be called on error
      expect(true).toBe(false);
    });
    return promise;
  });
});
