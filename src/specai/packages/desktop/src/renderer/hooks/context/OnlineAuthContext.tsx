/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Online (spec-ai.cn) account auth context.
 *
 * Separate from the local AuthContext: the online account is the regular
 * user identity (email/phone + verification code); the local account is
 * reserved for developers/admins only.
 *
 * Token + cached profile are persisted via common/specai/storage
 * (safeStorage on desktop, localStorage on WebUI).
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  clearStoredOnlineToken,
  getStoredOnlineToken,
  storeOnlineToken,
  storeOnlineUser,
} from '@/common/specai/storage';
import { SpecAiError, fetchMe, login as specAiLogin, register as specAiRegister } from '@/common/specai';
import type { SpecAiErrorCode, SpecAiLoginParams, SpecAiRegisterParams, SpecAiUser } from '@/common/specai';

export type OnlineAuthStatus = 'checking' | 'authenticated' | 'unauthenticated';

export type OnlineAuthResult =
  | { success: true; user: SpecAiUser }
  | { success: false; code: SpecAiErrorCode; message: string };

interface OnlineAuthContextValue {
  ready: boolean;
  user: SpecAiUser | null;
  token: string | null;
  status: OnlineAuthStatus;
  onlineLogin: (params: SpecAiLoginParams) => Promise<OnlineAuthResult>;
  onlineRegister: (params: SpecAiRegisterParams) => Promise<OnlineAuthResult>;
  onlineLogout: () => Promise<void>;
  /** Validate the persisted token on startup; 401 clears it. */
  refreshOnlineSession: () => Promise<void>;
}

const OnlineAuthContext = createContext<OnlineAuthContextValue | undefined>(undefined);

function toAuthResult(error: unknown): { success: false; code: SpecAiErrorCode; message: string } {
  if (error instanceof SpecAiError) {
    return { success: false, code: error.code, message: error.message };
  }
  return { success: false, code: 'unknown', message: 'network_error' };
}

async function applyOnlineSession(token: string, user: SpecAiUser): Promise<void> {
  await storeOnlineToken(token);
  await storeOnlineUser(user);
}

export const OnlineAuthProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [user, setUser] = useState<SpecAiUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<OnlineAuthStatus>('checking');
  const [ready, setReady] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const refreshOnlineSession = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const storedToken = await getStoredOnlineToken();
    if (!storedToken) {
      setUser(null);
      setToken(null);
      setStatus('unauthenticated');
      setReady(true);
      return;
    }

    try {
      const me = await fetchMe(storedToken, controller.signal);
      setUser(me);
      setToken(storedToken);
      await storeOnlineUser(me);
      setStatus('authenticated');
    } catch (error) {
      // 401 → token expired/revoked; network errors keep the cached user but
      // mark unauthenticated so the login page can offer re-auth.
      if (error instanceof SpecAiError && error.status === 401) {
        await clearStoredOnlineToken();
        setUser(null);
        setToken(null);
      }
      setStatus('unauthenticated');
    }
    setReady(true);
  }, []);

  useEffect(() => {
    void refreshOnlineSession();
    return () => {
      abortRef.current?.abort();
    };
  }, [refreshOnlineSession]);

  const onlineLogin = useCallback(async (params: SpecAiLoginParams): Promise<OnlineAuthResult> => {
    try {
      const result = await specAiLogin(params);
      await applyOnlineSession(result.token, result.user);
      setUser(result.user);
      setToken(result.token);
      setStatus('authenticated');
      setReady(true);
      return { success: true, user: result.user };
    } catch (error) {
      return toAuthResult(error);
    }
  }, []);

  const onlineRegister = useCallback(async (params: SpecAiRegisterParams): Promise<OnlineAuthResult> => {
    try {
      const result = await specAiRegister(params);
      await applyOnlineSession(result.token, result.user);
      setUser(result.user);
      setToken(result.token);
      setStatus('authenticated');
      setReady(true);
      return { success: true, user: result.user };
    } catch (error) {
      return toAuthResult(error);
    }
  }, []);

  const onlineLogout = useCallback(async () => {
    await clearStoredOnlineToken();
    setUser(null);
    setToken(null);
    setStatus('unauthenticated');
  }, []);

  const value = useMemo<OnlineAuthContextValue>(
    () => ({
      ready,
      user,
      token,
      status,
      onlineLogin,
      onlineRegister,
      onlineLogout,
      refreshOnlineSession,
    }),
    [onlineLogin, onlineLogout, onlineRegister, ready, refreshOnlineSession, status, token, user]
  );

  return <OnlineAuthContext.Provider value={value}>{children}</OnlineAuthContext.Provider>;
};

export function useOnlineAuth(): OnlineAuthContextValue {
  const context = useContext(OnlineAuthContext);
  if (!context) {
    throw new Error('useOnlineAuth must be used within an OnlineAuthProvider');
  }
  return context;
}
