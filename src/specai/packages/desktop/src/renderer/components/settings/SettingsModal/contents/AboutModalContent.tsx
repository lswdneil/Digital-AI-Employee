/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Divider, Typography, Button, Message } from '@arco-design/web-react';
import { Copy, Github, Right } from '@icon-park/react';
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import { useSettingsViewMode } from '../settingsViewContext';
import { useDeviceId } from '@/renderer/hooks/system/useDeviceId';
import { openExternalUrl } from '@/renderer/utils/platform';

import FeedbackReportModal from './FeedbackReportModal';
import HelpDocModal from './HelpDocModal';
import ChangelogModal from './ChangelogModal';
import ContactModal from './ContactModal';

// __APP_VERSION__ is injected by electron.vite.config.ts `define:` from the
// repo-root package.json. The previous `import packageJson from
// '../../../../../../package.json'` resolved to packages/desktop/package.json
// which is a workspace placeholder permanently pinned at "0.0.0".
declare const __APP_VERSION__: string;
declare const __BUILD_DATE__: string;
declare const __PI_SDK_VERSION__: string;
declare const __PI_MULTI_AGENT_VERSION__: string;
type LinkItem =
  | { title: string; url: string; icon: React.ReactNode; onClick?: never }
  | { title: string; onClick: () => void; icon: React.ReactNode; url?: never };

const AboutModalContent: React.FC = () => {
  const { t } = useTranslation();
  const viewMode = useSettingsViewMode();
  const isPageMode = viewMode === 'page';
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showChangelogModal, setShowChangelogModal] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const [message, messageContext] = Message.useMessage();
  const { deviceId, loading } = useDeviceId();
  const GITHUB_URL = 'https://github.com/lswdneil/Digital-AI-Employee';
  const OFFICIAL_WEBSITE_URL = 'https://www.spec-ai.cn';
  // 外链统一走外部浏览器（shell.openExternal），避免在应用内窗口加载外站（安全 + 一致）。
  const openGitHub = () => void openExternalUrl(GITHUB_URL);
  const openOfficialWebsite = () => void openExternalUrl(OFFICIAL_WEBSITE_URL);

  const handleCopyDeviceId = useCallback(() => {
    if (!deviceId) return;
    void navigator.clipboard
      ?.writeText(deviceId)
      .then(() => message.success?.(t('settings.deviceIdCopied', { defaultValue: 'Copied' })))
      .catch(() => message.error?.(t('common.failed', { defaultValue: 'Failed' })));
  }, [deviceId, message, t]);
 
  const linkItems: LinkItem[] = [
    {
      title: t('settings.helpDocumentation'),
      onClick: () => setShowHelpModal(true),
      icon: <Right theme='outline' size='16' />,
    },
    {
      title: t('settings.updateLog'),
      onClick: () => setShowChangelogModal(true),
      icon: <Right theme='outline' size='16' />,
    },
    {
      title: t('settings.bugReport'),
      onClick: () => setShowFeedbackModal(true),
      icon: <Right theme='outline' size='16' />,
    },
    {
      title: t('settings.contactUs', { defaultValue: '联系我们' }),
      onClick: () => setShowContactModal(true),
      icon: <Right theme='outline' size='16' />,
    },
    {
      title: t('settings.officialWebsite'),
      onClick: openOfficialWebsite,
      icon: <Right theme='outline' size='16' />,
    },
  ];

  return (
    <div className='flex flex-col h-full w-full'>
      {/* Content Area */}
      <div
        className={classNames(
          'flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-24px',
          isPageMode && 'px-0 overflow-visible'
        )}
      >
        <div className='flex flex-col max-w-500px mx-auto'>
          {/* App Info Section */}
          <div className='flex flex-col items-center pb-24px'>
            <Typography.Title heading={3} className='text-24px font-bold text-t-primary mb-8px'>
              SPEC.AI
            </Typography.Title>
            <Typography.Text className='text-14px text-t-secondary mb-12px text-center'>
              {t('settings.appDescription')}
            </Typography.Text>
            <div className='flex items-center justify-center gap-8px mb-16px'>
              <span className='px-10px py-4px rd-6px text-13px bg-fill-2 text-t-primary font-500'>
                {t('settings.versionBadge', { defaultValue: 'SPEC 1# 数字员工 v{{version}}', version: __APP_VERSION__ })}
              </span>
              <div className='text-t-primary p-4px cursor-pointer hover:text-primary-6 transition-colors' onClick={openGitHub} title={GITHUB_URL}>
                <Github theme='outline' size='20' />
              </div>
            </div>
            <div className='text-12px text-t-secondary text-center mb-8px'>
              {t('settings.companyName', { defaultValue: '玄同未来（上海）人工智能（内部测试）' })}
            </div>
            <div className='text-11px text-t-tertiary text-center mb-4px'>
              Build {__BUILD_DATE__}
            </div>
            <div className='text-11px text-t-tertiary text-center mb-16px'>
              Pi SDK {__PI_SDK_VERSION__} | Multi-Agent {__PI_MULTI_AGENT_VERSION__}
            </div>
            {/* Device ID — tied to the online physical NIC MAC (hashed), used by
                the future cloud device-count dashboard. */}
            <div className='flex items-center justify-center gap-8px mb-16px'>
              <span className='text-11px text-t-tertiary'>{t('settings.deviceId', { defaultValue: 'Device ID' })}</span>
              {loading ? (
                <span className='text-11px text-t-tertiary'>...</span>
              ) : deviceId ? (
                <>
                  <span className='text-11px font-mono text-t-primary select-all'>{deviceId}</span>
                  <button
                    type='button'
                    onClick={handleCopyDeviceId}
                    aria-label={t('common.copy', { defaultValue: 'Copy' })}
                    title={t('common.copy', { defaultValue: 'Copy' })}
                    className='p-2px cursor-pointer border-none bg-transparent text-t-tertiary hover:text-primary-6 transition-colors'
                  >
                    <Copy theme='outline' size='13' />
                  </button>
                </>
              ) : (
                <span className='text-11px text-t-tertiary'>{t('settings.deviceIdUnavailable', { defaultValue: 'Unavailable' })}</span>
              )}
            </div>
            <div className='flex flex-col items-center gap-12px w-full max-w-300px bg-fill-2 p-16px rounded-lg'>
              <Button
                type='primary'
                long
                onClick={() =>
                  window.dispatchEvent(new CustomEvent('specai-open-update-modal', { detail: { source: 'about' } }))
                }
              >
                {t('settings.checkForUpdates')}
              </Button>
            </div>

          {/* Divider */}
          <Divider className='my-16px' />

          {/* Links Section */}
          <div className='flex flex-col gap-4px pt-8px'>
            {linkItems.map((item, index) => (
              <div
                key={index}
                className='flex items-center justify-between px-16px py-12px rd-8px hover:bg-fill-2 transition-all cursor-pointer group'
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  item.onClick?.();
                }}
              >
                <Typography.Text className='text-14px text-t-primary'>{item.title}</Typography.Text>
                <div className='text-t-secondary group-hover:text-t-primary transition-colors'>{item.icon}</div>
              </div>
            ))}
          </div>
          </div>
        </div>
      </div>
      <FeedbackReportModal visible={showFeedbackModal} onCancel={() => setShowFeedbackModal(false)} />
      <HelpDocModal visible={showHelpModal} onCancel={() => setShowHelpModal(false)} />
      <ChangelogModal visible={showChangelogModal} onCancel={() => setShowChangelogModal(false)} />
      <ContactModal visible={showContactModal} onCancel={() => setShowContactModal(false)} />
    </div>
  );
};
export default AboutModalContent;
