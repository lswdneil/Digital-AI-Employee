/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * spec-ai.cn online API client: fetch wrapper with Bearer token support and
 * `{ ok, error, detail }` envelope handling (APP-API.md §1).
 *
 * Pure functions, no React dependencies. The online API is a separate
 * service from the local employee1 backend — this client never touches the
 * local `/api/*` endpoints.
 */

import { SPEC_AI_BASE_URL } from './constants';
import type { SpecAiErrorCode } from './types';

// ── Base URL override (联调/测试) ─────────────────────────────────────

let _baseUrl = SPEC_AI_BASE_URL;

/** Override the spec-ai.cn base URL (integration/test environments). */
export function setSpecAiBaseUrl(url: string): void {
  _baseUrl = url.replace(/\/+$/, '');
}

/** Current base URL. */
export function getSpecAiBaseUrl(): string {
  return _baseUrl;
}

// ── Error ─────────────────────────────────────────────────────────────

export class SpecAiError extends Error {
  readonly status: number;
  readonly code: SpecAiErrorCode;
  readonly detail: unknown;

  constructor(status: number, code: SpecAiErrorCode, detail: unknown, message?: string) {
    super(message ?? code);
    this.name = 'SpecAiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

/** True when the value is the online API error envelope `{ ok: false, error, detail? }`. */
function isErrorEnvelope(value: unknown): value is { ok: false; error: SpecAiErrorCode; detail?: unknown } {
  return (
    value !== null &&
    typeof value === 'object' &&
    (value as Record<string, unknown>).ok === false &&
    typeof (value as Record<string, unknown>).error === 'string'
  );
}

// ── Fetch wrapper ─────────────────────────────────────────────────────

interface SpecAiRequestOptions {
  /** Bearer token; omitted for public endpoints. */
  token?: string | null;
  /** Abort signal (e.g. component unmount). */
  signal?: AbortSignal;
}

/**
 * Call a spec-ai.cn API endpoint.
 *
 * Unwraps `{ ok: true, ...业务字段 }` on success and throws `SpecAiError`
 * on `{ ok: false, error, detail }` or non-2xx HTTP status.
 */
export async function specAiFetch<T>(
  path: string,
  options: RequestInit = {},
  requestOptions: SpecAiRequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (requestOptions.token) {
    headers['Authorization'] = `Bearer ${requestOptions.token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${_baseUrl}${path}`, {
      ...options,
      headers,
      signal: requestOptions.signal,
    });
  } catch (error) {
    throw new SpecAiError(0, 'unknown', undefined, 'network_error');
  }

  let json: unknown = null;
  const contentType = response.headers.get('Content-Type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      json = await response.json();
    } catch {
      json = null;
    }
  }

  if (!response.ok || (json !== null && isErrorEnvelope(json))) {
    const code = json !== null && isErrorEnvelope(json) ? json.error : ('unknown' as SpecAiErrorCode);
    const detail = json !== null && isErrorEnvelope(json) ? json.detail : undefined;
    throw new SpecAiError(response.status || 0, code, detail);
  }

  if (json === null) {
    return undefined as T;
  }
  // Success envelope: `{ ok: true, ...业务字段 }` — return the whole body.
  return json as T;
}
