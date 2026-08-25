/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * Multi-Agent sidebar section — matches Team/Channel section pattern.
 * The feature is under development: the section shows a lock badge and its
 * entries are not navigable yet.
 */

import { Lock, Right } from '@icon-park/react';
import SiderItem from './SiderItem';
import classNames from 'classnames';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Tooltip } from '@arco-design/web-react';
import { cleanupSiderTooltips } from '@renderer/utils/ui/siderTooltip';
import { blurActiveElement } from '@renderer/utils/ui/focus';

interface MultiAgentSiderSectionProps {
  collapsed: boolean;
  pathname: string;
  siderTooltipProps: Record<string, unknown>;
  onSessionClick?: () => void;
}

const MultiAgentSiderSection: React.FC<MultiAgentSiderSectionProps> = ({
  collapsed,
  pathname,
  onSessionClick,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(() => localStorage.getItem('multiagent-section-expanded') === 'true');

  useEffect(() => {
    localStorage.setItem('multiagent-section-expanded', String(expanded));
  }, [expanded]);

  const handleAgentClick = (path: string) => {
    // Under development — keep the lock; the entry does not navigate yet.
    localStorage.setItem('multiagent-section-expanded', 'true');
    cleanupSiderTooltips();
    blurActiveElement();
    if (onSessionClick) onSessionClick();
    Promise.resolve(navigate(path)).catch(console.error);
  };

  if (collapsed) return null;

  return (
    <div className='shrink-0 flex flex-col gap-2px'>
      <div
        className='group/label sider-section-label flex items-center px-12px h-28px select-none cursor-pointer mt-8px'
        onClick={() => setExpanded((v) => !v)}
      >
        <span className='text-14px text-t-tertiary sider-section-title group-hover/label:text-t-primary transition-colors font-[500] leading-none'>
          {t('sider.multiAgent', { defaultValue: 'Multi-Agent' })}
        </span>
        <Tooltip content={t('sider.featureLocked', { defaultValue: '开发中 · 待解锁' })} position='top'>
          <span className='ml-6px flex items-center text-t-tertiary' style={{ lineHeight: 0 }}>
            <Lock theme='filled' size='12' fill='currentColor' />
          </span>
        </Tooltip>
        <span className='ml-2px flex items-center justify-center opacity-0 group-hover/label:opacity-100 transition-opacity text-t-tertiary shrink-0'>
          <Right theme='outline' size={12} className={classNames('transition-transform duration-150', { 'rotate-90': expanded })} />
        </span>
      </div>
      {expanded && (
        <>
          <SiderItem
            icon={null}
            name={t('sider.multiAgentOrchestrate', { defaultValue: '编排工作流' })}
            selected={pathname === '/multi-agent/orchestrate'}
            onClick={() => handleAgentClick('/multi-agent/orchestrate')}
          />
          <SiderItem
            icon={null}
            name={t('sider.multiAgentAgents', { defaultValue: 'Agent 管理' })}
            selected={pathname === '/multi-agent/agents'}
            onClick={() => handleAgentClick('/multi-agent/agents')}
          />
        </>
      )}
    </div>
  );
};

export default MultiAgentSiderSection;
