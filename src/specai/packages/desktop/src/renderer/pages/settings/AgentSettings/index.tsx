/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import AgentModalContent from '@/renderer/components/settings/SettingsModal/contents/AgentModalContent';
import SettingsPageWrapper from '../components/SettingsPageWrapper';

const AgentSettings: React.FC = () => {
  const { t } = useTranslation();
  return (
    <SettingsPageWrapper title={t('settings.agents', { defaultValue: 'Agents' })}>
      <AgentModalContent />
    </SettingsPageWrapper>
  );
};

export default AgentSettings;
