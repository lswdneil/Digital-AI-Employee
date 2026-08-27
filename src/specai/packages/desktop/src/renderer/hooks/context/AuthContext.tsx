/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Auth context provider for the renderer.
 *
 * Token storage, HTTP fetch, and JWT refresh logic live in @/common/auth/.
 * This file only wires them into React state management.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import type {
  AuthStatus,
  AuthUser,
  JwtTokens,
  LoginParams,
  LoginResult,
  LoginErrorCode,
} from '@/common/auth';
import {
  AUTH_LOGIN_ENDPOINT,
  AUTH_LOGOUT_ENDPOINT,
} from '@/common/auth';
import {
  storeTokens,
  getStoredAccessToken,
  clearAuthCache,
} from '@/common/auth';
import {
  HttpError,
  authFetch,
  fetchCurrentUser,
  fetchAuthStatus,
  setupFirstUser,
  createOnlineSession,
  adminLogin,
} from '@/common/auth';

interface AuthContextValue {
  ready: boolean;
  user: AuthUser | null;
  status: AuthStatus;
  needsSetup: boolean;
  login: (params: LoginParams) => Promise<LoginResult>;
  setup: (username: string, password: string) => Promise<LoginResult>;
  /** Bridge a spec-ai.cn online token into a local session and sign in. */
  loginWithOnlineToken: (onlineToken: string) => Promise<LoginResult>;
  /** Login with the embedded admin credential (EXE resource; offline-capable). */
  loginWithAdminCredential: (username: string, password: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  clearAuthCache: () => void;
  getAccessToken: () => string | null;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('checking');
  const [needsSetup, setNeedsSetup] = useState(false);
  const [ready, setReady] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const accessTokenRef = useRef<string | null>(getStoredAccessToken());

  const getAccessToken = useCallback((): string | null => {
    return accessTokenRef.current ?? getStoredAccessToken();
  }, []);

  const refresh = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('checking');

    const currentUser = await fetchCurrentUser(controller.signal);
    if (currentUser) {
      setUser(currentUser);
      accessTokenRef.current = getStoredAccessToken();
      setStatus('authenticated');
      setNeedsSetup(false);
      // Notify the main process that the session is restored so it can
      // (re)run backend migrations with a valid JWT.
      if (typeof window !== 'undefined') {
        (window as unknown as { electronAPI?: { notifyAuthReady?: () => void } }).electronAPI?.notifyAuthReady?.();
      }
    } else {
      setUser(null);
      accessTokenRef.current = null;
      setStatus('unauthenticated');
      // Check whether the backend still needs first-run admin setup.
      const authStatus = await fetchAuthStatus();
      setNeedsSetup(authStatus.needsSetup);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    void refresh();
    return () => {
      abortRef.current?.abort();
    };
  }, [refresh]);

  const login = useCallback(async ({ username, password }: LoginParams): Promise<LoginResult> => {
    try {
      // JWT login: POST credentials, receive tokens (desktop + WebUI)
      const data = await authFetch<{
        accessToken: string;
        refreshToken: string;
        tokenType: string;
        expiresIn: number;
        user: AuthUser;
      }>(
        AUTH_LOGIN_ENDPOINT,
        {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        },
      );

      const tokens: JwtTokens = {
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        tokenType: data.tokenType,
        expiresIn: data.expiresIn,
      };

      // Store tokens securely
      storeTokens(tokens);
      accessTokenRef.current = data.accessToken;

      setUser(data.user);
      setStatus('authenticated');
      setReady(true);

      // Re-enable WebSocket reconnection after successful login (WebUI mode only)
      if (typeof window !== 'undefined' && (window as unknown as Record<string, unknown>).__websocketReconnect) {
        ((window as unknown as Record<string, unknown>).__websocketReconnect as () => void)();
      }

      // Notify the main process so it can (re)run backend migrations with a JWT.
      if (typeof window !== 'undefined') {
        (window as unknown as { electronAPI?: { notifyAuthReady?: () => void } }).electronAPI?.notifyAuthReady?.();
      }

      return {
        success: true,
        tokens,
        user: data.user,
      };
    } catch (error) {
      console.error('Login request failed:', error);

      if (error instanceof HttpError) {
        let code: LoginErrorCode = 'unknown';

        if (error.status === 401) {
          code = 'invalidCredentials';
        } else if (error.status === 429) {
          code = 'tooManyAttempts';
        } else if (error.status >= 500) {
          code = 'serverError';
        }

        return {
          success: false,
          message: error.message,
          code,
        };
      }

      return {
        success: false,
        message: 'Network error. Please try again.',
        code: 'networkError',
      };
    }
  }, []);

  const loginWithOnlineToken = useCallback(async (onlineToken: string): Promise<LoginResult> => {
    try {
      const { tokens, user } = await createOnlineSession(onlineToken);
      accessTokenRef.current = tokens.accessToken;
      setUser(user);
      setStatus('authenticated');
      setNeedsSetup(false);
      setReady(true);

      if (typeof window !== 'undefined' && (window as unknown as Record<string, unknown>).__websocketReconnect) {
        ((window as unknown as Record<string, unknown>).__websocketReconnect as () => void)();
      }
      if (typeof window !== 'undefined') {
        (window as unknown as { electronAPI?: { notifyAuthReady?: () => void } }).electronAPI?.notifyAuthReady?.();
      }

      return { success: true, tokens, user };
    } catch (error) {
      console.error('Online session bridging failed:', error);
      return {
        success: false,
        message: error instanceof Error ? error.message : 'Failed to bridge online session',
        code: 'unknown',
      };
    }
  }, []);

  const loginWithAdminCredential = useCallback(async (username: string, password: string): Promise<LoginResult> => {
    try {
      const { tokens, user } = await adminLogin(username, password);
      accessTokenRef.current = tokens.accessToken;
      setUser(user);
      setStatus('authenticated');
      setNeedsSetup(false);
      setReady(true);

      // Record first-login timestamp for the 30-day admin session window.
      try {
        if (typeof localStorage !== 'undefined' && !localStorage.getItem('specai_admin_first_login_at')) {
          localStorage.setItem('specai_admin_first_login_at', String(Date.now()));
        }
      } catch {
        // best-effort
      }

      if (typeof window !== 'undefined' && (window as unknown as Record<string, unknown>).__websocketReconnect) {
        ((window as unknown as Record<string, unknown>).__websocketReconnect as () => void)();
      }
      if (typeof window !== 'undefined') {
        (window as unknown as { electronAPI?: { notifyAuthReady?: () => void } }).electronAPI?.notifyAuthReady?.();
      }

      return { success: true, tokens, user };
    } catch (error) {
      console.error('Admin credential login failed:', error);
      if (error instanceof HttpError) {
        let code: LoginErrorCode = 'unknown';
        if (error.status === 401) code = 'invalidCredentials';
        else if (error.status === 403) code = 'unknown'; // adminExpired surfaces via message
        else if (error.status >= 500) code = 'serverError';
        return { success: false, message: error.message, code };
      }
      return {
        success: false,
        message: 'Network error. Please try again.',
        code: 'networkError',
      };
    }
  }, []);

  const setup = useCallback(async (username: string, password: string): Promise<LoginResult> => {
    try {
      const { tokens, user } = await setupFirstUser(username, password);
      accessTokenRef.current = tokens.accessToken;
      setUser(user);
      setStatus('authenticated');
      setNeedsSetup(false);
      setReady(true);

      // Re-enable WebSocket reconnection after successful setup (WebUI mode only)
      if (typeof window !== 'undefined' && (window as unknown as Record<string, unknown>).__websocketReconnect) {
        ((window as unknown as Record<string, unknown>).__websocketReconnect as () => void)();
      }

      // Notify the main process so it can (re)run backend migrations with a JWT.
      if (typeof window !== 'undefined') {
        (window as unknown as { electronAPI?: { notifyAuthReady?: () => void } }).electronAPI?.notifyAuthReady?.();
      }

      return {
        success: true,
        tokens,
        user,
      };
    } catch (error) {
      console.error('Setup request failed:', error);

      if (error instanceof HttpError) {
        let code: LoginErrorCode = 'unknown';
        if (error.status === 401) {
          code = 'invalidCredentials';
        } else if (error.status === 429) {
          code = 'tooManyAttempts';
        } else if (error.status === 409) {
          code = 'unknown';
        } else if (error.status >= 500) {
          code = 'serverError';
        }
        return {
          success: false,
          message: error.message,
          code,
        };
      }

      return {
        success: false,
        message: 'Network error. Please try again.',
        code: 'networkError',
      };
    }
  }, []);

  const logout = useCallback(async () => {
    const currentToken = accessTokenRef.current ?? getStoredAccessToken();

    try {
      await authFetch<void>(
        AUTH_LOGOUT_ENDPOINT,
        { method: 'POST' },
        currentToken,
      );
    } catch (error) {
      console.error('Logout request failed:', error);
    } finally {
      setUser(null);
      setStatus('unauthenticated');
      accessTokenRef.current = null;
      // Clear stored tokens on logout
      clearAuthCache();
      // Stop WebSocket reconnection + drop the live socket (mirror of the
      // re-arm in login/setup) so a signed-out session stops talking to the
      // backend until the next login.
      if (typeof window !== 'undefined' && (window as unknown as Record<string, unknown>).__websocketPause) {
        ((window as unknown as Record<string, unknown>).__websocketPause as () => void)();
      }
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      user,
      status,
      needsSetup,
      login,
      setup,
      loginWithOnlineToken,
      loginWithAdminCredential,
      logout,
      refresh,
      clearAuthCache,
      getAccessToken,
    }),
    [getAccessToken, login, loginWithAdminCredential, loginWithOnlineToken, logout, ready, refresh, setup, status, user, needsSetup]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
