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
 * Resolve the Employee1 backend API base URL from window.__backendPort.
 * Electron renderer runs on file:// so relative fetch URLs won't work.
 */
function apiBase(): string {
  try {
    const bp = (typeof window !== 'undefined' && (window as any).__backendPort) || 0;
    return bp ? `http://127.0.0.1:${bp}` : '';
  } catch { return ''; }
}

/**
 * Check if any provider has a non-empty API key by calling GET /api/providers.
 * This is the canonical check — data-driven, not flag-based.
 */
async function hasConfiguredProvider(): Promise<boolean> {
  try {
    const res = await fetch(`${apiBase()}/api/providers`);
    if (!res.ok) return false;
    const body = await res.json();
    const providers = Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : [];
    return providers.some((p: any) => p.api_key && typeof p.api_key === 'string' && p.api_key.trim().length > 0);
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
