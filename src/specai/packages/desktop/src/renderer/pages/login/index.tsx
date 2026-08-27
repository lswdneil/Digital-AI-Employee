import loginLogo from '@renderer/assets/logos/brand/specai-logo.svg';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { changeLanguage } from '@/renderer/services/i18n';
import { useNavigate } from 'react-router-dom';
import AppLoader from '@renderer/components/layout/AppLoader';
import { useAuth } from '../../hooks/context/AuthContext';
import { useOnlineAuth } from '../../hooks/context/OnlineAuthContext';
import OnlineLoginForm from './OnlineLoginForm';
import './LoginPage.css';

// __APP_VERSION__ is injected by electron.vite.config.ts `define:` from
// package.json version (same as AboutModalContent).
declare const __APP_VERSION__: string;

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

type MessageState = {
  type: 'error' | 'success';
  text: string;
};

const LoginPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { status, loginWithOnlineToken, loginWithAdminCredential } = useAuth();
  const { token: onlineToken } = useOnlineAuth();

  // Default view is the online (spec-ai.cn) account sign-in; the admin
  // credential login is a discreet footer entry (administrators only).
  const [view, setView] = useState<'online' | 'admin'>('online');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<MessageState | null>(null);
  const [loading, setLoading] = useState(false);

  const usernameRef = useRef<HTMLInputElement | null>(null);
  const messageTimer = useRef<number | undefined>(undefined);
  // Live mirror of onlineToken so onSuccess callbacks (fired after async
  // register/login) always read the fresh token instead of a stale closure.
  const onlineTokenRef = useRef<string | null>(onlineToken);
  useEffect(() => {
    onlineTokenRef.current = onlineToken;
  }, [onlineToken]);

  useEffect(() => {
    document.body.classList.add('login-page-active');
    return () => {
      document.body.classList.remove('login-page-active');
      if (messageTimer.current) {
        window.clearTimeout(messageTimer.current);
      }
    };
  }, []);

  useEffect(() => {
    document.title = t('login.pageTitle');
  }, [t]);

  useEffect(() => {
    document.documentElement.lang = i18n.language;
  }, [i18n.language]);

  useEffect(() => {
    if (status === 'authenticated') {
      void navigate('/guid', { replace: true });
    }
    // NOTE: needsSetup no longer redirects to /setup — the local developer
    // account flow was removed (full power is admin-credential only). New
    // installs land here and use the online account or admin credential.
  }, [navigate, status]);

  const clearMessageLater = useCallback(() => {
    if (messageTimer.current) {
      window.clearTimeout(messageTimer.current);
    }
    messageTimer.current = window.setTimeout(() => {
      setMessage((prev) => (prev?.type === 'success' ? prev : null));
    }, 5000);
  }, []);

  const showMessage = useCallback(
    (next: MessageState) => {
      setMessage(next);
      if (next.type === 'error') {
        clearMessageLater();
      }
    },
    [clearMessageLater]
  );

  const supportedLanguages = useMemo<{ code: string; label: string }[]>(
    () => [
      { code: 'zh-CN', label: '简体中文' },
      { code: 'zh-TW', label: '繁體中文' },
      { code: 'ja-JP', label: '日本語' },
      { code: 'ko-KR', label: '한국어' },
      { code: 'tr-TR', label: 'Türkçe' },
      { code: 'ru-RU', label: 'Русский' },
      { code: 'uk-UA', label: 'Українська' },
      { code: 'en-US', label: 'English' },
    ],
    []
  );

  const handleLanguageChange = useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    const nextLanguage = event.target.value;
    changeLanguage(nextLanguage).catch((error: Error) => {
      console.error('Failed to change language:', error);
    });
  }, []);

  const handleAdminSubmit = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      const trimmedUsername = username.trim();

      if (!trimmedUsername || !password) {
        showMessage({ type: 'error', text: t('login.errors.empty') });
        return;
      }

      setLoading(true);
      setMessage(null);

      const result = await loginWithAdminCredential(trimmedUsername, password);

      if (result.success) {
        showMessage({ type: 'success', text: t('login.success') });
        window.setTimeout(() => {
          void navigate('/guid', { replace: true });
        }, 600);
      } else {
        // adminExpired (403) surfaces via message; map known codes to i18n.
        const errorText = (() => {
          switch (result.code) {
            case 'invalidCredentials':
              return t('login.errors.invalidCredentials');
            case 'tooManyAttempts':
              return t('login.errors.tooManyAttempts');
            case 'networkError':
              return t('login.errors.networkError');
            case 'serverError':
              return t('login.errors.serverError');
            case 'unknown':
            default:
              return result.message ?? t('login.errors.unknown');
          }
        })();
        showMessage({ type: 'error', text: errorText });
      }

      setLoading(false);
    },
    [loginWithAdminCredential, navigate, password, showMessage, t, username]
  );

  if (status === 'checking') {
    return <AppLoader />;
  }

  return (
    <div className='login-page'>
      {/* <div className='login-page__background' aria-hidden='true'>
        <div className='login-page__background-circle login-page__background-circle--lg' />
        <div className='login-page__background-circle login-page__background-circle--md' />
        <div className='login-page__background-circle login-page__background-circle--sm' />
      </div> */}

      <div className='login-page__card'>
        <label className='login-page__lang-select-wrapper' htmlFor='lang-select'>
          <select
            id='lang-select'
            className='login-page__lang-select'
            value={i18n.language}
            onChange={handleLanguageChange}
          >
            {supportedLanguages.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </label>

        <div className='login-page__header'>
          <div className='login-page__logo'>
            <img src={loginLogo} alt={t('login.brand')} />
          </div>
          <h1 className='login-page__title'>{t('login.brand')}</h1>
          <p className='login-page__subtitle'>{t('login.subtitle')}</p>
        </div>

        {view === 'admin' ? (
          <>
            <form className='login-page__form' onSubmit={handleAdminSubmit}>
              <div className='login-page__form-item'>
                <label className='login-page__label' htmlFor='admin-username'>
                  {t('login.admin.username')}
                </label>
                <div className='login-page__input-wrapper'>
                  <svg
                    className='login-page__input-icon'
                    viewBox='0 0 24 24'
                    fill='none'
                    stroke='currentColor'
                    strokeWidth='2'
                    aria-hidden='true'
                  >
                    <path d='M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2' />
                    <circle cx='12' cy='7' r='4' />
                  </svg>
                  <input
                    ref={usernameRef}
                    id='admin-username'
                    name='username'
                    className='login-page__input'
                    placeholder={t('login.admin.usernamePlaceholder')}
                    autoComplete='username'
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    aria-required='true'
                  />
                </div>
              </div>

              <div className='login-page__form-item'>
                <label className='login-page__label' htmlFor='admin-password'>
                  {t('login.password')}
                </label>
                <div className='login-page__input-wrapper'>
                  <svg
                    className='login-page__input-icon'
                    viewBox='0 0 24 24'
                    fill='none'
                    stroke='currentColor'
                    strokeWidth='2'
                    aria-hidden='true'
                  >
                    <rect x='3' y='11' width='18' height='11' rx='2' ry='2' />
                    <path d='M7 11V7a5 5 0 0 1 10 0v4' />
                  </svg>
                  <input
                    id='admin-password'
                    name='password'
                    className='login-page__input'
                    type='password'
                    placeholder={t('login.passwordPlaceholder')}
                    autoComplete='current-password'
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    aria-required='true'
                  />
                </div>
              </div>

              <button type='submit' className='login-page__submit' disabled={loading}>
                {loading && (
                  <svg className='login-page__spinner' viewBox='0 0 24 24' width='18' height='18'>
                    <circle
                      cx='12'
                      cy='12'
                      r='10'
                      stroke='currentColor'
                      strokeWidth='3'
                      fill='none'
                      strokeDasharray='50'
                      strokeDashoffset='25'
                      strokeLinecap='round'
                    />
                  </svg>
                )}
                <span>{loading ? t('login.submitting') : t('login.admin.submit')}</span>
              </button>

              <div
                role='alert'
                aria-live='polite'
                className={`login-page__message ${message ? 'login-page__message--visible' : ''} ${message ? (message.type === 'success' ? 'login-page__message--success' : 'login-page__message--error') : ''}`}
                hidden={!message}
              >
                {message?.text}
              </div>
            </form>
            <div className='login-page__dev-entry'>
              <button type='button' className='login-page__link' onClick={() => setView('online')}>
                {t('login.online.devBack')}
              </button>
            </div>
          </>
        ) : (
          <div className='login-page__online-wrap'>
            <OnlineLoginForm
              onSuccess={() => {
                // Bridge the online (spec-ai.cn) token into a local session so
                // the main UI and local backend accept the login, then enter.
                // Read the token from the ref (never a stale closure) — BUG-002
                // root cause: a stale null closure silently aborted navigation.
                const tok = onlineTokenRef.current;
                if (!tok) {
                  setMessage({ type: 'error', text: t('login.errors.unknown') });
                  return;
                }
                let settled = false;
                const timeout = window.setTimeout(() => {
                  if (settled) return;
                  settled = true;
                  // 兜底：桥接/跳转卡住时给出可见提示，避免静默停留在注册页。
                  setMessage({ type: 'error', text: t('login.admin.expired', { defaultValue: '登录超时，请重试' }) });
                }, 4000);
                void loginWithOnlineToken(tok)
                  .then((result) => {
                    if (settled) return;
                    settled = true;
                    window.clearTimeout(timeout);
                    if (result.success) {
                      window.setTimeout(() => {
                        void navigate('/guid', { replace: true });
                      }, 300);
                    } else {
                      setMessage({ type: 'error', text: t('login.errors.unknown') });
                    }
                  })
                  .catch(() => {
                    if (settled) return;
                    settled = true;
                    window.clearTimeout(timeout);
                    setMessage({ type: 'error', text: t('login.errors.networkError') });
                  });
              }}
            />
            <div className='login-page__dev-entry'>
              <button type='button' className='login-page__link' onClick={() => setView('admin')}>
                {t('login.admin.loginTitle')}
              </button>
            </div>
          </div>
        )}

        <div className='login-page__footer'>
          <div className='login-page__footer-content'>
            <span className='login-page__footer-quote'>{t('login.footerPrimary')}</span>
          </div>
          <div className='login-page__footer-version'>
            v{APP_VERSION}
          </div>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
