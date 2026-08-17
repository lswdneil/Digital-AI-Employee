/**
 * @license
 * Copyright 2025 SPEC 1# (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

import { Empty } from '@arco-design/web-react';
import { PlayCycle } from '@icon-park/react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import styles from './index.module.css';

/**
 * Hands-Free (无人类参与模式) — entry page skeleton.
 *
 * Tasks in this mode run fully automatically, from start to finish,
 * without human confirmation or intervention.
 */
const HandsFreePage: React.FC = () => {
  const { t } = useTranslation();

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div className={styles.headerTitleRow}>
          <div className={styles.titleRow}>
            <span className={styles.titleIcon}>
              <PlayCycle theme='outline' size='20' />
            </span>
            <span className={styles.title}>{t('handsFree.title')}</span>
          </div>
        </div>
        <div className={styles.desc}>{t('handsFree.description')}</div>
      </div>

      <div className='bg-[var(--color-bg-2)] rd-12px border-1 border-solid border-arco-2 px-20px py-32px'>
        <Empty description={t('handsFree.empty')} />
        <div className={styles.emptyHint}>{t('handsFree.emptyHint')}</div>
      </div>
    </div>
  );
};

export default HandsFreePage;
