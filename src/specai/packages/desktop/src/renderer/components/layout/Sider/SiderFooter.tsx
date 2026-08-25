/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AuthUser } from '@/common/auth';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dropdown, Menu } from '@arco-design/web-react';
import { Crown, Logout, More, SettingTwo, User } from '@icon-park/react';
import classNames from 'classnames';
import { useFeatureGate } from '@renderer/hooks/useFeatureGate';
import { useSubscriptionModal } from '@renderer/hooks/context/SubscriptionModalContext';
import { useOnlineAuth } from '@renderer/hooks/context/OnlineAuthContext';
import AccountManageModal from '@renderer/components/subscription/AccountManageModal';

interface SiderFooterProps {
  isMobile: boolean;
  collapsed?: boolean;
  onSettingsClick: () => void;
  showLogout?: boolean;
  onLogoutClick?: () => void;
  /** Signed-in user — when present, the footer shows the openwork-style account seat. */
  user?: AuthUser | null;
}

/** 账户名首字母（openwork accountInitials）：按空白/分隔符取前两段首字母。 */
const accountInitials = (name: string): string => {
  const parts = name.trim().split(/[\s@._-]+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

const SiderFooter: React.FC<SiderFooterProps> = ({
  isMobile,
  collapsed = false,
  onSettingsClick,
  showLogout = false,
  onLogoutClick,
  user,
}) => {
  const { t } = useTranslation();
  const gate = useFeatureGate();
  const { openSubscription } = useSubscriptionModal();
  const { token: onlineToken } = useOnlineAuth();
  const [accountManageVisible, setAccountManageVisible] = useState(false);

  // openwork-style account seat: full-width trigger (initials avatar + name +
  // more icon) that opens an upward dropdown with settings, subscription,
  // account management and logout actions.
  const renderAccountSeat = () => {
    if (!showLogout || !onLogoutClick) return null;
    const displayName = user?.username || t('settings.account', { defaultValue: 'Account' });
    const planLabel = gate.isDeveloper
      ? t('subscription.developerBadge', { defaultValue: 'Developer' })
      : (gate.plan ?? t('subscription.free', { defaultValue: 'Free' }));
    return (
      <Dropdown
        position='tl'
        trigger='click'
        droplist={
          <Menu className='sider-account-menu' style={{ minWidth: 180 }}>
            <Menu.Item key='account-info' disabled className='sider-account-menu__info'>
              <div className='flex items-center gap-8px'>
                <span className='sider-account-menu__avatar'>{accountInitials(displayName)}</span>
                <span className='min-w-0 truncate text-13px font-medium'>{displayName}</span>
              </div>
            </Menu.Item>
            <Menu.Item
              key='settings'
              data-testid='sider-settings-item'
              className='sider-account-menu__settings'
              onClick={onSettingsClick}
            >
              <span className='flex items-center gap-8px'>
                <SettingTwo theme='outline' size='14' fill='currentColor' className='shrink-0' />
                {t('common.settings')}
              </span>
            </Menu.Item>
            <Menu.Item
              key='subscription'
              data-testid='sider-subscription-item'
              className='sider-account-menu__subscription'
              onClick={() => openSubscription()}
            >
              <span className='flex items-center gap-8px'>
                <Crown theme='outline' size='14' fill='currentColor' className='shrink-0' />
                {t('subscription.openSubscription')}
              </span>
            </Menu.Item>
            {onlineToken && (
              <Menu.Item
                key='account-manage'
                data-testid='sider-account-manage-item'
                className='sider-account-menu__manage'
                onClick={() => setAccountManageVisible(true)}
              >
                <span className='flex items-center gap-8px'>
                  <User theme='outline' size='14' fill='currentColor' className='shrink-0' />
                  {t('accountManage.title')}
                </span>
              </Menu.Item>
            )}
            <Menu.Item
              key='logout'
              data-testid='sider-logout-item'
              className='sider-account-menu__logout'
              onClick={onLogoutClick}
            >
              <span className='flex items-center gap-8px'>
                <Logout theme='outline' size='14' fill='currentColor' className='shrink-0' />
                {t('settings.googleLogout')}
              </span>
            </Menu.Item>
          </Menu>
        }
      >
        <button
          type='button'
          data-testid='sider-account-seat'
          aria-haspopup='menu'
          aria-label={t('settings.accountMenu', { defaultValue: 'Account and status' })}
          className={classNames(
            'group h-40px flex items-center rd-0.5rem cursor-pointer transition-colors',
            collapsed ? 'w-full justify-center' : 'w-full justify-start gap-10px pl-10px pr-8px',
            'hover:bg-fill-3 active:bg-fill-4',
            'border-none bg-transparent text-left',
            isMobile && 'sider-footer-btn-mobile'
          )}
        >
          <span className='size-24px shrink-0 flex items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-[10px] font-semibold text-[var(--primary)]'>
            {accountInitials(displayName)}
          </span>
          <span className='collapsed-hidden min-w-0 flex-1 flex flex-col'>
            <span className='truncate text-12px font-medium leading-16px text-t-primary'>{displayName}</span>
            <span className='truncate text-10px leading-14px text-t-tertiary'>
              {t('settings.signedIn', { defaultValue: '已登录' })} · {planLabel}
            </span>
          </span>
          <span className='collapsed-hidden shrink-0 text-t-tertiary' style={{ lineHeight: 0 }}>
            <More theme='outline' size='14' fill='currentColor' />
          </span>
        </button>
      </Dropdown>
    );
  };

  return (
    <div className='shrink-0 sider-footer mt-auto pt-8px pb-8px border-t border-solid border-[var(--color-border-2)] border-l-0 border-r-0 border-b-0'>
      {/* openwork-style account seat with settings/subscription/logout menu */}
      {renderAccountSeat()}
      <AccountManageModal visible={accountManageVisible} onClose={() => setAccountManageVisible(false)} />
    </div>
  );
};

export default SiderFooter;
