import type { ModalProps } from '@arco-design/web-react';
import { Button, Modal } from '@arco-design/web-react';
import { Close } from '@icon-park/react';
import React from 'react';
import { useTranslation } from 'react-i18next';

interface ModalWrapperProps extends Omit<ModalProps, 'title'> {
  children?: React.ReactNode;
  title?: React.ReactNode;
  showCustomClose?: boolean;
  /** 默认「确定」按钮文案（未传 footer 且未传 onOk 时生效）。 */
  okText?: React.ReactNode;
}

const ModalWrapper: React.FC<ModalWrapperProps> = ({
  children,
  title,
  showCustomClose = true,
  onCancel,
  okText,
  footer,
  onOk,
  className = '',
  ...props
}) => {
  const { t } = useTranslation();
  // 未自定义 footer 且未提供 onOk 的纯展示弹窗：默认只给「确定」按钮
  // （点确定即关闭）。避免 Arco 默认的「确定+取消」双按钮且确定无响应。
  const effectiveFooter = footer !== undefined ? footer : onOk !== undefined ? undefined : (
    <div className='flex justify-end pt-8px'>
      <Button type='primary' onClick={onCancel}>
        {okText ?? t('common.confirm', { defaultValue: '确定' })}
      </Button>
    </div>
  );

  return (
    <Modal {...props} title={null} closable={false} onCancel={onCancel} footer={effectiveFooter} className={`specai-modal ${className}`}>
      <div>
        {showCustomClose && title && (
          <div className='specai-modal-header'>
            <h3 className='specai-modal-title'>{title}</h3>
            <button onClick={onCancel} className='specai-modal-close-btn'>
              <Close size={20} fill='var(--text-2)' />
            </button>
          </div>
        )}
        {children}
      </div>
    </Modal>
  );
};

export default ModalWrapper;
