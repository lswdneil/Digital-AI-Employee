/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

// Sentry must be initialized first
// Use electron-specific renderer package only inside Electron; fall back to the
// browser SDK when running as a web server (no window.electronAPI).
if ((window as { electronAPI?: unknown }).electronAPI) {
  // Dynamic import avoids bundling sentry-ipc:// protocol code into the web build
  import('@sentry/electron/renderer')
    .then((Sentry) =>
      Sentry.init({
        beforeSend(event) {
          if (!(window as { __backendStartupFailed?: boolean }).__backendStartupFailed) {
            return event;
          }
          const haystacks: string[] = [];
          if (event.message) haystacks.push(event.message);
          const exceptions = event.exception?.values ?? [];
          for (const ex of exceptions) {
            if (ex.value) haystacks.push(ex.value);
          }
          if (haystacks.some((h) => /Failed to fetch|window\.__backendPort|__backendPort unset/.test(h))) {
            return null;
          }
          return event;
        },
      })
    )
    .catch(() => {});
}

// Runtime patches must be imported early
import './utils/ui/runtimePatches';

// Browser adapter setup
import '@/common/adapter/browser';

// React and core dependencies
import type { PropsWithChildren } from 'react';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

// Context providers
import { AuthProvider } from './hooks/context/AuthContext';
import { FeedbackProvider, useFeedback } from './hooks/context/FeedbackContext';
import { ThemeProvider } from './hooks/context/ThemeContext';
import { PreviewProvider } from './pages/conversation/Preview/context/PreviewContext';
import useTheme from './hooks/system/useTheme';

// Arco Design
import { Button, ConfigProvider, Result, Space, Typography } from '@arco-design/web-react';
// Configure Arco Design to use React 18's createRoot, fixing Message component's CopyReactDOM.render error
import '@arco-design/web-react/es/_util/react-19-adapter';
import '@arco-design/web-react/dist/css/arco.css';
import './styles/global-scrollbar.css';
import enUS from '@arco-design/web-react/es/locale/en-US';
import jaJP from '@arco-design/web-react/es/locale/ja-JP';
import zhCN from '@arco-design/web-react/es/locale/zh-CN';
import zhTW from '@arco-design/web-react/es/locale/zh-TW';
import koKR from '@arco-design/web-react/es/locale/ko-KR';
import { useTranslation } from 'react-i18next';

// Styles
import 'uno.css';
import './styles/arco-override.css';
import './styles/themes/index.css';

// Config service — kick off initialization before i18n / theme modules load,
// so their startup paths (which await configService.whenReady()) observe the
// authoritative settings from the backend instead of the empty cache.
import { configService } from '@/common/config/configService';
configService.initialize().catch((err) => {
  console.error('Failed to initialize config:', err);
});

// i18n
import './services/i18n';
import { i18nReady } from './services/i18n';
import { registerPwa } from './services/registerPwa';

import { mutate as swrMutate } from 'swr';
import { DETECTED_AGENTS_SWR_KEY, fetchDetectedAgents } from './utils/model/agentTypes';
import { repairAllCronJobTimeZonesOnce } from '@renderer/pages/cron/repairCronJobTimeZone';

// Components and utilities
import Layout from './components/layout/Layout';
import Router from './components/layout/Router';
import Sider from './components/layout/Sider';
import { useAuth } from './hooks/context/AuthContext';
import { ConversationHistoryProvider } from './hooks/context/ConversationHistoryContext';
import { SetupDialogProvider, useSetupDialog } from './pages/setup/SetupDialogProvider';
import { InitialSetupDialog } from './pages/setup/InitialSetupDialog';
import HOC from './utils/ui/HOC';
import type { BackendStartupFailureInfo } from '@/common/types/platform/electron';

const SPECAI_DOWNLOAD_URL = 'https://www.specai.com/';

// Patch Korean locale with missing properties from English locale
const koKRComplete = {
  ...koKR,
  Calendar: {
    ...koKR.Calendar,
    monthFormat: enUS.Calendar.monthFormat,
    yearFormat: enUS.Calendar.yearFormat,
  },
  DatePicker: {
    ...koKR.DatePicker,
    Calendar: {
      ...koKR.DatePicker.Calendar,
      monthFormat: enUS.Calendar.monthFormat,
      yearFormat: enUS.Calendar.yearFormat,
    },
  },
  Form: enUS.Form,
  ColorPicker: enUS.ColorPicker,
};

const arcoLocales: Record<string, typeof enUS> = {
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  'ja-JP': jaJP,
  'ko-KR': koKRComplete,
  'en-US': enUS,
};

const AppProviders: React.FC<PropsWithChildren> = ({ children }) =>
  React.createElement(
    AuthProvider,
    null,
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(PreviewProvider, null, React.createElement(FeedbackProvider, null, React.createElement(SetupDialogProvider, null, children)))
    )
  );

const Config: React.FC<PropsWithChildren> = ({ children }) => {
  const {
    i18n: { language },
  } = useTranslation();
  const arcoLocale = arcoLocales[language] ?? enUS;
  // D+B 品牌色：主色与 CSS 变量 --primary 保持一致，并随明暗主题切换
  const [theme] = useTheme();
  const primaryColor = theme === 'dark' ? '#C25B43' : '#A8432E';

  // Keep <html lang> in sync with the active i18n language app-wide (login
  // page used to be the only place updating it, so every other page reported
  // the stale language to assistive tech and the browser).
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  return React.createElement(ConfigProvider, { theme: { primaryColor }, locale: arcoLocale }, children);
};

const Main = () => {
  const { ready } = useAuth();
  const [configReady, setConfigReady] = useState(false);

  useEffect(() => {
    if (!ready) return;
    // Prefetch `/api/agents` in parallel with configService.initialize() and
    // seed the shared SWR cache so the Guid page's model/mode selectors can
    // read `handshake.available_models` on the very first render — without
    // waiting for a session to be created.
    Promise.all([
      configService.initialize().catch((err) => {
        console.error('Failed to initialize config:', err);
      }),
      fetchDetectedAgents()
        .then((agents) => swrMutate(DETECTED_AGENTS_SWR_KEY, agents, false))
        .catch((err) => {
          console.error('Failed to prefetch agents:', err);
        }),
    ]).finally(() => setConfigReady(true));
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    void repairAllCronJobTimeZonesOnce();
  }, [ready]);

  if (!ready || !configReady) {
    return null;
  }

  const MainContent = () => {
    const { open, mode, closeSetup } = useSetupDialog();
    return (
      <>
        <Router
          layout={
            <ConversationHistoryProvider>
              <Layout sider={<Sider />} />
            </ConversationHistoryProvider>
          }
        />
        {open && <InitialSetupDialog mode={mode} onClose={closeSetup} />}
      </>
    );
  };

  return <MainContent />;
};

const App = HOC.Wrapper(Config)(Main);

const BackendIncompatibleRuntimeScreen: React.FC<{ failure: BackendStartupFailureInfo }> = ({ failure }) => {
  const { t } = useTranslation();
  const requiredVersions = failure.requiredVersions?.map((version) => `GLIBC_${version}`).join(', ');

  return (
    <div className='min-h-screen flex items-center justify-center bg-bg-1 px-6 text-center text-t-1'>
      <Result
        status='warning'
        title={t('common.backendStartup.incompatibleRuntime.title')}
        subTitle={
          <div className='mx-auto max-w-[560px] text-t-secondary'>
            <Typography.Paragraph className='m-0'>
              {t('common.backendStartup.incompatibleRuntime.description')}
            </Typography.Paragraph>
            {requiredVersions ? (
              <Typography.Paragraph className='mt-3 mb-0 text-12px text-t-tertiary'>
                {t('common.backendStartup.incompatibleRuntime.requiredVersions', { versions: requiredVersions })}
              </Typography.Paragraph>
            ) : null}
          </div>
        }
      />
    </div>
  );
};

const BackendIncompleteInstallationScreen: React.FC = () => {
  const { t } = useTranslation();
  const { openFeedback } = useFeedback();

  const handleDownload = () => {
    window.open(SPECAI_DOWNLOAD_URL, '_blank', 'noopener,noreferrer');
  };

  const handleFeedback = () => {
    void openFeedback({ module: 'system-settings' });
  };

  return (
    <div className='min-h-screen flex items-center justify-center bg-bg-1 px-6 text-center text-t-1'>
      <Result
        status='error'
        title={t('common.backendStartup.incompleteInstallation.title')}
        subTitle={
          <div className='mx-auto max-w-[560px] text-t-secondary'>
            <Typography.Paragraph className='m-0'>
              {t('common.backendStartup.incompleteInstallation.description')}
            </Typography.Paragraph>
          </div>
        }
        extra={
          <Space wrap>
            <Button type='primary' onClick={handleDownload}>
              {t('common.backendStartup.incompleteInstallation.downloadLatest')}
            </Button>
            <Button onClick={handleFeedback}>
              {t('common.backendStartup.incompleteInstallation.sendDiagnostics')}
            </Button>
          </Space>
        }
      />
    </div>
  );
};

const BackendStartupFailureScreen: React.FC<{ failure: BackendStartupFailureInfo }> = ({ failure }) => {
  if (failure.reason === 'backend_incompatible_runtime') {
    return <BackendIncompatibleRuntimeScreen failure={failure} />;
  }

  return (
    <FeedbackProvider>
      <BackendIncompleteInstallationScreen />
    </FeedbackProvider>
  );
};

void registerPwa();

const root = createRoot(document.getElementById('root')!);
const backendStartupFailure = window.__backendStartupFailure;
const shouldShowBackendStartupFailureScreen =
  backendStartupFailure?.reason === 'backend_incompatible_runtime' ||
  backendStartupFailure?.reason === 'backend_incomplete_installation';
// Wait for the initial language to be applied before first render so the
// login/setup pages never flash the fallback (en-US) text while the language
// select already shows the persisted locale (i18n is initialized async from
// configService). Render a plain loading frame first to avoid a blank window,
// then swap in the real app once i18n is ready.
root.render(
  <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
    <span style={{ fontSize: 14, color: '#8b919b' }}>Loading…</span>
  </div>
);
void i18nReady.then(() => {
  if (backendStartupFailure && shouldShowBackendStartupFailureScreen) {
    root.render(
      <Config>
        <BackendStartupFailureScreen failure={backendStartupFailure} />
      </Config>
    );
  } else {
    root.render(
      <AppProviders>
        <App />
      </AppProviders>
    );
  }
});
