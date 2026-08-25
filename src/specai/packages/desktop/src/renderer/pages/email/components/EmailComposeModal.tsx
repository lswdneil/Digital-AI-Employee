/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * EmailComposeModal — compose/reply form with in-page authorization.
 * Sending is a two-step action: fill the form → confirm in the modal →
 * SMTP via POST /api/email/:accountId/send (the backend refuses without an
 * authenticated user). No message leaves the app without this explicit step.
 */

import { Button, Form, Input, Message, Modal } from '@arco-design/web-react';
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ipcBridge } from '@/common';

interface EmailComposeModalProps {
  visible: boolean;
  accountId: string;
  /** Prefill from "reply to <from>" — subject/target */
  initial?: { to?: string; subject?: string };
  onClose: () => void;
  onSent?: () => void;
}

const EmailComposeModal: React.FC<EmailComposeModalProps> = ({ visible, accountId, initial, onClose, onSent }) => {
  const { t } = useTranslation();
  const [form] = Form.useForm<{ to: string; subject: string; text: string }>();
  const [sending, setSending] = useState(false);

  // Reset the form whenever the modal opens (or prefill changes)
  React.useEffect(() => {
    if (visible) {
      form.setFieldsValue({
        to: initial?.to ?? '',
        subject: initial?.subject ?? '',
        text: '',
      });
    }
  }, [visible, initial, form]);

  const handleSend = useCallback(async () => {
    try {
      const values = await form.validate();
      setSending(true);
      const res = await ipcBridge.email.send.invoke({
        accountId,
        to: values.to.trim(),
        subject: values.subject.trim(),
        text: values.text,
      });
      if (res?.ok) {
        Message.success(t('email.composeSent', { defaultValue: '邮件已发送' }));
        onClose();
        onSent?.();
      } else {
        Message.error(res?.error || t('email.composeFailed', { defaultValue: '发送失败' }));
      }
    } catch (e) {
      // Form validation failed — field rules already surfaced the error
      if (e && typeof e === 'object' && 'errorFields' in (e as object)) return;
      Message.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }, [form, accountId, onClose, onSent, t]);

  return (
    <Modal
      visible={visible}
      onCancel={onClose}
      title={t('email.composeTitle', { defaultValue: '写邮件' })}
      footer={
        <div className='flex items-center gap-8px'>
          <Button onClick={onClose}>{t('email.composeCancel', { defaultValue: '取消' })}</Button>
          <Button type='primary' loading={sending} onClick={() => void handleSend()}>
            {t('email.composeConfirmSend', { defaultValue: '确认发送' })}
          </Button>
        </div>
      }
      style={{ width: 560 }}
    >
      <Form form={form} layout='vertical' autoComplete='off'>
        <Form.Item
          field='to'
          label={t('email.composeTo', { defaultValue: '收件人' })}
          rules={[{ required: true, type: 'email' }]}
        >
          <Input placeholder='name@example.com' />
        </Form.Item>
        <Form.Item field='subject' label={t('email.composeSubject', { defaultValue: '主题' })} rules={[{ required: true }]}>
          <Input placeholder={t('email.composeSubjectPlaceholder', { defaultValue: '邮件主题' })} />
        </Form.Item>
        <Form.Item field='text' label={t('email.composeBody', { defaultValue: '正文' })} rules={[{ required: true }]}>
          <Input.TextArea autoSize={{ minRows: 6, maxRows: 12 }} placeholder={t('email.composeBodyPlaceholder', { defaultValue: '正文内容…' })} />
        </Form.Item>
      </Form>
      <div className='text-12px text-t-tertiary'>
        {t('email.composeAuthHint', { defaultValue: '发送前请在页面内确认，邮件将通过你的 SMTP 账户发出。' })}
      </div>
    </Modal>
  );
};

export default EmailComposeModal;
