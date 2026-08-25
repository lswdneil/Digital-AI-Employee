/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Email assistant card — Pro-gated entry for configuring the mail account the
 * employee agent uses (IMAP/SMTP). Credentials are persisted through the
 * secure storage bridge (safeStorage on desktop), never into MCP configs or
 * logs. The MCP server wiring + notifications ship in a later phase.
 */

import { Button, Form, Input, Message, Tag, Tooltip } from '@arco-design/web-react';
import { Lock, Mail } from '@icon-park/react';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFeatureGate } from '@/renderer/hooks/useFeatureGate';
import {
  clearEmailCredentials,
  getEmailCredentials,
  saveEmailCredentials,
  type EmailCredentials,
} from '@/common/specai/emailCredentials';

interface EmailAssistantCardProps {
  message: ReturnType<typeof import('@arco-design/web-react').Message.useMessage>[0];
}

const EmailAssistantCard: React.FC<EmailAssistantCardProps> = ({ message }) => {
  const { t } = useTranslation();
  const gate = useFeatureGate();
  const allowed = gate.canUse('email');

  const [credentials, setCredentials] = useState<EmailCredentials | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm<EmailCredentials>();

  useEffect(() => {
    let cancelled = false;
    void getEmailCredentials()
      .then((c) => {
        if (cancelled) return;
        setCredentials(c);
        if (c) form.setFieldsValue(c);
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [form]);

  const handleSave = useCallback(async () => {
    try {
      const values = await form.validate();
      setSaving(true);
      await saveEmailCredentials({
        email: values.email.trim(),
        password: values.password,
        imapHost: (values.imapHost || '').trim(),
        smtpHost: (values.smtpHost || '').trim(),
        fullName: values.fullName?.trim() || undefined,
      });
      setCredentials({ ...values, email: values.email.trim() });
      message.success?.(t('settings.emailAssistantSaved'));
    } catch (e) {
      // Form validation failure — the field rules already surfaced it.
      if (e && typeof e === 'object' && 'errorFields' in (e as object)) return;
      message.error?.(t('settings.emailAssistantSaveFailed'));
    } finally {
      setSaving(false);
    }
  }, [form, message, t]);

  const handleClear = useCallback(async () => {
    await clearEmailCredentials();
    setCredentials(null);
    form.resetFields();
    message.success?.(t('settings.emailAssistantCleared'));
  }, [form, message, t]);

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
        ) : credentials?.email ? (
          <Tag color='green'>{credentials.email}</Tag>
        ) : (
          <Tag>{t('settings.emailAssistantNotConfigured')}</Tag>
        )}
      </div>

      {!allowed ? (
        <div className='text-13px text-t-tertiary'>{t('settings.emailAssistantProOnly')}</div>
      ) : !loaded ? null : (
        <>
          {!credentials?.email && (
            <div className='text-13px text-t-tertiary'>{t('settings.emailAssistantHint')}</div>
          )}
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
            <Button type='primary' size='small' loading={saving} onClick={() => void handleSave()}>
              {t('settings.emailAssistantSave')}
            </Button>
            {credentials?.email && (
              <Button size='small' status='danger' onClick={() => void handleClear()}>
                {t('settings.emailAssistantClear')}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default EmailAssistantCard;
