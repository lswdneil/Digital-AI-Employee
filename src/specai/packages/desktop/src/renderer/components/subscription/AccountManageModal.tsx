/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * AccountManageModal — spec-ai.cn 云端账号管理（APP-API.md §2.5-2.6）。
 *
 * 提供：修改密码、绑定/换绑第二身份（邮箱/手机）、撤销全部会话、
 * 注销账号。仅对在线账号（token 存在）开放；本地开发者账号隐藏入口。
 */

import { Button, Form, Input, Message, Popconfirm, Radio } from '@arco-design/web-react';
import { Close, DeleteOne, Lock, Refresh } from '@icon-park/react';
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import AionModal from '@renderer/components/base/AionModal';
import {
  SpecAiError,
  bindIdentity,
  changePassword,
  deactivateAccount,
  revokeAllSessions,
  sendCode,
} from '@/common/specai';
import type { SpecAiAuthMethod } from '@/common/specai';
import { useOnlineAuth } from '@renderer/hooks/context/OnlineAuthContext';
import styles from './AccountManageModal.module.css';

interface AccountManageModalProps {
  visible: boolean;
  onClose: () => void;
}

const FormItem = Form.Item;

const AccountManageModal: React.FC<AccountManageModalProps> = ({ visible, onClose }) => {
  const { t } = useTranslation();
  const { token, user, onlineLogout } = useOnlineAuth();

  const [tab, setTab] = useState<'password' | 'bind' | 'danger'>('password');
  const [submitting, setSubmitting] = useState(false);
  const [codeCountdown, setCodeCountdown] = useState(0);

  // change password
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // bind second identity
  const [bindMethod, setBindMethod] = useState<SpecAiAuthMethod>('phone');
  const [bindTarget, setBindTarget] = useState('');
  const [bindCode, setBindCode] = useState('');

  const isEmailAccount = user?.email != null;

  const startCountdown = () => {
    setCodeCountdown(60);
    const timer = window.setInterval(() => {
      setCodeCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const handleSendBindCode = async () => {
    if (!bindTarget.trim()) {
      Message.warning(t('login.online.errors.targetRequired'));
      return;
    }
    try {
      await sendCode(bindTarget.trim(), 'bind');
      Message.success(t('login.online.sendCode', { defaultValue: 'Verification code sent' }));
      startCountdown();
    } catch (error) {
      Message.error(error instanceof SpecAiError ? error.message : String(error));
    }
  };

  const handleChangePassword = async () => {
    if (!oldPassword || !newPassword) {
      Message.warning(t('login.online.errors.passwordRequired'));
      return;
    }
    if (newPassword.length < 8) {
      Message.warning(t('login.online.errors.passwordTooShort'));
      return;
    }
    if (!token) return;
    setSubmitting(true);
    try {
      await changePassword(oldPassword, newPassword, token);
      Message.success(t('accountManage.passwordChanged'));
      setOldPassword('');
      setNewPassword('');
    } catch (error) {
      Message.error(error instanceof SpecAiError ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBind = async () => {
    if (!bindTarget.trim() || !bindCode.trim()) {
      Message.warning(t('login.online.errors.targetRequired'));
      return;
    }
    if (!token) return;
    setSubmitting(true);
    try {
      const params = bindMethod === 'email'
        ? { method: 'email' as const, email: bindTarget.trim(), code: bindCode.trim() }
        : { method: 'phone' as const, phone: bindTarget.trim(), code: bindCode.trim() };
      await bindIdentity(params, token);
      Message.success(t('accountManage.bound'));
      setBindTarget('');
      setBindCode('');
    } catch (error) {
      Message.error(error instanceof SpecAiError ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeAll = async () => {
    if (!token) return;
    setSubmitting(true);
    try {
      await revokeAllSessions(token);
      Message.success(t('accountManage.sessionsRevoked'));
      // All tokens invalid — force logout to clear the local session.
      await onlineLogout();
      onClose();
    } catch (error) {
      Message.error(error instanceof SpecAiError ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeactivate = async () => {
    if (!token) return;
    setSubmitting(true);
    try {
      const params = isEmailAccount
        ? { password: oldPassword || 'invalid-pw-placeholder' }
        : { code: bindCode || 'invalid-code-placeholder' };
      // For safety require re-entry: email needs current password.
      if (isEmailAccount && !oldPassword) {
        Message.warning(t('accountManage.deactivateNeedsPassword'));
        setSubmitting(false);
        return;
      }
      await deactivateAccount(params as { password: string } | { code: string }, token);
      Message.success(t('accountManage.deactivated'));
      await onlineLogout();
      onClose();
    } catch (error) {
      Message.error(error instanceof SpecAiError ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  };

  const tabButton = (key: 'password' | 'bind' | 'danger', label: string) => (
    <button
      type='button'
      className={`${styles.tabBtn} ${tab === key ? styles.tabBtnActive : ''}`}
      onClick={() => setTab(key)}
    >
      {label}
    </button>
  );

  return (
    <AionModal
      visible={visible}
      onCancel={onClose}
      className='account-manage-modal'
      style={{ width: 520 }}
      wrapStyle={{ zIndex: 10000 }}
      maskStyle={{ zIndex: 9999 }}
      unmountOnExit={false}
      contentStyle={{ background: 'var(--dialog-fill-0)', padding: 0, overflow: 'hidden', borderRadius: 16 }}
      header={{
        render: () => (
          <div className='flex items-center justify-between border-b-1 border-solid border-2 bg-dialog-fill-0 px-24px py-18px'>
            <h3 className='m-0 flex items-center gap-8px text-16px font-600 text-t-primary'>
              <Lock theme='filled' size='18' fill='var(--primary)' />
              {t('accountManage.title')}
            </h3>
            <Button
              type='text'
              icon={<Close size='18' fill='currentColor' className='text-t-secondary' />}
              onClick={onClose}
              className='!h-28px !w-28px !min-w-28px !p-0 !rd-8px hover:!bg-fill-2'
            />
          </div>
        ),
      }}
      footer={null}
    >
      <div className='px-24px py-20px'>
        <div className={styles.tabs}>
          {tabButton('password', t('accountManage.tabPassword'))}
          {tabButton('bind', t('accountManage.tabBind'))}
          {tabButton('danger', t('accountManage.tabDanger'))}
        </div>

        {tab === 'password' && (
          <Form layout='vertical' className={styles.form}>
            <FormItem label={t('accountManage.oldPassword')}>
              <Input.Password value={oldPassword} onChange={setOldPassword} placeholder={t('accountManage.oldPasswordPlaceholder')} />
            </FormItem>
            <FormItem label={t('accountManage.newPassword')}>
              <Input.Password value={newPassword} onChange={setNewPassword} placeholder={t('accountManage.newPasswordPlaceholder')} />
            </FormItem>
            <Button type='primary' loading={submitting} onClick={() => void handleChangePassword()} className='w-full' style={{ borderRadius: 8 }}>
              {t('accountManage.changePassword')}
            </Button>
          </Form>
        )}

        {tab === 'bind' && (
          <Form layout='vertical' className={styles.form}>
            <FormItem label={t('accountManage.bindMethod')}>
              <Radio.Group value={bindMethod} onChange={setBindMethod} type='button'>
                <Radio value='phone'>{t('login.online.methodPhone')}</Radio>
                <Radio value='email'>{t('login.online.methodEmail')}</Radio>
              </Radio.Group>
            </FormItem>
            <FormItem label={bindMethod === 'email' ? t('login.online.emailPlaceholder') : t('login.online.phonePlaceholder')}>
              <Input value={bindTarget} onChange={setBindTarget} placeholder={bindMethod === 'email' ? 'name@example.com' : t('login.online.phonePlaceholder')} />
            </FormItem>
            <FormItem label={t('login.online.code')}>
              <div className='flex gap-8px'>
                <Input value={bindCode} onChange={setBindCode} placeholder={t('login.online.codePlaceholder')} />
                <Button disabled={codeCountdown > 0} onClick={() => void handleSendBindCode()} style={{ borderRadius: 8 }}>
                  {codeCountdown > 0 ? t('login.online.resendIn', { seconds: codeCountdown }) : t('login.online.sendCode')}
                </Button>
              </div>
            </FormItem>
            <Button type='primary' loading={submitting} onClick={() => void handleBind()} className='w-full' style={{ borderRadius: 8 }}>
              {t('accountManage.bind')}
            </Button>
          </Form>
        )}

        {tab === 'danger' && (
          <div className={styles.dangerZone}>
            <div className={styles.dangerRow}>
              <div className='flex items-center gap-8px'>
                <Refresh theme='outline' size='16' fill='currentColor' />
                <span className='text-13px font-500'>{t('accountManage.revokeAll')}</span>
              </div>
              <Popconfirm title={t('accountManage.revokeAllConfirm')} onOk={() => void handleRevokeAll()}>
                <Button status='warning' size='small' style={{ borderRadius: 8 }}>{t('accountManage.revokeAllBtn')}</Button>
              </Popconfirm>
            </div>
            <div className={styles.dangerRow}>
              <div className='flex items-center gap-8px'>
                <DeleteOne theme='outline' size='16' fill='currentColor' />
                <span className='text-13px font-500'>{t('accountManage.deactivate')}</span>
              </div>
              {isEmailAccount ? (
                <div className='flex items-center gap-8px'>
                  <Input.Password value={oldPassword} onChange={setOldPassword} placeholder={t('accountManage.passwordForDeactivate')} style={{ width: 180 }} />
                  <Popconfirm title={t('accountManage.deactivateConfirm')} onOk={() => void handleDeactivate()}>
                    <Button status='danger' size='small' loading={submitting} style={{ borderRadius: 8 }}>{t('accountManage.deactivateBtn')}</Button>
                  </Popconfirm>
                </div>
              ) : (
                <Popconfirm title={t('accountManage.deactivateConfirm')} onOk={() => void handleDeactivate()}>
                  <Button status='danger' size='small' loading={submitting} style={{ borderRadius: 8 }}>{t('accountManage.deactivateBtn')}</Button>
                </Popconfirm>
              )}
            </div>
          </div>
        )}
      </div>
    </AionModal>
  );
};

export default AccountManageModal;
