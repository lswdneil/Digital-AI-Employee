/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * Email assistant card — Pro-gated entry for configuring the mail account(s)
 * the employee agent uses (IMAP/SMTP). Credentials are persisted through the
 * secure storage bridge (safeStorage on desktop), never into MCP configs or
 * logs. Supports multiple accounts; the email page (邮箱) consumes the same
 * store for chat/review/send.
 */

import { Button, Form, Input, Message, Tag, Tooltip } from '@arco-design/web-react';
import { Delete, Lock, Mail, Plus } from '@icon-park/react';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFeatureGate } from '@/renderer/hooks/useFeatureGate';
import { ipcBridge } from '@/common';
import type { IEmailAccountPublic } from '@/common/adapter/ipcBridge';

interface EmailAssistantCardProps {
  message: ReturnType<typeof import('@arco-design/web-react').Message.useMessage>[0];
}

const EmailAssistantCard: React.FC<EmailAssistantCardProps> = ({ message }) => {
  const { t } = useTranslation();
  const gate = useFeatureGate();
  const allowed = gate.canUse('email');

  const [accounts, setAccounts] = useState<IEmailAccountPublic[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<string>('');
  const [form] = Form.useForm<{
    email: string;
    password: string;
    imapHost: string;
    smtpHost: string;
    fullName?: string;
  }>();

  const loadAccounts = useCallback(async () => {
    try {
      const list = await ipcBridge.email.listAccounts.invoke();
      setAccounts(Array.isArray(list) ? list : []);
    } catch {
      setAccounts([]);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadAccounts().finally(() => {
      if (!cancelled) setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [loadAccounts]);

  const handleSave = useCallback(async () => {
    try {
      const values = await form.validate();
      setSaving(true);
      await ipcBridge.email.saveAccount.invoke({
        email: values.email.trim(),
        password: values.password,
        imapHost: (values.imapHost || '').trim(),
        smtpHost: (values.smtpHost || '').trim(),
        fullName: values.fullName?.trim() || undefined,
      });
      form.resetFields();
      await loadAccounts();
      message.success?.(t('settings.emailAssistantSaved'));
    } catch (e) {
      // Form validation failure — the field rules already surfaced it.
      if (e && typeof e === 'object' && 'errorFields' in (e as object)) return;
      message.error?.(t('settings.emailAssistantSaveFailed'));
    } finally {
      setSaving(false);
    }
  }, [form, message, t, loadAccounts]);

  const handleRemove = useCallback(
    async (id: string) => {
      setRemoving(id);
      try {
        await ipcBridge.email.removeAccount.invoke({ id });
        await loadAccounts();
      } finally {
        setRemoving('');
      }
    },
    [loadAccounts]
  );

  return (
    <div className='flex flex-col gap-12px px-16px py-16px bg-2 rd-12px border-1 border-solid border-arco-2'>
      <div className='flex items-center justify-between'>
        <span className='flex items-center gap-8px text-14px text-t-primary'>
          <Mail size='14' />
          {t('settings.emailAssistant')}
        </span>
        {!allowed ? (
          <Tooltip content={t('settings.emailAssistantProOnly')}>
            <Tag color='gray' icon={<Lock size='12' />}>
              Pro
            </Tag>
          </Tooltip>
        ) : accounts.length > 0 ? (
          <Tag color='green'>{accounts.length} 账户</Tag>
        ) : (
          <Tag>{t('settings.emailAssistantNotConfigured')}</Tag>
        )}
      </div>

      {!allowed ? (
        <div className='text-13px text-t-tertiary'>{t('settings.emailAssistantProOnly')}</div>
      ) : !loaded ? null : (
        <>
          {/* Account list */}
          {accounts.length > 0 && (
            <div className='flex flex-col gap-8px'>
              {accounts.map((a) => (
                <div
                  key={a.id}
                  className='flex items-center gap-8px px-12px py-8px rd-8px bg-fill-1 border-1 border-solid border-2'
                >
                  <span className='text-13px text-t-primary truncate flex-1'>{a.email}</span>
                  <span className='text-11px text-t-tertiary'>
                    {a.imapHost && `IMAP ${a.imapHost}`}
                    {a.smtpHost && ` · SMTP ${a.smtpHost}`}
                  </span>
                  <Button
                    size='mini'
                    status='danger'
                    icon={<Delete size='12' />}
                    loading={removing === a.id}
                    onClick={() => void handleRemove(a.id)}
                  />
                </div>
              ))}
            </div>
          )}

          {accounts.length === 0 && (
            <div className='text-13px text-t-tertiary'>{t('settings.emailAssistantHint')}</div>
          )}

          {/* Add account form */}
          <div className='text-13px font-500 text-t-secondary mt-4px'>
            {t('settings.emailAssistantAddAnother', { defaultValue: '添加账户' })}
          </div>
          <Form form={form} layout='vertical' autoComplete='off'>
            <Form.Item
              field='email'
              label={t('settings.emailAssistantEmail')}
              rules={[{ required: true, type: 'email' }]}
            >
              <Input placeholder='you@example.com' />
            </Form.Item>
            <Form.Item
              field='password'
              label={t('settings.emailAssistantPassword')}
              rules={[{ required: true }]}
            >
              <Input.Password placeholder='••••••••' autoComplete='new-password' />
            </Form.Item>
            <div className='grid grid-cols-2 gap-12px'>
              <Form.Item
                field='imapHost'
                label={t('settings.emailAssistantImapHost')}
                rules={[{ required: true }]}
              >
                <Input placeholder='imap.example.com' />
              </Form.Item>
              <Form.Item
                field='smtpHost'
                label={t('settings.emailAssistantSmtpHost')}
                rules={[{ required: true }]}
              >
                <Input placeholder='smtp.example.com' />
              </Form.Item>
            </div>
            <Form.Item field='fullName' label={t('settings.emailAssistantFullName')}>
              <Input placeholder={t('settings.emailAssistantFullNamePlaceholder')} />
            </Form.Item>
          </Form>
          <div className='flex items-center gap-8px'>
            <Button type='primary' size='small' icon={<Plus />} loading={saving} onClick={() => void handleSave()}>
              {t('settings.emailAssistantSave')}
            </Button>
          </div>
        </>
      )}
    </div>
  );
};

export default EmailAssistantCard;
