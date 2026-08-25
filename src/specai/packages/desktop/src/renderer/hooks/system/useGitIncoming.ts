/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * useGitIncoming — listens for `git.incoming` events (new PRs / pushed
 * branches detected by the twice-daily GitSyncService) and surfaces an
 * in-app notification asking the user to verify authenticity and approve a
 * technical plan. Per the project's working principles, code changes only
 * happen after the user reviews and approves.
 */

import { Notification } from '@arco-design/web-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ipcBridge } from '@/common';
import type { IGitIncomingEvent } from '@/common/adapter/ipcBridge';

export const useGitIncoming = () => {
  const { t } = useTranslation();

  useEffect(() => {
    return ipcBridge.git.incoming.on((evt: IGitIncomingEvent) => {
      const { summary, count } = evt;
      Notification.warning({
        title: t('git.incomingTitle', { defaultValue: 'GitHub 有新的提交/PR' }),
        content: `${t('git.incomingCount', { count })}\n${summary}\n${t('git.incomingApproveHint', {
          defaultValue: '请在确认真实性后决定技术方案（代码修改需你批准）',
        })}`,
        duration: 12000,
        closable: true,
      });
    });
  }, [t]);
};
