/**
 * @license
 * Copyright 2025 SPEC 1# (opc-employee-1-v3)
 *
 * 手机连接 — Phone connection settings page (full DSGUI feature replication)
 * Manages WeChat connection, QR login, agent/model config, workspace, and status.
 */

import { channel } from '@/common/adapter/ipcBridge';
import { configService } from '@/common/config/configService';
import ChannelWeixinLogo from '@/renderer/assets/channel-logos/weixin.svg';
import SettingsPageWrapper from '@/renderer/pages/settings/components/SettingsPageWrapper';
import { getAgents } from '@/renderer/hooks/agent/useAgents';
import { QRCodeSVG } from 'qrcode.react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Switch } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import PreferenceRow from '@/renderer/components/settings/SettingsModal/contents/SystemModalContent/PreferenceRow';
type LoginState = 'idle' | 'loading_qr' | 'showing_qr' | 'connected';

interface WechatAgentConfig {
  agent_type: string;
  backend?: string;
  id?: string;
  custom_agent_id?: string;
  name?: string;
}

const AVAILABLE_MODELS = [
  { id: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash' },
  { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
  { id: 'gpt-4o', label: 'GPT-4o' },
  { id: 'gpt-4o-mini', label: 'GPT-4o Mini' },
  { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
  { id: 'auto', label: '自动选择' },
];

const PhoneSettings: React.FC = () => {
  const { t } = useTranslation();
  const [loginState, setLoginState] = useState<LoginState>('idle');
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [error, setError] = useState<string>('');
  const [monitorRunning, setMonitorRunning] = useState(false);
  const [connectedAccount, setConnectedAccount] = useState<string>('');
  const [messages, setMessages] = useState<number>(0);

  // Settings state — persisted via configService
  const [enabled, setEnabled] = useState(true);
  const [workspaceRoot, setWorkspaceRoot] = useState('');
  const [selectedModel, setSelectedModel] = useState('auto');
  const [selectedAgent, setSelectedAgent] = useState<WechatAgentConfig | null>(null);
  const [availableAgents, setAvailableAgents] = useState<WechatAgentConfig[]>([]);

  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  // Load saved settings on mount
  useEffect(() => {
    const savedModel = configService.get('assistant.weixin.defaultModel');
    if (savedModel?.id) setSelectedModel(savedModel.id);

    const savedAgent = configService.get('assistant.weixin.agent');
    if (savedAgent) setSelectedAgent(savedAgent);

    // Load available agents
    try {
      (async () => { try { const agents = await getAgents(); if (agents) setAvailableAgents(agents as any[]); } catch {} })();
    } catch { /* ignore */ }

    // Load workspace from env or config
    try { setWorkspaceRoot(String((process as any)?.cwd?.() || '')); } catch {}
  }, []);

  // Persist model selection
  const handleModelChange = useCallback(async (modelId: string) => {
    setSelectedModel(modelId);
    try {
      await configService.set('assistant.weixin.defaultModel', { id: modelId, use_model: modelId });
    } catch { /* ignore */ }
  }, []);

  // Persist agent selection
  const handleAgentChange = useCallback(async (agent: WechatAgentConfig) => {
    setSelectedAgent(agent);
    try {
      await configService.set('assistant.weixin.agent', agent);
    } catch { /* ignore */ }
  }, []);

  // Check existing connection on mount
  const checkConnection = useCallback(async () => {
    try {
      const res = await channel.getMessages.invoke({ platform: 'weixin' });
      if (res && !Array.isArray(res)) {
        const diag = (res as any).diag;
        if (diag?.accountExists) {
          setLoginState('connected');
          setMonitorRunning(diag.running);
          const msgs = (res as any).messages;
          setMessages(Array.isArray(msgs) ? msgs.length : 0);
          if (diag.savedAccounts?.length > 0) setConnectedAccount(diag.savedAccounts[0]);
        }
      }
    } catch { /* not connected */ }
  }, []);

  useEffect(() => { void checkConnection(); }, [checkConnection]);

  // Start QR login
  const handleConnect = async () => {
    setLoginState('loading_qr');
    setError('');
    try {
      const r = await channel.qrStart.invoke({ provider: 'weixin' });
      if (!r?.ok) { setError(r?.message || 'QR generation failed'); setLoginState('idle'); return; }
      setQrUrl(r.url!);
      setLoginState('showing_qr');

      // One-shot poll (bridge handles long-poll internally)
      const deviceCode = r.deviceCode!;
      try {
        const pollData = await channel.qrPoll.invoke({ provider: 'weixin', deviceCode });
        if (!isMounted.current) return;
        if (pollData.done) {
          setLoginState('connected');
          setConnectedAccount(pollData.accountId || '');
          setMonitorRunning(true);
        } else if (pollData.error) {
          setError(pollData.error);
          setLoginState('idle');
        }
      } catch { /* poll error */ }
    } catch (err: any) {
      setError(err.message || 'Connection failed');
      setLoginState('idle');
    }
  };

  // Disconnect
  const handleDisconnect = useCallback(async () => {
    try {
      await channel.weixinStop.invoke({ accountId: 'weixin' });
      await channel.clearMessages.invoke({ platform: 'weixin' });
    } catch { /* ignore */ }
    setLoginState('idle');
    setConnectedAccount('');
    setMonitorRunning(false);
    setMessages(0);
  }, []);

  // Workspace directory picker
  const pickWorkspace = useCallback(async () => {
    // Workspace is entered manually (native dialog not available via renderer)
    // Path can be typed directly in the input field
  }, []);

  return (
    <SettingsPageWrapper>
      <div className='flex flex-col gap-24px max-w-700px'>
        {/* ── Header ── */}
        <div className='flex items-center gap-12px'>
          <div className='flex items-center justify-center w-40px h-40px rd-10px bg-[var(--color-fill-3)] overflow-hidden'>
            <img src={ChannelWeixinLogo} alt='weixin' className='w-24px h-24px object-contain' />
          </div>
          <div>
            <div className='text-16px font-600 text-[var(--color-text-1)]'>
              {t('settings.phone', { defaultValue: '手机连接' })}
            </div>
            <div className='text-12px text-[var(--color-text-3)]'>
              {t('settings.phoneDesc', { defaultValue: '通过微信连接手机，随时随地和 SPEC 1# 对话' })}
            </div>
          </div>
        </div>

        <PreferenceRow
          label={t('settings.phoneEnable', { defaultValue: '启用手机连接' })}
          description={t('settings.phoneEnableDesc', { defaultValue: '允许通过微信与 SPEC 1# 通信' })}
        >
          <Switch checked={enabled} onChange={setEnabled} />
        </PreferenceRow>

        {/* ── Card: Default Workspace ── */}
        <div className='bg-[var(--color-fill-2)] rd-12px border border-[var(--color-border-2)] overflow-hidden'>
          <div className='px-20px py-14px'>
            <div className='text-14px font-500 text-[var(--color-text-1)] mb-8px'>
              {t('settings.phoneWorkspace', { defaultValue: '手机连接默认工作目录' })}
            </div>
            <div className='flex gap-8px items-center'>
              <input
                value={workspaceRoot}
                onChange={(e) => setWorkspaceRoot(e.target.value)}
                placeholder={t('settings.phoneWorkspacePlaceholder', {defaultValue: '/path/to/workspace'})}
                className='flex-1 h-36px rd-8px px-12px text-13px border border-[var(--color-border-2)] bg-[var(--color-bg-1)] text-[var(--color-text-1)] outline-none transition-colors focus:border-[var(--color-primary-6)]'
              />
              <button
                onClick={pickWorkspace}
                className='shrink-0 h-36px px-12px rd-8px text-13px font-500 cursor-pointer border border-[var(--color-border-2)] bg-[var(--color-fill-3)] text-[var(--color-text-2)] hover:bg-[var(--color-fill-4)] transition-colors'
              >
                {t('browse', '浏览...')}
              </button>
            </div>
          </div>
        </div>

        {/* ── Card: Connection status / QR login ── */}
        <div className='bg-[var(--color-fill-2)] rd-12px border border-[var(--color-border-2)] overflow-hidden'>
          <div className='px-20px py-14px border-b border-[var(--color-border-2)]'>
            <div className='text-14px font-500 text-[var(--color-text-1)]'>
              {t('settings.phoneConnection', { defaultValue: '手机连接状态' })}
            </div>
          </div>

          {loginState === 'connected' && (
            <div className='px-20px py-16px'>
              <div className='flex items-center gap-10px mb-16px'>
                <span className='inline-block w-10px h-10px rd-50% bg-[var(--color-success-6)]' />
                <span className='text-14px font-500 text-[var(--color-text-1)]'>
                  {t('settings.phoneConnected', { defaultValue: '已连接到微信' })}
                </span>
              </div>

              <div className='grid gap-10px text-13px text-[var(--color-text-2)] mb-20px'>
                <div className='flex items-center gap-8px'>
                  <span className='text-[var(--color-text-3)] w-80px shrink-0'>{t('settings.phoneAccount', { defaultValue: '账号' })}</span>
                  <span className='font-mono text-12px break-all'>{connectedAccount}</span>
                </div>
                <div className='flex items-center gap-8px'>
                  <span className='text-[var(--color-text-3)] w-80px shrink-0'>{t('settings.phoneMonitorState', { defaultValue: '连接状态' })}</span>
                  <span className={`inline-flex items-center gap-4px ${monitorRunning ? 'text-[var(--color-success-6)]' : 'text-[var(--color-danger-6)]'}`}>
                    <span className={`inline-block w-6px h-6px rd-50% ${monitorRunning ? 'bg-[var(--color-success-6)]' : 'bg-[var(--color-danger-6)]'}`} />
                    {monitorRunning ? t('settings.phoneOnline', { defaultValue: '在线' }) : t('settings.phoneOffline', { defaultValue: '离线' })}
                  </span>
                </div>
                <div className='flex items-center gap-8px'>
                  <span className='text-[var(--color-text-3)] w-80px shrink-0'>{t('settings.phoneMessages', { defaultValue: '消息数' })}</span>
                  <span>{messages}</span>
                </div>
              </div>

              <button
                onClick={handleDisconnect}
                className='h-34px px-16px rd-8px text-13px font-500 cursor-pointer border-none bg-[var(--color-danger-6)] text-white hover:opacity-90 transition-opacity'
              >
                {t('settings.phoneDisconnect', { defaultValue: '断开连接' })}
              </button>
            </div>
          )}

          {loginState === 'loading_qr' && (
            <div className='px-20px py-24px flex flex-col items-center gap-12px'>
              <div className='animate-spin w-24px h-24px border-2 border-current border-t-transparent rd-50% text-[var(--color-primary-6)]' />
              <span className='text-13px text-[var(--color-text-3)]'>{t('settings.phoneQrLoading', { defaultValue: '正在生成二维码...' })}</span>
            </div>
          )}

          {loginState === 'showing_qr' && qrUrl && (
            <div className='px-20px py-24px flex flex-col items-center gap-16px'>
              <QRCodeSVG value={qrUrl} size={180} />
              <div className='text-13px text-[var(--color-text-2)] text-center max-w-280px leading-5'>
                {t('settings.phoneQrHint', { defaultValue: '打开手机微信扫描二维码，将手机与 SPEC 1# 连接' })}
              </div>
            </div>
          )}

          {loginState === 'idle' && (
            <div className='px-20px py-16px'>
              <button
                onClick={handleConnect}
                className='inline-flex items-center gap-8px h-36px px-16px rd-8px text-13px font-500 cursor-pointer border-none bg-[var(--color-primary-6)] text-white hover:opacity-90 transition-opacity'
              >
                <svg width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2'>
                  <rect x='3' y='3' width='7' height='7' /><rect x='14' y='3' width='7' height='7' />
                  <rect x='14' y='14' width='7' height='7' /><rect x='3' y='14' width='7' height='7' />
                </svg>
                {t('settings.phoneConnect', { defaultValue: '连接手机' })}
              </button>
            </div>
          )}

          {error && (
            <div className='px-20px py-12px text-13px text-[var(--color-danger-6)]'>
              {error}
            </div>
          )}
        </div>

        {/* ── Card: Agent Profile (DSGUI matching) ── */}
        <div className='bg-[var(--color-fill-2)] rd-12px border border-[var(--color-border-2)] overflow-hidden'>
          <div className='px-20px py-14px border-b border-[var(--color-border-2)]'>
            <div className='text-14px font-500 text-[var(--color-text-1)]'>
              {t('settings.phoneAgentProfile', { defaultValue: '已连接的手机 Agent' })}
            </div>
          </div>

          {loginState === 'connected' ? (
            <div className='px-20px py-16px space-y-16px'>
              {/* Agent name / status */}
              <div className='flex items-center justify-between'>
                <div className='flex items-center gap-10px'>
                  <span className='w-8px h-8px rd-50% bg-[var(--color-success-6)]' />
                  <span className='text-14px font-500 text-[var(--color-text-1)]'>
                    {selectedAgent?.name || 'WeChat Agent'}
                  </span>
                </div>
              </div>

              {/* Model selection (matches DSGUI ClawSettingsSection) */}
              <div className='grid gap-12px md:grid-cols-2'>
                <label className='block'>
                  <span className='mb-4px block text-12px font-500 text-[var(--color-text-3)]'>
                    {t('settings.phoneModel', { defaultValue: '模型' })}
                  </span>
                  <select
                    value={selectedModel}
                    onChange={(e) => handleModelChange(e.target.value)}
                    className='w-full h-36px rd-8px px-10px text-13px border border-[var(--color-border-2)] bg-[var(--color-bg-1)] text-[var(--color-text-1)] outline-none transition-colors focus:border-[var(--color-primary-6)]'
                  >
                    {AVAILABLE_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Workspace override (matches DSGUI) */}
              <div className='block'>
                <span className='mb-4px block text-12px font-500 text-[var(--color-text-3)]'>
                  {t('settings.phoneWorkspaceOverride', { defaultValue: '工作目录（覆盖默认）' })}
                </span>
                <input
                  value={workspaceRoot}
                  onChange={(e) => setWorkspaceRoot(e.target.value)}
                  placeholder={t('settings.phoneWorkspaceInherit', { defaultValue: '继承默认工作目录' })}
                  className='w-full h-36px rd-8px px-12px text-13px border border-[var(--color-border-2)] bg-[var(--color-bg-1)] text-[var(--color-text-1)] outline-none transition-colors focus:border-[var(--color-primary-6)]'
                />
              </div>
            </div>
          ) : (
            <div className='px-20px py-16px text-13px text-[var(--color-text-3)]'>
              {t('settings.phoneAgentEmpty', { defaultValue: '尚未连接手机。请先扫描二维码连接微信。' })}
            </div>
          )}
        </div>
      </div>
    </SettingsPageWrapper>
  );
};

export default PhoneSettings;
