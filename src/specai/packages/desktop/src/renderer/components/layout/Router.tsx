import React, { Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import AppLoader from '@renderer/components/layout/AppLoader';
import { useAuth } from '@renderer/hooks/context/AuthContext';
import FeatureGateRoute from '@renderer/components/subscription/FeatureGateRoute';
import { TEAM_MODE_ENABLED } from '@/common/config/constants';
const Conversation = React.lazy(() => import('@renderer/pages/conversation'));
const Guid = React.lazy(() => import('@renderer/pages/guid'));
const AgentSettings = React.lazy(() => import('@renderer/pages/settings/AgentSettings'));
const AssistantSettings = React.lazy(() => import('@renderer/pages/settings/AssistantSettings'));
const CapabilitiesSettings = React.lazy(() => import('@renderer/pages/settings/CapabilitiesSettings'));
const DisplaySettings = React.lazy(() => import('@renderer/pages/settings/DisplaySettings'));
const ModeSettings = React.lazy(() => import('@renderer/pages/settings/ModeSettings'));
const SystemSettings = React.lazy(() => import('@renderer/pages/settings/SystemSettings'));
const WebuiSettings = React.lazy(() => import('@renderer/pages/settings/WebuiSettings'));
const PetSettings = React.lazy(() => import('@renderer/pages/settings/PetSettings'));
function EmailPage() {
  const { t } = useTranslation();
  return React.createElement('div', { style: { padding: 40, fontSize: 14 } }, t('sider.emailComingSoon', { defaultValue: 'Email - Coming Soon' }));
}
const MultiAgentPage = React.lazy(() => import('@renderer/pages/MultiAgentPage'));
function AgentManagePlaceholder() {
  const { t } = useTranslation();
  return React.createElement('div', { style: { padding: 40, fontSize: 16, color: 'var(--color-text-2)' } }, t('sider.agentManageComingSoon', { defaultValue: 'Agent Management - Coming Soon' }));
}
const PhoneSettings = React.lazy(() => import('@renderer/pages/settings/PhoneSettings'))
const ExtensionSettingsPage = React.lazy(() => import('@renderer/pages/settings/ExtensionSettingsPage'));
const LoginPage = React.lazy(() => import('@renderer/pages/login'));
const SetupPage = React.lazy(() => import('@renderer/pages/setup/SetupPage'));
const ComponentsShowcase = React.lazy(() => import('@renderer/pages/TestShowcase'));
const ScheduledTasksPage = React.lazy(() => import('@renderer/pages/cron/ScheduledTasksPage'));
const TaskDetailPage = React.lazy(() => import('@renderer/pages/cron/ScheduledTasksPage/TaskDetailPage'));
const TasksPage = React.lazy(() => import('@renderer/pages/tasks'));
const HardwarePage = React.lazy(() => import('@renderer/pages/hardware'));
const HandsFreePage = React.lazy(() => import('@renderer/pages/handsFree'));
const TeamIndex = React.lazy(() => import('@renderer/pages/team'));
const ChannelsPage = React.lazy(() => import('@renderer/pages/channels'));

const withRouteFallback = (Component: React.LazyExoticComponent<React.ComponentType>) => (
  <Suspense fallback={<AppLoader />}>
    <Component />
  </Suspense>
);

const ProtectedLayout: React.FC<{ layout: React.ReactElement }> = ({ layout }) => {
  const { status, needsSetup } = useAuth();

  if (status === 'checking') {
    return <AppLoader />;
  }

  if (status !== 'authenticated') {
    return <Navigate to={needsSetup ? '/setup' : '/login'} replace />;
  }

  return React.cloneElement(layout);
};

const PanelRoute: React.FC<{ layout: React.ReactElement }> = ({ layout }) => {
  const { status, needsSetup } = useAuth();

  return (
    <HashRouter>
      <Routes>
        <Route
          path='/login'
          element={status === 'authenticated' ? <Navigate to='/guid' replace /> : withRouteFallback(LoginPage)}
        />
        <Route
          path='/setup'
          element={
            status === 'authenticated' ? (
              <Navigate to='/guid' replace />
            ) : needsSetup ? (
              withRouteFallback(SetupPage)
            ) : (
              <Navigate to='/login' replace />
            )
          }
        />
        <Route element={<ProtectedLayout layout={layout} />}>
          <Route index element={<Navigate to='/guid' replace />} />
          <Route path='/guid' element={withRouteFallback(Guid)} />
          <Route path='/conversation/:id' element={withRouteFallback(Conversation)} />
          <Route
            path='/team/:id'
            element={
              TEAM_MODE_ENABLED ? (
                <FeatureGateRoute feature='teamChannels'>{withRouteFallback(TeamIndex)}</FeatureGateRoute>
              ) : (
                <Navigate to='/guid' replace />
              )
            }
          />
          <Route path='/settings/model' element={withRouteFallback(ModeSettings)} />
          <Route path='/settings/assistants' element={withRouteFallback(AssistantSettings)} />
          <Route path='/settings/agent' element={withRouteFallback(AgentSettings)} />
          <Route path='/settings/capabilities' element={withRouteFallback(CapabilitiesSettings)} />
          {/* Legacy routes — redirect to the merged /settings/capabilities page */}
          <Route path='/settings/skills-hub' element={<Navigate to='/settings/capabilities?tab=skills' replace />} />
          <Route path='/settings/tools' element={<Navigate to='/settings/capabilities?tab=tools' replace />} />
          <Route path='/settings/display' element={withRouteFallback(DisplaySettings)} />
          <Route path='/settings/webui' element={withRouteFallback(WebuiSettings)} />
          <Route path='/settings/phone' element={withRouteFallback(PhoneSettings)} />
          <Route path='/settings/pet' element={withRouteFallback(PetSettings)} />
          <Route path='/settings/system' element={withRouteFallback(SystemSettings)} />
          <Route path='/settings/about' element={withRouteFallback(SystemSettings)} />
          <Route path='/settings/ext/:tabId' element={withRouteFallback(ExtensionSettingsPage)} />
          <Route path='/settings' element={<Navigate to='/settings/model' replace />} />
          <Route path='/test/components' element={withRouteFallback(ComponentsShowcase)} />
          <Route path='/scheduled' element={withRouteFallback(ScheduledTasksPage)} />
          <Route path='/scheduled/:job_id' element={withRouteFallback(TaskDetailPage)} />
          <Route path='/tasks' element={withRouteFallback(TasksPage)} />
          <Route
            path='/hardware'
            element={
              <FeatureGateRoute feature='hardware'>{withRouteFallback(HardwarePage)}</FeatureGateRoute>
            }
          />
          <Route
            path='/hands-free'
            element={
              <FeatureGateRoute feature='handsFree'>{withRouteFallback(HandsFreePage)}</FeatureGateRoute>
            }
          />
          <Route
            path='/channels'
            element={
              <FeatureGateRoute feature='teamChannels'>{withRouteFallback(ChannelsPage)}</FeatureGateRoute>
            }
          />
          <Route
            path='/channels/:platformId'
            element={
              <FeatureGateRoute feature='teamChannels'>{withRouteFallback(ChannelsPage)}</FeatureGateRoute>
            }
          />
          <Route path='/email/:tab' element={React.createElement(EmailPage)} />
          <Route path='/multi-agent/orchestrate' element={withRouteFallback(MultiAgentPage)} />
          <Route path='/multi-agent/agents' element={React.createElement(AgentManagePlaceholder)} />
        </Route>
        <Route
          path='*'
          element={<Navigate to={status === 'authenticated' ? '/guid' : needsSetup ? '/setup' : '/login'} replace />}
        />
      </Routes>
    </HashRouter>
  );
};

export default PanelRoute;
