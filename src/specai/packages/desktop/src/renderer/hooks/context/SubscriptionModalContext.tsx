/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * SubscriptionModalContext — lets any component (sider entries, route guards,
 * settings) open the spec-ai.cn subscription/upgrade modal, optionally
 * anchored to a locked feature so the modal shows the right banner.
 */

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { SpecAiGateFeature } from '@/common/specai';
import SubscriptionModal from '@renderer/components/subscription/SubscriptionModal';

interface SubscriptionModalContextValue {
  openSubscription: (lockedFeature?: SpecAiGateFeature | null) => void;
  closeSubscription: () => void;
}

const SubscriptionModalContext = createContext<SubscriptionModalContextValue | undefined>(undefined);

export const SubscriptionModalProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [visible, setVisible] = useState(false);
  const [lockedFeature, setLockedFeature] = useState<SpecAiGateFeature | null>(null);

  const openSubscription = useCallback((feature?: SpecAiGateFeature | null) => {
    setLockedFeature(feature ?? null);
    setVisible(true);
  }, []);

  const closeSubscription = useCallback(() => {
    setVisible(false);
  }, []);

  const value = useMemo(
    () => ({ openSubscription, closeSubscription }),
    [closeSubscription, openSubscription]
  );

  return (
    <SubscriptionModalContext.Provider value={value}>
      {children}
      <SubscriptionModal visible={visible} onClose={closeSubscription} lockedFeature={lockedFeature} />
    </SubscriptionModalContext.Provider>
  );
};

export function useSubscriptionModal(): SubscriptionModalContextValue {
  const context = useContext(SubscriptionModalContext);
  if (!context) {
    throw new Error('useSubscriptionModal must be used within a SubscriptionModalProvider');
  }
  return context;
}

export default SubscriptionModalProvider;
