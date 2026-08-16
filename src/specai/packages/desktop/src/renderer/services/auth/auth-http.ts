/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Auth HTTP client: fetch wrapper with JWT support, token refresh loop,
 * and current-user fetching.
 *
 * These are browser-only utilities (uses fetch, localStorage). For the
 * renderer process only — do not import from main-process code.
 *
 * Moved from @/common/auth/auth-http.ts during the auth module refactor
 * (May 2026). Shared type definitions remain in @/common/auth/types.ts.
 *
 * @remarks All API calls are relative by default (`/api/auth/...`), which
 * works in-browser against the same origin. If the Electron backend runs
 * on a different port, set `AUTH_BASE_URL` via environment variable or
 * call `setAuthBaseUrl()` before making requests.
 */

import type { AuthUser, JwtTokens } from '@/common/auth/types';
import { AUTH_REFRESH_ENDPOINT, AUTH_USER_ENDPOINT } from '@/common/auth/auth-constants';
import {
  storeTokens,
  clearStoredTokens,
  getStoredAccessToken,
  getStoredRefreshToken,
} from './auth-storage';

// ── Base URL configuration ───────────────────────────────────────────

let _baseUrl = '';

/**
 * Override the base URL for all auth API requests.
 *
 * Defaults to empty string (same-origin). Set this if the auth server
 * runs on a different port or host than the renderer origin.
 */
export function setAuthBaseUrl(url: string): void {
  _baseUrl = url.replace(/\/+$/, '');
}

/** Current base URL — empty string means same-origin. */
function getBaseUrl(): string {
  return _baseUrl;
}

// ── HTTP error ────────────────────────────────────────────────────────

export class HttpError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

// ── Fetch wrapper ────────────────────────────────────────────────────

/**
 * Backend response envelope shape.
 * Used by `authFetch` to unwrap `{ success, data }` responses.
 */
interface BackendResponse {
  success: boolean;
  data?: unknown;
  [key: string]: unknown;
}

/**
 * Check whether a value looks like a backend response envelope.
 */
function isBackendResponse(value: unknown): value is BackendResponse {
  return (
    value !== null &&
    typeof value === 'object' &&
    'success' in (value as Record<string, unknown>)
  );
}

export async function authFetch<T>(
  url: string,
  options: RequestInit = {},
  accessToken?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  const response = await fetch(`${getBaseUrl()}${url}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({})) as { message?: string; code?: string };
    throw new HttpError(response.status, errorBody.message ?? 'Request failed', errorBody.code);
  }

  const contentType = response.headers.get('Content-Type');
  if (!contentType?.includes('application/json')) {
    return undefined as T;
  }

  const json = await response.json();

  // Backend wraps in { success, data, ... } — unwrap 'data' when present.
  // If the response is already the target shape (no 'success' field),
  // return it as-is.
  if (isBackendResponse(json) && json.data !== undefined) {
    return json.data as T;
  }

  return json as T;
}

// ── Token refresh ────────────────────────────────────────────────────

/**
 * Attempt to refresh the access token using the stored refresh token.
 *
 * Differentiates between:
 * - **401**: refresh token itself is expired or revoked → clears tokens (user must re-login).
 * - **Network errors**: returns null but does NOT clear tokens (safer for transient failures).
 *
 * @returns The new JwtTokens on success, or `null` on failure.
 */
export async function attemptTokenRefresh(): Promise<JwtTokens | null> {
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) return null;

  try {
    const result = await authFetch<{ accessToken: string; refreshToken: string; tokenType: string; expiresIn: number }>(
      AUTH_REFRESH_ENDPOINT,
      {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      },
    );

    storeTokens(result);
    return result;
  } catch (error) {
    // 401 means the refresh token is expired/revoked — clear tokens.
    if (error instanceof HttpError && error.status === 401) {
      clearStoredTokens();
    }
    // Network errors (fetch failure, timeout, etc.) do NOT clear tokens.
    return null;
  }
}

// ── Current user ─────────────────────────────────────────────────────

export async function fetchCurrentUser(signal?: AbortSignal): Promise<AuthUser | null> {
  const accessToken = getStoredAccessToken();
  if (!accessToken) return null;

  try {
    const data = await authFetch<{ user?: AuthUser }>(
      AUTH_USER_ENDPOINT,
      { method: 'GET', signal },
      accessToken,
    );

    if (data.user) {
      return data.user;
    }
    return null;
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      return null;
    }

    // Access token expired — try refresh
    if (error instanceof HttpError && error.status === 401) {
      const newTokens = await attemptTokenRefresh();
      if (newTokens) {
        // Retry with new token
        try {
          const retryData = await authFetch<{ user?: AuthUser }>(
            AUTH_USER_ENDPOINT,
            { method: 'GET', signal },
            newTokens.accessToken,
          );
          if (retryData.user) {
            return retryData.user;
          }
        } catch {
          // retry also failed, user is unauthenticated
        }
      }
    }

    return null;
  }
}
