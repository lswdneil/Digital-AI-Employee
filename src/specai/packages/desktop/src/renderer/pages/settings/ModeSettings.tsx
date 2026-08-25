/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import ModelModalContent from '@/renderer/components/settings/SettingsModal/contents/ModelModalContent';
import SettingsPageWrapper from './components/SettingsPageWrapper';

const ModeSettings: React.FC = () => {
  const { t } = useTranslation();
  return (
    <SettingsPageWrapper contentClassName='max-w-1100px' title={t('settings.model', { defaultValue: '模型' })}>
      <ModelModalContent />
    </SettingsPageWrapper>
  );
};

export default ModeSettings;
