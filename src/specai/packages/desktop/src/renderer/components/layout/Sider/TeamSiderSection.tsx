/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * Team sidebar section — matches Team/Channel section pattern.
 * The feature is under development: the section shows a brand-colored lock
 * badge and clicking it shows a "开发中 · 敬请期待" message instead of
 * expanding or navigating. (The underlying team APIs stay intact; this lock
 * is lifted by restoring the original expanded list + interactions.)
 */

import { Lock } from '@icon-park/react';
import { Message, Tooltip } from '@arco-design/web-react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { cleanupSiderTooltips } from '@renderer/utils/ui/siderTooltip';
import { blurActiveElement } from '@renderer/utils/ui/focus';

interface TeamSiderSectionProps {
  collapsed: boolean;
  pathname: string;
  siderTooltipProps: Record<string, unknown>;
  onSessionClick?: () => void;
}

const TeamSiderSection: React.FC<TeamSiderSectionProps> = ({
  collapsed,
  pathname: _pathname,
  siderTooltipProps: _siderTooltipProps,
  onSessionClick,
}) => {
  const { t } = useTranslation();

  /** Locked entry — clicking shows the coming-soon message. */
  const handleClick = () => {
    cleanupSiderTooltips();
    blurActiveElement();
    if (onSessionClick) onSessionClick();
    Message.info(t('sider.featureComingSoon', { defaultValue: '开发中 · 敬请期待' }));
  };

  if (collapsed) return null;

  return (
    <div className='shrink-0 flex flex-col gap-2px'>
      <Tooltip content={t('sider.featureLocked', { defaultValue: '开发中 · 待解锁' })} position='top'>
        <div
          className='group/label sider-section-label flex items-center px-12px h-28px select-none cursor-pointer mt-8px'
          onClick={handleClick}
          data-testid='team-section-toggle'
        >
          <span className='text-14px text-t-tertiary sider-section-title group-hover/label:text-t-primary transition-colors font-[500] leading-none'>
            {t('team.sider.title')}
          </span>
          <span className='ml-6px flex items-center text-brand' style={{ lineHeight: 0 }}>
            <Lock theme='filled' size='12' fill='currentColor' />
          </span>
        </div>
      </Tooltip>
    </div>
  );
};

export default TeamSiderSection;
