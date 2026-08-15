/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IMessageAgentStatus } from '@/common/chat/chatLib';
import { Typography } from '@arco-design/web-react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import FeedbackButton from '@/renderer/components/base/FeedbackButton';
import { useConversationAgents } from '@/renderer/pages/conversation/hooks/useConversationAgents';
import classNames from 'classnames';
import styles from './MessageAgentStatus.module.css';

const { Text } = Typography;

interface MessageAgentStatusProps {
  message: IMessageAgentStatus;
}

/**
 * D+B 状态横幅 — 统一 agent 状态消息组件（ACP 系 agent：Claude/Qwen/Codex 等）。
 * 视觉：语义 token 底色 + 状态点（processing 呼吸动画）+ 等宽状态文案。
 */
const MessageAgentStatus: React.FC<MessageAgentStatusProps> = ({ message }) => {
  const { t } = useTranslation();
  const { backend, status, agent_name } = message.content;
  const { cliAgents } = useConversationAgents();

  // Resolve display name: agent_name (extension/custom) > detected agent name > capitalized backend
  const display_name =
    agent_name ||
    cliAgents.find((a) => a.backend === backend || a.agent_type === backend)?.name ||
    backend.charAt(0).toUpperCase() + backend.slice(1);

  // Hide disconnected status from historical messages (no longer emitted but may exist in DB)
  if ((status as string) === 'disconnected') return null;

  const isError = status === 'error';
  const isSuccess = status === 'connected' || status === 'authenticated' || status === 'session_active';
  const isProcessing = status === 'connecting' || status === 'session_active';

  const getStatusText = () => {
    switch (status) {
      case 'connecting':
        return t('acp.status.connecting', { agent: display_name });
      case 'connected':
        return t('acp.status.connected', { agent: display_name });
      case 'authenticated':
        return t('acp.status.authenticated', { agent: display_name });
      case 'session_active':
        return t('acp.status.session_active', { agent: display_name });
      case 'error':
        return t('acp.status.error');
      default:
        return t('acp.status.unknown');
    }
  };

  return (
    <div
      className={classNames(
        styles.banner,
        isError ? styles.bgError : isSuccess ? styles.bgSuccess : styles.bgProcessing
      )}
    >
      <span
        className={classNames(
          styles.dot,
          isError ? styles.dotError : isSuccess ? styles.dotSuccess : styles.dotProcessing
        )}
      />
      <Text className={styles.name}>{display_name}</Text>
      <span className={styles.statusText}>{getStatusText()}</span>
      <div className={styles.spacer} />
      {isError && <FeedbackButton module='conversation-session' />}
    </div>
  );
};

export default MessageAgentStatus;
