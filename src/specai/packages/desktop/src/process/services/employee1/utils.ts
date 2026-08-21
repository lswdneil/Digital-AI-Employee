/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Shared utilities for Employee #1 modules.
 *
 * Centralises UUID generation, body parsing with size limits,
 * and other cross-cutting helpers to avoid duplication.
 */

import type * as http from 'http';

/** Maximum POST/PUT body size in bytes — 5 MB. */
export const MAX_BODY_SIZE = 5 * 1024 * 1024;

/**
 * Generate a UUID v4 string.
 *
 * Uses crypto.randomUUID() when available (Node 19+), falling back to
 * a performant Math.random()-based replacement for older runtimes.
 */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * Collect the HTTP request body as a string, enforcing a size limit.
 *
 * Calls `cb(body)` on success. On size violation or parse error, sends
 * an appropriate error response via `res` and does NOT invoke `cb`.
 *
 * @param req  - Incoming HTTP request.
 * @param res  - ServerResponse used for error responses.
 * @param cb   - Callback receiving the complete body string.
 * @param opts - Optional maxSize override.
 */
export function collectBody(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  cb: (body: string) => void,
  opts?: { maxSize?: number },
): void {
  const maxSize = opts?.maxSize ?? MAX_BODY_SIZE;
  let body = '';
  let aborted = false;

  req.on('data', (chunk: Buffer | string) => {
    if (aborted) return;
    body += typeof chunk === 'string' ? chunk : chunk.toString('utf-8');
    if (Buffer.byteLength(body, 'utf-8') > maxSize) {
      aborted = true;
      req.destroy();
      if (!res.headersSent) {
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Request body too large' }));
      }
    }
  });

  req.on('end', () => {
    if (!aborted) cb(body);
  });

  req.on('error', () => {
    if (!aborted && !res.headersSent) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Request body read error' }));
    }
  });
}
