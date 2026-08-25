/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Notification } from '@arco-design/web-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ipcBridge } from '@/common';

/**
 * Listen for `email.newMail` events pushed by the main process email watcher
 * (REQ-004) and surface an in-app notification. WeChat push (Heimdallr) is a
 * later phase — the APP notification is the local fallback.
 */
export const useEmailNewMail = () => {
  const { t } = useTranslation();

  useEffect(() => {
    return ipcBridge.email.newMail.on((evt) => {
      const { mails, summary, count } = evt;
      const first = mails?.[0];
      const title = first ? first.subject : t('settings.emailNewMailTitle');
      const sender = first ? first.from : '';
      Notification.info({
        title,
        content: count > 1
          ? `${sender}\n${t('settings.emailNewMailMore', { count })}`
          : summary,
        duration: 8000,
        closable: true,
      });
    });
  }, [t]);
};
