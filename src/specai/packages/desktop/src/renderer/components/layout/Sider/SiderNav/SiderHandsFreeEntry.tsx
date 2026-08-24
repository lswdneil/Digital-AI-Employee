/**
 * @license
 * Copyright 2025 SPEC 1# (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Tooltip } from '@arco-design/web-react';
import { Lock, PlayCycle } from '@icon-park/react';
import classNames from 'classnames';
import type { SiderTooltipProps } from '@renderer/utils/ui/siderTooltip';

interface SiderHandsFreeEntryProps {
  isMobile: boolean;
  isActive: boolean;
  collapsed: boolean;
  siderTooltipProps: SiderTooltipProps;
  onClick: () => void;
  /** Feature locked for the current plan — shows a lock badge. */
  locked?: boolean;
}

const SiderHandsFreeEntry: React.FC<SiderHandsFreeEntryProps> = ({
  isMobile,
  isActive,
  collapsed,
  siderTooltipProps,
  onClick,
  locked = false,
}) => {
  const { t } = useTranslation();

  const lockBadge = locked && (
    <span className='collapsed-hidden ml-auto flex items-center text-t-tertiary' style={{ lineHeight: 0 }}>
      <Lock theme='filled' size='12' fill='currentColor' />
    </span>
  );

  if (collapsed) {
    return (
      <Tooltip {...siderTooltipProps} content={t('handsFree.title')} position='right'>
        <div
          className={classNames(
            'w-full h-34px flex items-center justify-center cursor-pointer transition-colors rd-8px text-t-primary',
            isActive ? 'bg-fill-3' : 'hover:bg-fill-3 active:bg-fill-4'
          )}
          onClick={onClick}
        >
          <span className='relative'>
            <PlayCycle
              theme='outline'
              size='20'
              fill='currentColor'
              className='block leading-none shrink-0'
              style={{ lineHeight: 0 }}
            />
            {locked && (
              <span className='absolute -top-4px -right-6px text-t-tertiary' style={{ lineHeight: 0 }}>
                <Lock theme='filled' size='10' fill='currentColor' />
              </span>
            )}
          </span>
        </div>
      </Tooltip>
    );
  }

  return (
    <Tooltip {...siderTooltipProps} content={t('handsFree.title')} position='right'>
      <div
        className={classNames(
          'box-border group h-34px w-full flex items-center justify-start gap-8px pl-10px pr-8px rd-0.5rem cursor-pointer shrink-0 transition-all text-t-primary',
          isMobile && 'sider-action-btn-mobile',
          isActive ? 'bg-fill-3' : 'hover:bg-fill-3 active:bg-fill-4'
        )}
        onClick={onClick}
      >
        <span className='size-22px flex items-center justify-center shrink-0 text-t-primary'>
          <PlayCycle
            theme='outline'
            size='16'
            fill='currentColor'
            className='block leading-none'
            style={{ lineHeight: 0 }}
          />
        </span>
        <span className='collapsed-hidden text-t-primary text-14px font-[500] leading-24px'>
          {t('handsFree.title')}
        </span>
        {lockBadge}
      </div>
    </Tooltip>
  );
};

export default SiderHandsFreeEntry;
