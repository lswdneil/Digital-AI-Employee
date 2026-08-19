/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * SetupDialogProvider — Global state for the initial setup modal.
 * Uses data-driven API key detection (DeepSeek-GUI pattern):
 * checks if any provider has a non-empty API key instead of a boolean flag.
 */

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from '@/renderer/hooks/context/AuthContext';
import { ipcBridge } from '@/common';
import type { SetupMode } from '@/renderer/pages/setup/InitialSetupDialog';

interface SetupDialogContextValue {
  open: boolean;
  mode: SetupMode;
  openSetup: (mode?: SetupMode) => void;
  closeSetup: () => void;
}

const SetupDialogContext = createContext<SetupDialogContextValue>({
  open: false,
  mode: 'required',
  openSetup: () => {},
  closeSetup: () => {},
});

export const useSetupDialog = () => useContext(SetupDialogContext);

/**
 * Check if any provider has a non-empty API key by listing providers through
 * ipcBridge (httpBridge attaches the JWT and auto-refreshes on 401). This is
 * the canonical check — data-driven, not flag-based.
 */
async function hasConfiguredProvider(): Promise<boolean> {
  try {
    const providers = await ipcBridge.mode.listProviders.invoke();
    return (providers ?? []).some((p) => p.api_key && typeof p.api_key === 'string' && p.api_key.trim().length > 0);
  } catch {
    return false;
  }
}

export const SetupDialogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { status: authStatus } = useAuth();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<SetupMode>('required');

  const openSetup = useCallback((m: SetupMode = 'required') => {
    setMode(m);
    setOpen(true);
  }, []);

  const closeSetup = useCallback(() => {
    setOpen(false);
    setMode('required');
  }, []);

  // Check on mount if setup is needed — data-driven API key check
  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const hasKey = await hasConfiguredProvider();
        if (!cancelled && !hasKey) {
          openSetup('required');
        }
      } catch {
        if (!cancelled) openSetup('required');
      }
    }, 500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [authStatus, openSetup]);

  return (
    <SetupDialogContext.Provider value={{ open, mode, openSetup, closeSetup }}>
      {children}
    </SetupDialogContext.Provider>
  );
};
