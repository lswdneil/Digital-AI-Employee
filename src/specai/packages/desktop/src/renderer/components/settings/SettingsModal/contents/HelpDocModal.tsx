/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * HelpDocModal — 帮助文档弹窗：展示打包进应用的帮助文档（Markdown 源，TS 模块导出）。
 * Renders the bundled help content via MarkdownView.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import ModalWrapper from '@renderer/components/base/ModalWrapper';
import MarkdownView from '@/renderer/components/Markdown';

import { HELP_DOC_ZH_CN } from '@/renderer/assets/docs/help.zh-CN';

interface HelpDocModalProps {
  visible: boolean;
  onCancel: () => void;
}

const HELP_DOCS: Record<string, string> = {
  'zh-CN': HELP_DOC_ZH_CN,
  'zh-TW': HELP_DOC_ZH_CN,
};

const HelpDocModal: React.FC<HelpDocModalProps> = ({ visible, onCancel }) => {
  const { t, i18n } = useTranslation();
  const langKey = i18n.language || 'zh-CN';
  const content = HELP_DOCS[langKey] ?? HELP_DOC_ZH_CN;

  return (
    <ModalWrapper
      visible={visible}
      onCancel={onCancel}
      title={t('settings.helpDocumentation', { defaultValue: '帮助文档' })}
      className='help-doc-modal'
      style={{ width: 640 }}
    >
      <div className='max-h-[70vh] overflow-y-auto px-4px py-8px text-14px leading-6 text-t-primary'>
        <MarkdownView>{content}</MarkdownView>
      </div>
    </ModalWrapper>
  );
};

export default HelpDocModal;
