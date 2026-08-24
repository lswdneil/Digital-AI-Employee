import classNames from 'classnames';
import { Lock } from '@icon-park/react';
import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Message } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import { usePreviewContext } from '@renderer/pages/conversation/Preview/context/PreviewContext';
import { cleanupSiderTooltips, getSiderTooltipProps } from '@renderer/utils/ui/siderTooltip';
import { useAuth } from '@renderer/hooks/context/AuthContext';
import { useLayoutContext } from '@renderer/hooks/context/LayoutContext';
import { useSubscriptionModal } from '@renderer/hooks/context/SubscriptionModalContext';
import { useFeatureGate } from '@renderer/hooks/useFeatureGate';
import { blurActiveElement } from '@renderer/utils/ui/focus';
import { useAllCronJobs } from '@renderer/pages/cron/useCronJobs';
import { useTeamCreatedRedirect } from '@renderer/pages/team/hooks/useTeamCreatedRedirect';
import { SiderToolbar, SiderSearchEntry, SiderScheduledEntry, SiderHardwareEntry, SiderHandsFreeEntry } from './SiderNav';
import TaskCenterSiderEntry from './SiderNav/TaskCenterSiderEntry';
import SiderFooter from './SiderFooter';
import CronJobSiderSection from './CronJobSiderSection';
import TeamSiderSection from './TeamSiderSection';
import ChannelSiderSection from './ChannelSiderSection';
import EmailSiderSection from './EmailSiderSection';
import MultiAgentSiderSection from './MultiAgentSiderSection';
import siderStyles from './Sider.module.css';

const WorkspaceGroupedHistory = React.lazy(() => import('@renderer/pages/conversation/GroupedHistory'));
const SettingsSider = React.lazy(() => import('@renderer/pages/settings/components/SettingsSider'));

interface SiderProps {
  onSessionClick?: () => void;
  collapsed?: boolean;
}

const Sider: React.FC<SiderProps> = ({ onSessionClick, collapsed = false }) => {
  const layout = useLayoutContext();
  const isMobile = layout?.isMobile ?? false;
  const location = useLocation();
  const { pathname, search, hash } = location;
  const { t } = useTranslation();

  const navigate = useNavigate();
  const { closePreview } = usePreviewContext();
  const { logout, status, user } = useAuth();
  const gate = useFeatureGate();
  const { openSubscription } = useSubscriptionModal();
  const [isBatchMode, setIsBatchMode] = useState(false);
  const { jobs: cronJobs } = useAllCronJobs();
  useTeamCreatedRedirect();
  const isSettings = pathname.startsWith('/settings');
  const lastNonSettingsPathRef = useRef('/guid');
  const showLogout = status === 'authenticated';

  useEffect(() => {
    if (!pathname.startsWith('/settings')) {
      lastNonSettingsPathRef.current = `${pathname}${search}${hash}`;
    }
  }, [pathname, search, hash]);

  const handleNewChat = () => {
    cleanupSiderTooltips();
    blurActiveElement();
    closePreview();
    setIsBatchMode(false);
    Promise.resolve(navigate('/guid', { state: { resetAssistant: true } })).catch((error) => {
      console.error('Navigation failed:', error);
    });
    if (onSessionClick) {
      onSessionClick();
    }
  };

  const handleSettingsClick = () => {
    cleanupSiderTooltips();
    blurActiveElement();
    if (isSettings) {
      const target = lastNonSettingsPathRef.current || '/guid';
      Promise.resolve(navigate(target)).catch((error) => {
        console.error('Navigation failed:', error);
      });
    } else {
      Promise.resolve(navigate('/settings/model')).catch((error) => {
        console.error('Navigation failed:', error);
      });
    }
    if (onSessionClick) {
      onSessionClick();
    }
  };

  const handleConversationSelect = () => {
    cleanupSiderTooltips();
    blurActiveElement();
    closePreview();
    setIsBatchMode(false);
  };

  const handleScheduledClick = () => {
    cleanupSiderTooltips();
    blurActiveElement();
    closePreview();
    setIsBatchMode(false);
    Promise.resolve(navigate('/scheduled')).catch((error) => {
      console.error('Navigation failed:', error);
    });
    if (onSessionClick) {
      onSessionClick();
    }
  };

  const handleLogout = useCallback(async () => {
    cleanupSiderTooltips();
    blurActiveElement();
    closePreview();
    try {
      await logout();
      Message.success(t('settings.logoutSuccess', { defaultValue: 'Logged out' }));
    } catch (error) {
      console.error('Logout failed:', error);
      Message.error(t('settings.logoutFailed', { defaultValue: 'Logout failed' }));
      return; // logout 失败时不执行后续操作
    }
    if (onSessionClick) {
      onSessionClick();
    }
  }, [closePreview, logout, onSessionClick, t]);

  useEffect(() => {
    if (!showLogout) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'l') {
        event.preventDefault();
        handleLogout();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleLogout, showLogout]);

  const handleCronNavigate = (path: string) => {
    cleanupSiderTooltips();
    blurActiveElement();
    closePreview();
    Promise.resolve(navigate(path)).catch(console.error);
    if (onSessionClick) onSessionClick();
  };

  const tooltipEnabled = collapsed && !isMobile;
  const siderTooltipProps = getSiderTooltipProps(tooltipEnabled);

  const workspaceHistoryProps = {
    collapsed,
    tooltipEnabled,
    onSessionClick,
    batchMode: isBatchMode,
    onBatchModeChange: setIsBatchMode,
  };

  return (
    <div className='size-full flex flex-col'>
      {/* 边缘折叠手柄：常显呼吸灯，鼠标靠近热区弹出按钮（mockup 对齐；移动端抽屉不显示） */}
      {!isMobile && (
        <div
          className={siderStyles.toggleZone}
          role='button'
          title={collapsed ? t('sider.expandSider', { defaultValue: '展开会话栏' }) : t('sider.collapseSider', { defaultValue: '折叠会话栏' })}
          aria-label={collapsed ? t('sider.expandSider', { defaultValue: '展开会话栏' }) : t('sider.collapseSider', { defaultValue: '折叠会话栏' })}
          onClick={() => layout?.setSiderCollapsed?.(!collapsed)}
        >
          <span className={siderStyles.breathDot} aria-hidden='true' />
          <span className={siderStyles.siderToggle} aria-hidden='true'>
            {collapsed ? '»' : '«'}
          </span>
        </div>
      )}
      {/* Main content area */}
      <div className='flex-1 min-h-0 overflow-hidden'>
        {isSettings ? (
          <Suspense fallback={<div className='size-full' />}>
            <SettingsSider collapsed={collapsed} tooltipEnabled={tooltipEnabled} />
          </Suspense>
        ) : (
          <div className='size-full flex flex-col gap-2px'>
            <SiderToolbar
              isMobile={isMobile}
              isBatchMode={isBatchMode}
              collapsed={collapsed}
              siderTooltipProps={siderTooltipProps}
              onNewChat={handleNewChat}
              onToggleBatchMode={() => setIsBatchMode((prev) => !prev)}
            />
            {/* Search entry */}
            <SiderSearchEntry
              isMobile={isMobile}
              collapsed={collapsed}
              siderTooltipProps={siderTooltipProps}
              onConversationSelect={handleConversationSelect}
              onSessionClick={onSessionClick}
            />
            {/* Scheduled tasks nav entry - fixed above scroll */}
            <SiderScheduledEntry
              isMobile={isMobile}
              isActive={pathname === '/scheduled'}
              collapsed={collapsed}
              siderTooltipProps={siderTooltipProps}
              onClick={handleScheduledClick}
            />
            {/* 任务中心入口 */}
            <TaskCenterSiderEntry
              isMobile={isMobile}
              isActive={pathname === '/tasks'}
              collapsed={collapsed}
              siderTooltipProps={siderTooltipProps}
              onClick={() => {
                cleanupSiderTooltips();
                blurActiveElement();
                closePreview();
                Promise.resolve(navigate('/tasks')).catch(console.error);
                if (onSessionClick) onSessionClick();
              }}
            />
            {/* 智能硬件入口 */}
            <SiderHardwareEntry
              isMobile={isMobile}
              isActive={pathname === '/hardware'}
              collapsed={collapsed}
              siderTooltipProps={siderTooltipProps}
              locked={!gate.isDeveloper && !gate.canUse('hardware')}
              onClick={() => {
                cleanupSiderTooltips();
                blurActiveElement();
                closePreview();
                if (!gate.isDeveloper && !gate.canUse('hardware')) {
                  openSubscription('hardware');
                  return;
                }
                Promise.resolve(navigate('/hardware')).catch(console.error);
                if (onSessionClick) onSessionClick();
              }}
            />
            {/* Hands-Free（无人类参与模式）入口 */}
            <SiderHandsFreeEntry
              isMobile={isMobile}
              isActive={pathname === '/hands-free'}
              collapsed={collapsed}
              siderTooltipProps={siderTooltipProps}
              locked={!gate.isDeveloper && !gate.canUse('handsFree')}
              onClick={() => {
                cleanupSiderTooltips();
                blurActiveElement();
                closePreview();
                if (!gate.isDeveloper && !gate.canUse('handsFree')) {
                  openSubscription('handsFree');
                  return;
                }
                Promise.resolve(navigate('/hands-free')).catch(console.error);
                if (onSessionClick) onSessionClick();
              }}
            />
            {/* Divider between fixed top nav and scrollable content area */}
            <div
              className={classNames(
                'shrink-0 mt-6px mb-2px h-1px bg-[var(--color-border-2)]',
                collapsed ? 'mx-6px' : 'mx-10px'
              )}
            />
            {/* Scrollable content: pinned → team/cron (slot) → projects → conversations */}
            <div className={classNames('flex-1 min-h-0 overflow-y-auto', siderStyles.scrollArea)}>
              <Suspense fallback={<div className='min-h-200px' />}>
                <WorkspaceGroupedHistory
                  {...workspaceHistoryProps}
                  afterPinnedContent={
                    <>
                      {gate.isDeveloper || gate.canUse('teamChannels') ? (
                        <>
                          <TeamSiderSection
                            collapsed={collapsed}
                            pathname={pathname}
                            siderTooltipProps={siderTooltipProps}
                            onSessionClick={onSessionClick}
                          />
                          <ChannelSiderSection
                            collapsed={collapsed}
                            pathname={pathname}
                            siderTooltipProps={siderTooltipProps}
                            onSessionClick={onSessionClick}
                          />
                        </>
                      ) : (
                        <div
                          className={classNames(
                            'flex items-center gap-6px py-8px text-12px text-t-tertiary cursor-pointer select-none',
                            collapsed && 'justify-center'
                          )}
                          onClick={() => openSubscription('teamChannels')}
                          role='button'
                          title={t('subscription.featureLockedDesc')}
                        >
                          <Lock />
                          <span className='collapsed-hidden truncate'>
                            {t('subscription.featureName.teamChannels')}
                          </span>
                        </div>
                      )}
                      <EmailSiderSection
                        collapsed={collapsed}
                        pathname={pathname}
                        siderTooltipProps={siderTooltipProps}
                        onSessionClick={onSessionClick}
                      />
                      <MultiAgentSiderSection
                        collapsed={collapsed}
                        pathname={pathname}
                        siderTooltipProps={siderTooltipProps}
                        onSessionClick={onSessionClick}
                      />
                      {!collapsed && (
                        <CronJobSiderSection jobs={cronJobs} pathname={pathname} onNavigate={handleCronNavigate} />
                      )}
                    </>
                  }
                />
              </Suspense>
            </div>
          </div>
        )}
      </div>
      {/* Footer */}
      <SiderFooter
        isMobile={isMobile}
        isSettings={isSettings}
        collapsed={collapsed}
        siderTooltipProps={siderTooltipProps}
        onSettingsClick={handleSettingsClick}
        showLogout={showLogout}
        onLogoutClick={handleLogout}
        user={user}
      />
    </div>
  );
};

export default Sider;
