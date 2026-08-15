/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IMessagePermission } from '@/common/chat/chatLib';
import { ipcBridge } from '@/common';
import { Button, Radio, Typography } from '@arco-design/web-react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './MessagePermission.module.css';

const { Text } = Typography;

interface MessagePermissionProps {
  message: IMessagePermission;
}

const actionIcons: Record<string, string> = {
  exec: '⚡',
  edit: '✏️',
  info: '📋',
  mcp: '🔌',
};

const MessagePermission: React.FC<MessagePermissionProps> = React.memo(({ message }) => {
  const { t } = useTranslation();
  const { options = [], description, title, action, call_id, command_type } = message.content || {};

  const [selected, setSelected] = useState<string | null>(null);
  const [isResponding, setIsResponding] = useState(false);
  const [hasResponded, setHasResponded] = useState(false);

  const icon = actionIcons[action || ''] || '🔔';
  const displayTitle = title || description || t('messages.permissionRequest');

  const handleConfirm = async () => {
    if (hasResponded || !selected) return;

    setIsResponding(true);
    try {
      const always_allow = selected === 'proceed_always';
      await ipcBridge.conversation.confirmation.confirm.invoke({
        conversation_id: message.conversation_id,
        call_id,
        msg_id: message.msg_id || '',
        data: { value: selected },
        always_allow,
      });
      setHasResponded(true);
    } catch (error) {
      console.error('Error confirming permission:', error);
    } finally {
      setIsResponding(false);
    }
  };

  return (
    <div className={styles.panel} data-testid='message-permission-card'>
      <div className={styles.head}>
        <span className={styles.headIcon}>{icon}</span>
        <span>{displayTitle}</span>
      </div>
      <div className={styles.body}>
        {command_type && (
          <div>
            <div className={styles.commandLabel}>{t('messages.command')}</div>
            <div className={styles.command}>{command_type}</div>
          </div>
        )}
        {description && description !== displayTitle && <div className={styles.description}>{description}</div>}
        {!hasResponded && (
          <>
            <div className={styles.actions}>
              <div className={styles.commandLabel}>{t('messages.chooseAction')}</div>
              <Radio.Group direction='vertical' size='mini' value={selected} onChange={setSelected}>
                {options.length > 0 ? (
                  options.map((option, index) => (
                    <div
                      key={String(option.value) || `option_${index}`}
                      data-testid={`message-permission-option-${String(option.value) || `option_${index}`}`}
                    >
                      <Radio value={String(option.value)}>
                        {t(option.label, { ...option.params, defaultValue: option.label })}
                      </Radio>
                    </div>
                  ))
                ) : (
                  <Text type='secondary'>{t('messages.noOptionsAvailable')}</Text>
                )}
              </Radio.Group>
            </div>
            <div>
              <Button
                type='primary'
                size='mini'
                disabled={!selected || isResponding}
                onClick={handleConfirm}
                data-testid='message-permission-confirm'
              >
                {isResponding ? t('messages.processing') : t('messages.confirm')}
              </Button>
            </div>
          </>
        )}
        {hasResponded && <div className={styles.responded}>✓ {t('messages.responseSentSuccessfully')}</div>}
      </div>
    </div>
  );
});

export default MessagePermission;
