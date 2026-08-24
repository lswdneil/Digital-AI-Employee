/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * FeatureGateRoute — route-level feature gating.
 *
 * When the current session lacks the feature, renders a locked placeholder
 * (instead of the page) with an upgrade CTA that opens the subscription
 * modal. Local developer accounts always pass through.
 */

import { Button } from '@arco-design/web-react';
import { Lock } from '@icon-park/react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { SpecAiGateFeature } from '@/common/specai';
import { useFeatureGate } from '@renderer/hooks/useFeatureGate';
import { useSubscriptionModal } from '@renderer/hooks/context/SubscriptionModalContext';
import styles from './FeatureGateRoute.module.css';

interface FeatureGateRouteProps {
  feature: SpecAiGateFeature;
  children: React.ReactNode;
}

const FeatureGateRoute: React.FC<FeatureGateRouteProps> = ({ feature, children }) => {
  const { t } = useTranslation();
  const gate = useFeatureGate();
  const { openSubscription } = useSubscriptionModal();

  if (gate.isDeveloper || gate.canUse(feature)) {
    return <>{children}</>;
  }

  return (
    <div className={styles.locked}>
      <div className={styles.icon}>
        <Lock theme='filled' size='28' fill='currentColor' />
      </div>
      <div className={styles.title}>{t('subscription.featureLockedTitle')}</div>
      <div className={styles.desc}>
        {t('subscription.featureValue.' + feature, { count: gate.limit(feature) })} —{' '}
        {t('subscription.featureLockedDesc')}
      </div>
      <Button type='primary' className={styles.cta} style={{ borderRadius: 8 }} onClick={() => openSubscription(feature)}>
        {t('subscription.upgrade')}
      </Button>
    </div>
  );
};

export default FeatureGateRoute;
