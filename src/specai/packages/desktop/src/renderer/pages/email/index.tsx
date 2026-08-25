/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * 邮件 (Email) — AI-native mailbox: multi-account mailbox + agent chat +
 * review timeline. Session-style page built on the existing conversation
 * infrastructure (persisted per-account chat history = 交互历史回顾).
 */

import { Button, Empty, Spin, Tabs, Tooltip } from '@arco-design/web-react';
import { Mail, Plus, Setting } from '@icon-park/react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ipcBridge } from '@/common';
import type { IEmailAccountPublic } from '@/common/adapter/ipcBridge';
import { useSettingsModal } from '@/renderer/components/settings/SettingsModal/useSettingsModal';
import TaskPanel from './components/TaskPanel';
import EmailChatPanel from './components/EmailChatPanel';
import ReviewTimeline from './components/ReviewTimeline';
import { isElectronDesktop } from '@/renderer/utils/platform';

const EmailPage: React.FC = () => {
  const { t } = useTranslation();
  const { tab = 'inbox' } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const { openSettings, settingsModal } = useSettingsModal();

  const [accounts, setAccounts] = useState<IEmailAccountPublic[] | null>(null);
  const [activeAccountId, setActiveAccountId] = useState<string>('');
  const [removingId, setRemovingId] = useState<string>('');

  const loadAccounts = useCallback(async () => {
    try {
      const list = await ipcBridge.email.listAccounts.invoke();
      setAccounts(Array.isArray(list) ? list : []);
    } catch {
      setAccounts([]);
    }
  }, []);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  // Auto-select the first account
  useEffect(() => {
    if (!accounts || accounts.length === 0) return;
    if (!accounts.some((a) => a.id === activeAccountId)) {
      setActiveAccountId(accounts[0].id);
    }
  }, [accounts, activeAccountId]);

  const handleRemoveAccount = useCallback(
    async (id: string) => {
      setRemovingId(id);
      try {
        await ipcBridge.email.removeAccount.invoke({ id });
        await loadAccounts();
        if (activeAccountId === id) setActiveAccountId('');
      } finally {
        setRemovingId('');
      }
    },
    [loadAccounts, activeAccountId]
  );

  const handleOpenSetup = useCallback(() => {
    // Jump to the "邮件助理" card inside 能力扩展 → MCP 配置 (tools tab).
    openSettings('tools');
  }, [openSettings]);

  const activeAccount = useMemo(
    () => accounts?.find((a) => a.id === activeAccountId) ?? null,
    [accounts, activeAccountId]
  );

  // ── Render ──
  const pageHeader = (
    <div className='shrink-0 flex items-center gap-12px px-24px h-56px border-b-1 border-solid border-2 bg-2 select-none'>
      <div className='flex items-center justify-center w-32px h-32px rd-8px bg-fill-2 overflow-hidden shrink-0'>
        <Mail theme='outline' size='18' />
      </div>
      <div className='flex flex-col min-w-0 flex-1'>
        <div className='text-14px font-600 text-t-primary leading-5 truncate'>{t('sider.email', { defaultValue: '邮箱' })}</div>
        <div className='text-11px text-t-tertiary leading-4 truncate'>
          {activeAccount ? activeAccount.email : t('email.pageNoAccount', { defaultValue: '未配置邮箱账户' })}
        </div>
      </div>
      <Tooltip content={t('email.pageAddAccount', { defaultValue: '添加邮箱账户' })} position='top'>
        <Button size='small' icon={<Plus />} style={{ height: 30 }} className='shrink-0' onClick={handleOpenSetup}>
          {t('email.pageAddAccount', { defaultValue: '添加账户' })}
        </Button>
      </Tooltip>
    </div>
  );

  // Loading
  if (accounts === null) {
    return (
      <div className='h-full w-full flex items-center justify-center bg-1'>
        <Spin />
      </div>
    );
  }

  // Empty state — no account configured yet → 添加邮箱账户
  if (accounts.length === 0) {
    return (
      <div className='h-full w-full flex flex-col bg-1'>
        {pageHeader}
        <div className='flex-1 min-h-0 flex flex-col items-center justify-center gap-16px px-24px'>
          <div className='w-64px h-64px rd-50% flex items-center justify-center bg-fill-2'>
            <Mail theme='outline' size='28' />
          </div>
          <div className='text-15px font-500 text-t-primary'>{t('email.pageNoAccount', { defaultValue: '还没有配置邮箱账户' })}</div>
          <div className='max-w-360px text-center text-13px text-t-tertiary leading-5'>
            {t('email.pageNoAccountHint', {
              defaultValue: '配置 IMAP/SMTP 后，1号员工可以读取、回复、整理你的邮件，并在收到新邮件时通知你。',
            })}
          </div>
          <Button type='primary' icon={<Plus />} onClick={handleOpenSetup}>
            {t('email.pageAddAccount', { defaultValue: '添加邮箱账户' })}
          </Button>
          <div className='text-12px text-t-tertiary'>
            {t('email.pageSetupRedirectHint', {
              defaultValue: '将跳转到 设置 → 能力扩展 → MCP 配置 → 邮件助理 填写邮箱与授权码',
            })}
          </div>
        </div>
        {settingsModal}
      </div>
    );
  }

  // ── Account bar + tabs ──
  const accountBar = (
    <div className='shrink-0 flex items-center gap-8px px-16px py-10px border-b-1 border-solid border-2 bg-1'>
      {accounts.map((a) => (
        <div
          key={a.id}
          className={`group flex items-center gap-8px px-12px h-32px rd-8px cursor-pointer select-none border-1 border-solid transition-all ${
            a.id === activeAccountId
              ? 'border-arco-3 bg-fill-2 text-t-primary'
              : 'border-transparent text-t-secondary hover:bg-fill-1'
          }`}
          onClick={() => setActiveAccountId(a.id)}
          role='button'
        >
          <span className='text-13px truncate max-w-160px'>{a.email}</span>
          <span
            className='opacity-0 group-hover:opacity-100 text-t-tertiary hover:text-danger-6 text-12px'
            role='button'
            onClick={(e) => {
              e.stopPropagation();
              void handleRemoveAccount(a.id);
            }}
          >
            {removingId === a.id ? '…' : '✕'}
          </span>
        </div>
      ))}
      <Tooltip content={t('email.pageAddAccount', { defaultValue: '添加邮箱账户' })} position='top'>
        <div
          className='flex items-center justify-center w-32px h-32px rd-8px cursor-pointer text-t-secondary hover:bg-fill-1 hover:text-t-primary transition-all shrink-0'
          role='button'
          onClick={handleOpenSetup}
        >
          <Plus theme='outline' size='16' />
        </div>
      </Tooltip>
      <div className='ml-auto' />
      <Tooltip content={t('email.pageManageInSettings', { defaultValue: '在设置中管理' })} position='top'>
        <div
          className='flex items-center justify-center w-32px h-32px rd-8px cursor-pointer text-t-secondary hover:bg-fill-1 hover:text-t-primary transition-all shrink-0'
          role='button'
          onClick={handleOpenSetup}
        >
          <Setting theme='outline' size='16' />
        </div>
      </Tooltip>
    </div>
  );

  return (
    <div className='h-full w-full flex flex-col bg-1'>
      {pageHeader}
      {accountBar}
      <div className='flex-1 min-h-0'>
        <Tabs
          className='h-full'
          activeTab={tab === 'review' ? 'review' : tab === 'chat' ? 'chat' : 'inbox'}
          onChange={(key) => navigate(`/email/${key}`)}
        >
          <Tabs.TabPane key='inbox' title={t('email.pageTabTasks', { defaultValue: '事务' })}>
            <div className='h-full'>
              <TaskPanel accountId={activeAccountId} />
            </div>
          </Tabs.TabPane>
          <Tabs.TabPane key='chat' title={t('email.pageTabChat', { defaultValue: '邮件对话' })}>
            <div className='h-full'>
              <EmailChatPanel accountId={activeAccountId} />
            </div>
          </Tabs.TabPane>
          <Tabs.TabPane key='review' title={t('email.pageTabReview', { defaultValue: '回顾' })}>
            <div className='h-full'>
              <ReviewTimeline accountId={activeAccountId} />
            </div>
          </Tabs.TabPane>
        </Tabs>
      </div>
      {settingsModal}
    </div>
  );
};

export default EmailPage;
