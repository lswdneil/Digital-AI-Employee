/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * OnlineLicenseContext — single source of truth for the spec-ai.cn license
 * sync. Layout previously called useOnlineLicense directly; consumers like
 * useFeatureGate now read the same instance through context so register-device
 * + license/check fire exactly once per online session.
 */

import React, { createContext, useContext, useMemo } from 'react';
import { useOnlineAuth } from './OnlineAuthContext';
import { useOnlineLicense } from '../useOnlineLicense';
import type { OnlineLicenseState } from '../useOnlineLicense';

const OnlineLicenseContext = createContext<OnlineLicenseState | null>(null);

export const OnlineLicenseProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const { token } = useOnlineAuth();
  const state = useOnlineLicense(token);
  const value = useMemo(() => state, [state]);
  return <OnlineLicenseContext.Provider value={value}>{children}</OnlineLicenseContext.Provider>;
};

export function useOnlineLicenseContext(): OnlineLicenseState {
  const context = useContext(OnlineLicenseContext);
  if (!context) {
    throw new Error('useOnlineLicenseContext must be used within an OnlineLicenseProvider');
  }
  return context;
}

export default OnlineLicenseProvider;
