/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * ChangelogModal — 更新日志弹窗：展示各版本的真实更新记录（About 页「更新日志」）。
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import ModalWrapper from '@renderer/components/base/ModalWrapper';

import { CHANGELOG } from '@/renderer/assets/docs/changelog';

interface ChangelogModalProps {
  visible: boolean;
  onCancel: () => void;
}

const ChangelogModal: React.FC<ChangelogModalProps> = ({ visible, onCancel }) => {
  const { t } = useTranslation();

  return (
    <ModalWrapper
      visible={visible}
      onCancel={onCancel}
      title={t('settings.updateLog', { defaultValue: '更新日志' })}
      className='changelog-modal'
      style={{ width: 640 }}
    >
      <div className='max-h-[70vh] overflow-y-auto px-4px py-8px'>
        {CHANGELOG.map((entry) => (
          <div key={entry.version} className='mb-20px last:mb-0'>
            <div className='flex items-center gap-8px mb-6px'>
              <span className='px-8px py-2px rd-6px text-12px font-600 bg-fill-2 text-t-primary'>
                v{entry.version}
              </span>
              <span className='text-12px text-t-tertiary'>{entry.date}</span>
            </div>
            <ul className='m-0 pl-18px text-13px leading-5 text-t-secondary space-y-4px'>
              {entry.items.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </ModalWrapper>
  );
};

export default ChangelogModal;
