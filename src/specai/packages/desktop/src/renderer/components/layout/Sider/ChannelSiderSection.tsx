/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 通讯 (Channels) sidebar section — matches TeamSiderSection pattern exactly.
 * Shows a section header with expand/collapse chevron.
 * When expanded, lists channel sub-items (飞书, 企业微信, Telegram, etc.)
 * that navigate to the /channels page.
 */

import { Communication, Right } from '@icon-park/react';
import { Tooltip } from '@arco-design/web-react';
import classNames from 'classnames';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { cleanupSiderTooltips } from '@renderer/utils/ui/siderTooltip';
import { blurActiveElement } from '@renderer/utils/ui/focus';
import SiderItem from './SiderItem';
import ChannelLarkLogo from '@/renderer/assets/channel-logos/lark.svg';
import ChannelWecomLogo from '@/renderer/assets/channel-logos/wecom.svg';
import ChannelTelegramLogo from '@/renderer/assets/channel-logos/telegram.svg';
import ChannelWeixinLogo from '@/renderer/assets/channel-logos/weixin.svg';
import ChannelDingTalkLogo from '@/renderer/assets/channel-logos/dingtalk.svg';

type SiderTooltipProps = React.ComponentProps<typeof Tooltip>;

interface ChannelSiderSectionProps {
  collapsed: boolean;
  pathname: string;
  siderTooltipProps: Partial<SiderTooltipProps>;
  onSessionClick?: () => void;
}

const CHANNEL_ITEMS: Array<{ id: string; logo: string; tKey: string }> = [
  { id: 'lark', logo: ChannelLarkLogo, tKey: 'channels.sider.lark' },
  { id: 'wecom', logo: ChannelWecomLogo, tKey: 'channels.sider.wecom' },
  { id: 'telegram', logo: ChannelTelegramLogo, tKey: 'channels.sider.telegram' },
  { id: 'weixin', logo: ChannelWeixinLogo, tKey: 'channels.sider.weixin' },
  { id: 'dingtalk', logo: ChannelDingTalkLogo, tKey: 'channels.sider.dingtalk' },
];

const ChannelSiderSection: React.FC<ChannelSiderSectionProps> = ({
  collapsed,
  pathname,
  siderTooltipProps,
  onSessionClick,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState<boolean>(() => localStorage.getItem('channel-section-expanded') === 'true');
  useEffect(() => {
    localStorage.setItem('channel-section-expanded', String(expanded));
  }, [expanded]);

  const handleChannelClick = (channelId: string) => {
    cleanupSiderTooltips();
    blurActiveElement();
    Promise.resolve(navigate('/channels/' + channelId)).catch(console.error);
    if (onSessionClick) onSessionClick();
  };

  if (collapsed) {
    return (
      <Tooltip {...siderTooltipProps} content={t('channels.sider.title')} position='right'>
        <div
          className='w-full h-40px flex items-center justify-center cursor-pointer transition-colors rd-8px hover:bg-fill-3 active:bg-fill-4'
          onClick={() => {
            setExpanded((v) => !v);
            handleChannelClick('');
          }}
        >
          <Communication
            theme='outline'
            size='16'
            fill='currentColor'
            style={{ lineHeight: 0 }}
          />
        </div>
      </Tooltip>
    );
  }

  return (
    <div className='shrink-0 flex flex-col gap-2px'>
      <div
        className='group/label sider-section-label flex items-center px-12px h-28px select-none cursor-pointer mt-8px'
        data-testid='channel-section-toggle'
        onClick={() => setExpanded((v) => !v)}
      >
        <span className='text-14px text-t-tertiary sider-section-title group-hover/label:text-t-primary transition-colors font-[500] leading-none'>
          {t('channels.sider.title')}
        </span>
        <span className='ml-2px flex items-center justify-center opacity-0 group-hover/label:opacity-100 transition-opacity text-t-tertiary shrink-0'>
          <Right
            theme='outline'
            size={12}
            className={classNames('transition-transform duration-150', { 'rotate-90': expanded })}
          />
        </span>
      </div>
      {expanded &&
        CHANNEL_ITEMS.map((channel) => (
          <SiderItem
            key={channel.id}
            icon={
              <img
                src={channel.logo}
                alt={channel.id}
                className='block w-16px h-16px object-contain'
                style={{ lineHeight: 0 }}
              />
            }
            name={t(channel.tKey)}
            selected={pathname === '/channels/' + channel.id || (pathname === '/channels' && channel.id === 'lark')}
            onClick={() => handleChannelClick(channel.id)}
          />
        ))}
    </div>
  );
};

export default ChannelSiderSection;
