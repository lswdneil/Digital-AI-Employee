/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * ContactModal — 联系我们弹窗：展示邮箱与微信二维码联系方式。
 * UI 遵循系统统一风格（ModalWrapper + 语义 token + 卡片布局）。
 */

import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Message } from '@arco-design/web-react';
import { Copy, Mail } from '@icon-park/react';
import ModalWrapper from '@renderer/components/base/ModalWrapper';
import ChannelWeixinLogo from '@/renderer/assets/channel-logos/weixin.svg';

import wechatQr from '@/renderer/assets/contact/wechat-qr.jpg';

interface ContactModalProps {
  visible: boolean;
  onCancel: () => void;
}

const CONTACT_EMAIL = 'wd_alpha@163.com';

const ContactModal: React.FC<ContactModalProps> = ({ visible, onCancel }) => {
  const { t } = useTranslation();
  const [message, messageContext] = Message.useMessage();

  const handleCopyEmail = useCallback(() => {
    void navigator.clipboard
      ?.writeText(CONTACT_EMAIL)
      .then(() => message.success?.(t('settings.contactEmailCopied', { defaultValue: '邮箱已复制' })))
      .catch(() => message.error?.(t('common.failed', { defaultValue: 'Failed' })));
  }, [message, t]);

  return (
    <ModalWrapper
      visible={visible}
      onCancel={onCancel}
      title={t('settings.contactTitle', { defaultValue: '联系我们' })}
      className='contact-modal'
      style={{ width: 560 }}
    >
      {messageContext}
      <div className='flex flex-col gap-16px px-4px py-8px'>
        {/* Email card */}
        <div className='flex items-center gap-12px p-14px rd-10px bg-fill-2'>
          <div className='shrink-0 w-36px h-36px rd-8px flex items-center justify-center bg-primary-6/10 text-primary-6'>
            <Mail theme='outline' size='18' />
          </div>
          <div className='flex flex-col min-w-0 flex-1 gap-2px'>
            <span className='text-12px text-t-tertiary'>
              {t('settings.contactEmailLabel', { defaultValue: '邮箱' })}
            </span>
            <span className='text-14px font-500 text-t-primary select-all break-all'>{CONTACT_EMAIL}</span>
            <span className='text-11px text-t-tertiary'>
              {t('settings.contactEmailHint', { defaultValue: '发送邮件给我们，通常在 1-2 个工作日内回复' })}
            </span>
          </div>
          <button
            type='button'
            onClick={handleCopyEmail}
            className='shrink-0 flex items-center gap-4px px-10px py-6px rd-6px text-12px text-t-secondary bg-3 border-none cursor-pointer hover:text-primary-6 transition-colors'
          >
            <Copy theme='outline' size='13' />
            {t('settings.contactEmailCopy', { defaultValue: '复制邮箱' })}
          </button>
        </div>

        {/* WeChat QR card */}
        <div className='flex flex-col items-center gap-10px p-14px rd-10px bg-fill-2'>
          <div className='flex items-center gap-8px'>
            <img src={ChannelWeixinLogo} alt='' className='w-16px h-16px object-contain' />
            <span className='text-14px font-500 text-t-primary'>
              {t('settings.contactWechatLabel', { defaultValue: '微信' })}
            </span>
          </div>
          <img
            src={wechatQr}
            alt={t('settings.contactWechatLabel', { defaultValue: '微信' })}
            className='w-180px h-180px object-contain rd-8px bg-white p-6px'
          />
          <span className='text-12px text-t-tertiary text-center max-w-300px leading-5'>
            {t('settings.contactWechatHint', { defaultValue: '扫描二维码添加 1号员工 企业微信，随时联系' })}
          </span>
        </div>
      </div>
    </ModalWrapper>
  );
};

export default ContactModal;
