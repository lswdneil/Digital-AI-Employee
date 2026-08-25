/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * 邮箱 (Email) sidebar section — matches Team/Channel section pattern.
 */

import { Right, Plus } from '@icon-park/react';
import classNames from 'classnames';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Tooltip } from '@arco-design/web-react';
import SiderItem from './SiderItem';
import { cleanupSiderTooltips } from '@renderer/utils/ui/siderTooltip';
import { blurActiveElement } from '@renderer/utils/ui/focus';

interface EmailSiderSectionProps {
  collapsed: boolean;
  pathname: string;
  siderTooltipProps: Record<string, unknown>;
  onSessionClick?: () => void;
}

const EmailSiderSection: React.FC<EmailSiderSectionProps> = ({
  collapsed,
  pathname,
  onSessionClick,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(() => localStorage.getItem('email-section-expanded') === 'true');

  useEffect(() => {
    localStorage.setItem('email-section-expanded', String(expanded));
  }, [expanded]);

  const handleEmailClick = (path: string) => {
    localStorage.setItem('email-section-expanded', 'true');
    cleanupSiderTooltips();
    blurActiveElement();
    Promise.resolve(navigate(path)).catch(console.error);
    if (onSessionClick) onSessionClick();
  };

  if (collapsed) return null;

  return (
    <div className='shrink-0 flex flex-col gap-2px'>
      <div
        className='group/label sider-section-label flex items-center px-12px h-28px select-none cursor-pointer mt-8px'
        onClick={() => setExpanded((v) => !v)}
      >
        <span className='text-14px text-t-tertiary sider-section-title group-hover/label:text-t-primary transition-colors font-[500] leading-none'>
          {t('sider.email', { defaultValue: '邮箱' })}
        </span>
        <span className='ml-2px flex items-center justify-center opacity-0 group-hover/label:opacity-100 transition-opacity text-t-tertiary shrink-0'>
          <Right theme='outline' size={12} className={classNames('transition-transform duration-150', { 'rotate-90': expanded })} />
        </span>
        <Tooltip content={t('sider.emailSetup', { defaultValue: '新建邮箱' })} position='top'>
          <div
            className='ml-auto -mr-4px size-20px rd-4px flex items-center justify-center hover:bg-fill-4 transition-all shrink-0 cursor-pointer text-t-secondary hover:text-t-primary'
            onClick={(e) => { e.stopPropagation(); handleEmailClick('/email/setup'); }}
          >
            <Plus theme='outline' size='14' fill='currentColor' className='block leading-none' style={{lineHeight:0}} />
          </div>
        </Tooltip>
      </div>
      {expanded && (
        <>
          <SiderItem
            icon={null}
            name={t('sider.emailTasks', { defaultValue: '事务' })}
            selected={pathname === '/email/inbox' || pathname === '/email/inbox'}
            onClick={() => handleEmailClick('/email/inbox')}
          />
          <SiderItem
            icon={null}
            name={t('sider.emailChat', { defaultValue: '邮件对话' })}
            selected={pathname === '/email/chat'}
            onClick={() => handleEmailClick('/email/chat')}
          />
          <SiderItem
            icon={null}
            name={t('sider.emailReview', { defaultValue: '回顾' })}
            selected={pathname === '/email/review'}
            onClick={() => handleEmailClick('/email/review')}
          />
        </>
      )}
    </div>
  );
};

export default EmailSiderSection;
