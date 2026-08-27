/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Auth HTTP client: fetch wrapper with JWT support, token refresh loop,
 * and current-user fetching.
 *
 * These are pure functions with no React dependencies.
 *
 * @remarks All API calls are relative by default (`/api/auth/...`), which
 * works in-browser against the same origin. If the Electron backend runs
 * on a different port, set `AUTH_BASE_URL` via environment variable or
 * call `setAuthBaseUrl()` before making requests.
 */

import type { AuthUser, JwtTokens } from './auth-types';
import {
  AUTH_ONLINE_SESSION_ENDPOINT,
  AUTH_REFRESH_ENDPOINT,
  AUTH_USER_ENDPOINT,
  AUTH_SETUP_ENDPOINT,
  AUTH_STATUS_ENDPOINT,
  AUTH_ADMIN_LOGIN_ENDPOINT,
} from './auth-constants';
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
  // Explicit override wins (WebUI or test setups).
  if (_baseUrl) {
    return _baseUrl;
  }
  // Electron desktop renderer: the preload bridge exposes the backend port
  // as `window.__backendPort`; auth requests must hit that origin instead of
  // the renderer's own origin (vite dev server / packaged file://).
  const bp = (typeof window !== 'undefined' && (window as { __backendPort?: number }).__backendPort) || 0;
  if (bp > 0) {
    return `http://127.0.0.1:${bp}`;
  }
  // WebUI browser mode (no preload): same-origin; the web host reverse-proxies
  // /api/* to the backend.
  return '';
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

// ── Online (spec-ai.cn) session bridging ──────────────────────────────

/**
 * Bridge a spec-ai.cn online token into a local session.
 * The local backend verifies the token remotely (cloud /api/me) and issues
 * local JWT tokens whose user carries the cloud plan / online marker.
 */
export async function createOnlineSession(
  onlineToken: string,
): Promise<{ tokens: JwtTokens; user: AuthUser }> {
  const data = await authFetch<{
    accessToken: string;
    refreshToken: string;
    tokenType: string;
    expiresIn: number;
    user: AuthUser;
  }>(AUTH_ONLINE_SESSION_ENDPOINT, {
    method: 'POST',
    body: JSON.stringify({ onlineToken }),
  });

  const tokens: JwtTokens = {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    tokenType: data.tokenType,
    expiresIn: data.expiresIn,
  };
  storeTokens(tokens);
  return { tokens, user: data.user };
}

// ── First-run setup (create admin) ─────────────────────────────────────

/**
 * Check whether the backend still needs first-run setup (no users yet).
 * Public endpoint — no token required.
 */
export async function fetchAuthStatus(): Promise<{ needsSetup: boolean; userCount: number }> {
  try {
    const data = await authFetch<{ user_count?: number; needs_setup?: boolean }>(AUTH_STATUS_ENDPOINT, {
      method: 'GET',
    });
    return {
      needsSetup: Boolean(data.needs_setup ?? (data.user_count ?? 0) === 0),
      userCount: data.user_count ?? 0,
    };
  } catch {
    // Backend unreachable — assume not needing setup so the app can still
    // surface a login screen (server error will show on submit).
    return { needsSetup: false, userCount: 0 };
  }
}

/**
 * Create the first admin user (only valid when no users exist).
 * Returns tokens + user on success, mirroring the login payload.
 */
export async function setupFirstUser(username: string, password: string): Promise<{
  tokens: JwtTokens;
  user: AuthUser;
}> {
  const data = await authFetch<{
    accessToken: string;
    refreshToken: string;
    tokenType: string;
    expiresIn: number;
    user: AuthUser;
  }>(AUTH_SETUP_ENDPOINT, {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

  const tokens: JwtTokens = {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    tokenType: data.tokenType,
    expiresIn: data.expiresIn,
  };
  storeTokens(tokens);
  return { tokens, user: data.user };
}

/**
 * Login with the embedded admin credential (EXE resource, offline-capable).
 * Mirrors setup/login payload shape: { accessToken, refreshToken, user }.
 */
export async function adminLogin(
  username: string,
  password: string,
): Promise<{ tokens: JwtTokens; user: AuthUser }> {
  const data = await authFetch<{
    accessToken: string;
    refreshToken: string;
    tokenType: string;
    expiresIn: number;
    user: AuthUser;
  }>(AUTH_ADMIN_LOGIN_ENDPOINT, {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

  const tokens: JwtTokens = {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    tokenType: data.tokenType,
    expiresIn: data.expiresIn,
  };
  storeTokens(tokens);
  return { tokens, user: data.user };
}
