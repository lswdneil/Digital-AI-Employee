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
import { SpecAiError, fetchMe, login as specAiLogin, register as specAiRegister, registerDevice } from '@/common/specai';
import type { SpecAiErrorCode, SpecAiLoginParams, SpecAiRegisterParams, SpecAiUser } from '@/common/specai';
import { configService } from '@/common/config/configService';
import { ipcBridge } from '@/common';

/** deviceId 的模块级缓存（避免每次注册/登录重复计算 MAC）。 */
let _deviceIdCache: string | null | undefined;

async function resolveDeviceId(): Promise<string | null> {
  if (_deviceIdCache !== undefined) return _deviceIdCache;
  try {
    await configService.whenReady();
    const existing = configService.get('deviceId');
    if (typeof existing === 'string' && existing.length > 0) {
      _deviceIdCache = existing;
      return existing;
    }
    const mac = await ipcBridge.device.getOnlineMac.invoke();
    if (!mac) return null;
    const data = new TextEncoder().encode(`${mac}:specai-employee-1-device-v1`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const raw = hex.slice(0, 16).toUpperCase();
    const deviceId = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
    try {
      await configService.set('deviceId', deviceId);
    } catch {
      // best-effort persistence
    }
    _deviceIdCache = deviceId;
    return deviceId;
  } catch {
    return null;
  }
}

/**
 * 注册/登录成功后补设备注册（fire-and-forget，不阻塞主流程）。
 * BUG-002 根因修复：设备注册不再依赖主界面挂载后的 effect，
 * 而是注册/登录成功即发起——即使跳转失败，设备也已注册。
 */
function registerDeviceBestEffort(token: string): void {
  void resolveDeviceId()
    .then((deviceId) => {
      if (!deviceId || !token) return;
      return registerDevice(deviceId, 'PC', token);
    })
    .catch((error) => {
      console.warn('[device] 设备注册失败（不阻塞登录）', error);
    });
}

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
      // BUG-002 fix: fire-and-forget device registration right after login.
      registerDeviceBestEffort(result.token);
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
      // BUG-002 fix: fire-and-forget device registration right after register.
      registerDeviceBestEffort(result.token);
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
