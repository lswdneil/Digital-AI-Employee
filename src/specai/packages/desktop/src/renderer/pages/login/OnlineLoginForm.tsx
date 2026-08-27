/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Online (spec-ai.cn) account sign-in / register form.
 *
 * Supports email (password, or code on register) and phone (code) accounts,
 * with a verification-code send button and 60s resend countdown.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { sendCode } from '@/common/specai';
import type { SpecAiAuthMethod, SpecAiErrorCode } from '@/common/specai';
import { useOnlineAuth, type OnlineAuthResult } from '@/renderer/hooks/context/OnlineAuthContext';

type MessageState = { type: 'error' | 'success'; text: string };

type Mode = 'login' | 'register';

const CODE_RESEND_SECONDS = 60;

/** Map a spec-ai.cn error code to an i18n key under login.online.errors. */
function errorKey(code: SpecAiErrorCode): string {
  switch (code) {
    case 'invalid_email':
    case 'invalid_phone':
    case 'invalid_target':
      return 'invalidTarget';
    case 'code_required':
      return 'codeRequired';
    case 'code_invalid':
      return 'codeInvalid';
    case 'code_used':
    case 'code_expired':
      return 'codeExpired';
    case 'invalid_password':
      return 'passwordTooShort';
    case 'too_many_requests':
      return 'tooManyRequests';
    case 'too_many_attempts':
      return 'tooManyAttempts';
    case 'bad_credentials':
      return 'badCredentials';
    case 'already_registered':
      return 'alreadyRegistered';
    case 'account_not_registered':
      return 'accountNotRegistered';
    case 'account_disabled':
      return 'accountDisabled';
    default:
      return 'unknown';
  }
}

interface OnlineLoginFormProps {
  /**
   * Called after a successful login/register. May return a Promise resolving
   * to true when navigation succeeded, false when bridging/navigation failed —
   * the form then shows an inline error instead of the "welcome back" message.
   */
  onSuccess?: () => Promise<boolean> | boolean | void;
  /** 管理员登录入口回调（在“没有账号？立即注册”下方显示）。 */
  onAdminLogin?: () => void;
}

const OnlineLoginForm: React.FC<OnlineLoginFormProps> = ({ onSuccess, onAdminLogin }) => {
  const { t } = useTranslation();
  const { onlineLogin, onlineRegister } = useOnlineAuth();

  const [mode, setMode] = useState<Mode>('login');
  const [method, setMethod] = useState<SpecAiAuthMethod>('email');
  const [target, setTarget] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<MessageState | null>(null);
  const countdownRef = useRef<number | undefined>(undefined);
  const targetRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (countdownRef.current) window.clearInterval(countdownRef.current);
    };
  }, []);

  useEffect(() => {
    window.setTimeout(() => targetRef.current?.focus(), 0);
  }, [method, mode]);

  const showError = useCallback((key: string) => {
    setMessage({ type: 'error', text: t(`login.online.errors.${key}`) });
  }, [t]);

  const handleSendCode = useCallback(async () => {
    const trimmed = target.trim();
    if (!trimmed) {
      showError('targetRequired');
      return;
    }
    setSending(true);
    setMessage(null);
    try {
      await sendCode(trimmed, mode === 'register' ? 'register' : 'login');
      setMessage({ type: 'success', text: t('login.online.sending') });
      setCountdown(CODE_RESEND_SECONDS);
      if (countdownRef.current) window.clearInterval(countdownRef.current);
      countdownRef.current = window.setInterval(() => {
        setCountdown((prev) => {
          if (prev <= 1) {
            if (countdownRef.current) window.clearInterval(countdownRef.current);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } catch {
      showError('networkError');
    }
    setSending(false);
    // `target` 必须在依赖中：否则闭包捕获首次渲染的空值，
    // 输入手机号后仍提示"请输入邮箱或手机号"（2026-08-28 bug）。
  }, [mode, showError, t, target]);

  const handleSubmit = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      const trimmed = target.trim();
      if (!trimmed) {
        showError('targetRequired');
        return;
      }
      const needCode = method === 'phone' || mode === 'register';
      const needPassword = method === 'email';
      if (needCode && !code.trim()) {
        showError('codeRequired');
        return;
      }
      if (needPassword && !password) {
        showError('passwordRequired');
        return;
      }

      setLoading(true);
      setMessage(null);
      try {
        const result: OnlineAuthResult =
          mode === 'register'
            ? await onlineRegister(
                method === 'email'
                  ? { method: 'email', email: trimmed, password, code: code.trim() }
                  : { method: 'phone', phone: trimmed, code: code.trim() }
              )
            : await onlineLogin(
                method === 'email'
                  ? { method: 'email', email: trimmed, password }
                  : { method: 'phone', phone: trimmed, code: code.trim() }
              );
        if (result.success === false) {
          showError(errorKey(result.code));
          return;
        }
        // 桥接 + 跳转：onSuccess 返回 Promise<boolean>；false 或抛错则显示
        // 可见错误（而不是永远停留在"正在跳转..."成功提示 — BUG-002 复发）。
        setMessage({ type: 'success', text: t('login.online.success') });
        try {
          const ok = await onSuccess?.();
          if (ok === false) {
            // 带默认值：缺失 online 段的 locale 也能显示可读错误。
            setMessage({ type: 'error', text: t('login.online.errors.bridgeFailed', { defaultValue: '登录成功，但进入应用失败，请重试。' }) });
          }
        } catch {
          setMessage({ type: 'error', text: t('login.online.errors.bridgeFailed', { defaultValue: '登录成功，但进入应用失败，请重试。' }) });
        }
      } finally {
        setLoading(false);
      }
    },
    [code, method, mode, onSuccess, onlineLogin, onlineRegister, password, showError, t, target]
  );

  const needCode = method === 'phone' || mode === 'register';
  const needPassword = method === 'email';

  return (
    <form className='login-page__form' onSubmit={handleSubmit}>
      {/* Email / phone method switch */}
      <div className='login-page__method-tabs' role='tablist'>
        <button
          type='button'
          role='tab'
          aria-selected={method === 'email'}
          className={`login-page__method-tab${method === 'email' ? ' login-page__method-tab--active' : ''}`}
          onClick={() => setMethod('email')}
        >
          {t('login.online.methodEmail')}
        </button>
        <button
          type='button'
          role='tab'
          aria-selected={method === 'phone'}
          className={`login-page__method-tab${method === 'phone' ? ' login-page__method-tab--active' : ''}`}
          onClick={() => setMethod('phone')}
        >
          {t('login.online.methodPhone')}
        </button>
      </div>

      {/* Account (email/phone) */}
      <div className='login-page__form-item'>
        <label className='login-page__label' htmlFor='online-target'>
          {method === 'email' ? t('login.online.methodEmail') : t('login.online.methodPhone')}
        </label>
        <div className='login-page__input-wrapper'>
          <input
            ref={targetRef}
            id='online-target'
            name='target'
            className='login-page__input'
            type={method === 'email' ? 'email' : 'tel'}
            placeholder={method === 'email' ? t('login.online.emailPlaceholder') : t('login.online.phonePlaceholder')}
            autoComplete={method === 'email' ? 'email' : 'tel'}
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            aria-required='true'
          />
        </div>
      </div>

      {/* Password (email accounts) */}
      {needPassword && (
        <div className='login-page__form-item'>
          <label className='login-page__label' htmlFor='online-password'>
            {t('login.online.password')}
          </label>
          <div className='login-page__input-wrapper'>
            <input
              id='online-password'
              name='password'
              className='login-page__input'
              type='password'
              placeholder={t('login.online.passwordPlaceholder')}
              autoComplete='current-password'
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-required='true'
            />
          </div>
        </div>
      )}

      {/* Verification code (phone login + all register) */}
      {needCode && (
        <div className='login-page__form-item'>
          <label className='login-page__label' htmlFor='online-code'>
            {t('login.online.code')}
          </label>
          <div className='login-page__input-wrapper login-page__input-wrapper--code'>
            <input
              id='online-code'
              name='code'
              className='login-page__input'
              type='text'
              inputMode='numeric'
              maxLength={6}
              placeholder={t('login.online.codePlaceholder')}
              autoComplete='one-time-code'
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
              aria-required='true'
            />
            <button
              type='button'
              className='login-page__send-code'
              disabled={sending || countdown > 0}
              onClick={() => void handleSendCode()}
            >
              {countdown > 0 ? t('login.online.resendIn', { seconds: countdown }) : t('login.online.sendCode')}
            </button>
          </div>
        </div>
      )}

      <button type='submit' className='login-page__submit' disabled={loading}>
        {loading && <span className='login-page__spinner' />}
        <span>
          {loading
            ? t('login.online.submitting')
            : mode === 'register'
              ? t('login.online.modeRegister')
              : t('login.online.modeLogin')}
        </span>
      </button>

      <div className='login-page__mode-switch'>
        {mode === 'login' ? (
          <button type='button' className='login-page__link' onClick={() => setMode('register')}>
            {t('login.online.toRegister')}
          </button>
        ) : (
          <button type='button' className='login-page__link' onClick={() => setMode('login')}>
            {t('login.online.toLogin')}
          </button>
        )}
      </div>

      {onAdminLogin && (
        <div className='login-page__dev-entry'>
          <button type='button' className='login-page__link' onClick={onAdminLogin}>
            {t('login.admin.loginTitle')}
          </button>
        </div>
      )}

      <div
        role='alert'
        aria-live='polite'
        className={`login-page__message ${message ? 'login-page__message--visible' : ''} ${message ? (message.type === 'success' ? 'login-page__message--success' : 'login-page__message--error') : ''}`}
        hidden={!message}
      >
        {message?.text}
      </div>
    </form>
  );
};

export default OnlineLoginForm;
