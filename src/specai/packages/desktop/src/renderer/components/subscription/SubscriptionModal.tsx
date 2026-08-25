/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * SubscriptionModal — spec-ai.cn plans & upgrade dialog.
 *
 * Renders the plan list dynamically from `GET /api/plans` (never hardcoded
 * tiers), highlights the current plan, and walks the upgrade flow:
 * create order → payment-pending notice (payment channels not wired yet,
 * per APP-API.md §4). Local developer accounts see a "full access" note.
 */

import { Button, Message, Skeleton } from '@arco-design/web-react';
import { Close, Crown, Lock } from '@icon-park/react';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import AionModal from '@renderer/components/base/AionModal';
import { SpecAiError, createOrder, fetchPlans } from '@/common/specai';
import type { SpecAiOrderPeriod, SpecAiPlan } from '@/common/specai';
import { useOnlineAuth } from '@renderer/hooks/context/OnlineAuthContext';
import { useOnlineLicenseContext } from '@renderer/hooks/context/OnlineLicenseContext';
import { useFeatureGate } from '@renderer/hooks/useFeatureGate';
import type { SpecAiGateFeature } from '@/common/specai';
import styles from './SubscriptionModal.module.css';

interface SubscriptionModalProps {
  visible: boolean;
  onClose: () => void;
  /** Feature that triggered the modal (shows a lock banner when gated). */
  lockedFeature?: SpecAiGateFeature | null;
}

const FEATURE_KEYS: SpecAiGateFeature[] = [
  'parallelTasks',
  'devices',
  'hardware',
  'handsFree',
  'teamChannels',
  'storage',
  'prioritySupport',
];

function formatCents(cents: number): string {
  const yuan = cents / 100;
  // ¥ symbol, trim trailing zeros (1990 → ¥19.90, 2000 → ¥20)
  return `¥${Number.isInteger(yuan) ? yuan.toString() : yuan.toFixed(2)}`;
}

const SubscriptionModal: React.FC<SubscriptionModalProps> = ({ visible, onClose, lockedFeature }) => {
  const { t } = useTranslation();
  const { token } = useOnlineAuth();
  const gate = useFeatureGate();
  const { devices, deviceLimitReached, maxDevices, removeDevice } = useOnlineLicenseContext();

  const [plans, setPlans] = useState<SpecAiPlan[] | null>(null);
  const [plansLoading, setPlansLoading] = useState(false);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [period, setPeriod] = useState<SpecAiOrderPeriod>('monthly');
  const [creating, setCreating] = useState(false);
  const [pendingOrder, setPendingOrder] = useState<{ orderNo: string; plan: string; amountCents: number } | null>(null);
  const [removingDeviceId, setRemovingDeviceId] = useState<string | null>(null);

  const loadPlans = useCallback(async () => {
    setPlansLoading(true);
    setPlansError(null);
    try {
      const data = await fetchPlans();
      setPlans(data.plans);
    } catch (error) {
      setPlansError(error instanceof SpecAiError ? error.message : t('subscription.plansLoadError'));
      setPlans(null);
    } finally {
      setPlansLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (visible) {
      setPendingOrder(null);
      void loadPlans();
    }
  }, [loadPlans, visible]);

  const handleUpgrade = async (plan: SpecAiPlan) => {
    if (!token) {
      Message.warning(t('login.online.title', { defaultValue: 'Please sign in first' }));
      return;
    }
    if (plan.id.toLowerCase() === gate.plan?.toLowerCase()) return;
    setCreating(true);
    try {
      const result = await createOrder(plan.id, period, token);
      setPendingOrder({
        orderNo: result.order.orderNo,
        plan: result.order.plan,
        amountCents: result.order.amountCents,
      });
    } catch (error) {
      const msg =
        error instanceof SpecAiError
          ? error.detail && typeof error.detail === 'object' && 'message' in (error.detail as object)
            ? String((error.detail as { message: string }).message)
            : error.message
          : t('subscription.createOrderError');
      Message.error(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleRemoveDevice = async (deviceId: string) => {
    setRemovingDeviceId(deviceId);
    try {
      const result = await removeDevice(deviceId);
      if (result.success) {
        Message.success(t('subscription.deviceRemoved'));
      } else {
        Message.error(result.error ?? t('subscription.deviceRemoveError'));
      }
    } finally {
      setRemovingDeviceId(null);
    }
  };

  const currentPlanName = gate.plan ? plans?.find((p) => p.id.toLowerCase() === gate.plan?.toLowerCase()) : null;
  const currentPlanLabel = currentPlanName?.id ?? gate.plan ?? t('subscription.free');

  const featureIncluded = (feature: SpecAiGateFeature): boolean => {
    if (gate.isDeveloper) return true;
    if (feature === 'parallelTasks') return gate.limit('parallelTasks') >= 2;
    if (feature === 'devices') return gate.limit('devices') >= 2;
    if (feature === 'storage') return gate.limit('storage') >= 20;
    return gate.canUse(feature);
  };

  return (
    <AionModal
      visible={visible}
      onCancel={onClose}
      className='subscription-modal'
      style={{ width: 960 }}
      wrapStyle={{ zIndex: 10000 }}
      maskStyle={{ zIndex: 9999 }}
      unmountOnExit={false}
      contentStyle={{
        background: 'var(--dialog-fill-0)',
        padding: 0,
        overflow: 'hidden',
        borderRadius: 16,
      }}
      header={{
        render: () => (
          <div className='flex items-center justify-between border-b-1 border-solid border-2 bg-dialog-fill-0 px-24px py-18px'>
            <h3 className='m-0 flex items-center gap-8px text-16px font-600 text-t-primary'>
              <Crown theme='filled' size='18' fill='var(--primary)' />
              {t('subscription.title')}
            </h3>
            <Button
              type='text'
              icon={<Close size='18' fill='currentColor' className='text-t-secondary' />}
              onClick={onClose}
              className='!h-28px !w-28px !min-w-28px !p-0 !rd-8px hover:!bg-fill-2'
            />
          </div>
        ),
      }}
      footer={null}
    >
      <div className='px-24px py-20px' style={{ maxHeight: 'min(72vh, 640px)', overflowY: 'auto' }}>
        {/* Locked feature banner */}
        {lockedFeature && !gate.isDeveloper && !gate.canUse(lockedFeature) && (
          <div className={styles.lockedBanner}>
            <Lock theme='filled' size='16' fill='currentColor' />
            <div>
              <div className={styles.lockedTitle}>{t('subscription.featureLockedTitle')}</div>
              <div className={styles.lockedDesc}>
                {t('subscription.featureValue.' + lockedFeature, { count: gate.limit(lockedFeature) })}
                {' — '}
                {t('subscription.featureLockedDesc')}
              </div>
            </div>
          </div>
        )}
        {gate.isDeveloper && (
          <div className={styles.developerNote}>{t('subscription.featureLockedDescDeveloper')}</div>
        )}

        {/* Current plan */}
        <div className={styles.currentPlan}>
          <span className={styles.currentPlanLabel}>{t('subscription.currentPlan')}</span>
          <span className={styles.currentPlanBadge}>{currentPlanLabel}</span>
          {gate.isDeveloper && <span className={styles.developerBadge}>{t('subscription.developerBadge')}</span>}
        </div>

        {/* Device management — shows when the device limit is hit so the user
            can free a slot by removing an old device (free plans cap at 1). */}
        {!gate.isDeveloper && devices.length > 0 && (
          <div className={`${styles.deviceBlock} ${deviceLimitReached ? styles.deviceBlockLimit : ''}`}>
            <div className={styles.deviceHeader}>
              <span className={styles.deviceTitle}>
                {t('subscription.registeredDevices', { count: devices.length, max: maxDevices })}
              </span>
              {deviceLimitReached && <span className={styles.deviceLimitBadge}>{t('subscription.deviceLimitHit')}</span>}
            </div>
            {deviceLimitReached && <div className={styles.deviceLimitHint}>{t('subscription.deviceLimitHint', { max: maxDevices })}</div>}
            <ul className={styles.deviceList}>
              {devices.map((d) => (
                <li key={d.deviceId} className={styles.deviceItem}>
                  <span className={styles.deviceName}>{d.name || d.deviceId}</span>
                  <span className={styles.deviceMeta}>{d.deviceId}</span>
                  <Button
                    size='mini'
                    status='danger'
                    loading={removingDeviceId === d.deviceId}
                    disabled={removingDeviceId !== null}
                    onClick={() => void handleRemoveDevice(d.deviceId)}
                    className={styles.deviceRemoveBtn}
                  >
                    {t('subscription.removeDevice')}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Period toggle */}
        <div className={styles.periodToggle}>
          <button
            type='button'
            className={`${styles.periodBtn} ${period === 'monthly' ? styles.periodBtnActive : ''}`}
            onClick={() => setPeriod('monthly')}
          >
            {t('subscription.monthly')}
          </button>
          <button
            type='button'
            className={`${styles.periodBtn} ${period === 'yearly' ? styles.periodBtnActive : ''}`}
            onClick={() => setPeriod('yearly')}
          >
            {t('subscription.yearly')}
          </button>
        </div>

        {/* Plans (dynamic from cloud) */}
        {plansLoading && !plans && (
          <Skeleton style={{ marginTop: 12 }} text={{ rows: 3 }} animation />
        )}
        {plansError && <div className={styles.error}>{plansError}</div>}
        {!plansLoading && plans && plans.length === 0 && <div className={styles.error}>{t('subscription.plansLoadError')}</div>}

        {plans && plans.length > 0 && (
          <div className={styles.plansGrid}>
            {plans.map((plan) => {
              const planId = plan.id.toLowerCase();
              const isCurrent = planId === gate.plan?.toLowerCase();
              const priceCents = period === 'monthly' ? plan.monthlyCents : plan.yearlyCents;
              return (
                <div
                  key={plan.id}
                  className={`${styles.planCard} ${isCurrent ? styles.planCardCurrent : ''} ${
                    planId === 'pro' || planId.includes('max') ? styles.planCardFeatured : ''
                  }`}
                >
                  <div className={styles.planName}>{plan.id}</div>
                  <div className={styles.planPrice}>
                    {formatCents(priceCents)}
                    <span className={styles.planPricePeriod}>
                      {period === 'monthly' ? t('subscription.perMonth') : t('subscription.perYear')}
                    </span>
                  </div>
                  <div className={styles.planFeaturesTitle}>{t('subscription.planFeatures')}</div>
                  <ul className={styles.planFeatures}>
                    {FEATURE_KEYS.map((f) => {
                      const included = isCurrent ? featureIncluded(f) : planId !== 'free';
                      return (
                        <li key={f} className={included ? styles.featureIncluded : styles.featureMissing}>
                          <span className={styles.featureDot} />
                          {t('subscription.featureName.' + f)}
                        </li>
                      );
                    })}
                  </ul>
                  <Button
                    type={isCurrent ? 'secondary' : 'primary'}
                    disabled={isCurrent || gate.isDeveloper}
                    loading={creating}
                    onClick={() => handleUpgrade(plan)}
                    className='w-full'
                    style={{ borderRadius: 8 }}
                  >
                    {isCurrent ? t('subscription.currentBadge') : t('subscription.upgrade')}
                  </Button>
                </div>
              );
            })}
          </div>
        )}

        {/* Payment-pending notice */}
        {pendingOrder && (
          <div className={styles.pending}>
            <div className={styles.pendingTitle}>
              {t('subscription.paymentPendingTitle')} — {pendingOrder.plan} · {formatCents(pendingOrder.amountCents)}
            </div>
            <div className={styles.pendingDesc}>{t('subscription.paymentPending')}</div>
            <div className={styles.pendingOrderNo}>
              {t('subscription.orderNo')}: {pendingOrder.orderNo}
            </div>
          </div>
        )}
      </div>
    </AionModal>
  );
};

export default SubscriptionModal;
