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
} from '@/common/auth';

interface AuthContextValue {
  ready: boolean;
  user: AuthUser | null;
  status: AuthStatus;
  login: (params: LoginParams) => Promise<LoginResult>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  clearAuthCache: () => void;
  getAccessToken: () => string | null;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const isDesktopRuntime = typeof window !== 'undefined' && Boolean(window.electronAPI);

export const AuthProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('checking');
  const [ready, setReady] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const accessTokenRef = useRef<string | null>(getStoredAccessToken());

  const getAccessToken = useCallback((): string | null => {
    return accessTokenRef.current ?? getStoredAccessToken();
  }, []);

  const refresh = useCallback(async () => {
    if (isDesktopRuntime) {
      setStatus('authenticated');
      setUser(null);
      setReady(true);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('checking');

    const currentUser = await fetchCurrentUser(controller.signal);
    if (currentUser) {
      setUser(currentUser);
      accessTokenRef.current = getStoredAccessToken();
      setStatus('authenticated');
    } else {
      setUser(null);
      accessTokenRef.current = null;
      setStatus('unauthenticated');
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
      if (isDesktopRuntime) {
        setReady(true);
        return { success: true };
      }

      // JWT login: POST credentials, receive tokens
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

  const logout = useCallback(async () => {
    if (isDesktopRuntime) {
      setUser(null);
      setStatus('authenticated');
      setReady(true);
      return;
    }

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
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      user,
      status,
      login,
      logout,
      refresh,
      clearAuthCache,
      getAccessToken,
    }),
    [getAccessToken, login, logout, ready, refresh, status, user]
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
