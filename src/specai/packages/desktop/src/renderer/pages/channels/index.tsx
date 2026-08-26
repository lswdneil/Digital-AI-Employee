/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * 通讯（Channels）— 二维码授权 + 机器人对话界面
 *
 * 未连接时：显示二维码扫码登录
 * 已连接后：显示与对应平台 robot 的对话界面（永久记忆）
 * 支持断开连接、重新扫码
 */

import { Button } from '@arco-design/web-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { channel } from '@/common/adapter/ipcBridge';
import type { IChannelPluginStatus, ChannelChatMessage } from '@/common/types/channel/channel';
import { isPluginChannelConnected, isWeixinConnected } from './channelConnection';
import { QRCodeSVG } from 'qrcode.react';
import ChannelLarkLogo from '@/renderer/assets/channel-logos/lark.svg';
import ChannelWecomLogo from '@/renderer/assets/channel-logos/wecom.svg';
import ChannelTelegramLogo from '@/renderer/assets/channel-logos/telegram.svg';
import ChannelWeixinLogo from '@/renderer/assets/channel-logos/weixin.svg';
import ChannelDingTalkLogo from '@/renderer/assets/channel-logos/dingtalk.svg';
import MarkdownView from '@/renderer/components/Markdown';
import SendBox from '@/renderer/components/chat/SendBox';

// Module-level message cache — persists across component mount/unmount
const _messageCache = new Map<string, ChannelChatMessage[]>();

type PlatformId = 'lark' | 'weixin' | 'wecom' | 'telegram' | 'dingtalk';

interface QrState {
  status: 'idle' | 'loading' | 'showing' | 'success' | 'error';
  url: string; deviceCode: string; userCode: string;
  timeLeft: number; error: string;
}

const INITIAL_QR: QrState = { status: 'idle', url: '', deviceCode: '', userCode: '', timeLeft: 0, error: '' };

const PLATFORM_INFO: Record<PlatformId, { logo: string; labelKey: string; qrProvider: string }> = {
  lark: { logo: ChannelLarkLogo, labelKey: 'channels.sider.lark', qrProvider: 'feishu' },
  weixin: { logo: ChannelWeixinLogo, labelKey: 'channels.sider.weixin', qrProvider: 'weixin' },
  wecom: { logo: ChannelWecomLogo, labelKey: 'channels.sider.wecom', qrProvider: 'wecom' },
  telegram: { logo: ChannelTelegramLogo, labelKey: 'channels.sider.telegram', qrProvider: 'telegram' },
  dingtalk: { logo: ChannelDingTalkLogo, labelKey: 'channels.sider.dingtalk', qrProvider: 'dingtalk' },
};

const ChannelsPage: React.FC = () => {
  const { t } = useTranslation();
  const { platformId } = useParams<{ platformId?: string }>();
  const platform: PlatformId = (platformId as PlatformId) || 'lark';
  const info = PLATFORM_INFO[platform];

  const [plugins, setPlugins] = useState<IChannelPluginStatus[]>([]);
  const [messages, setMessages] = useState<ChannelChatMessage[]>(() => _messageCache.get(platform) || []);
  const [inputText, setInputText] = useState('');
  const [qr, setQr] = useState<QrState>(INITIAL_QR);
  const [saving, setSaving] = useState(false);
  const [connectedLocally, setConnectedLocally] = useState(false);
  // True once the initial loadPlugins/loadMessages round has settled (success
  // or failure). Until then the real connection state is unknown — rendering
  // the QR page on the first frame would flash it in briefly on every channel
  // switch (reported WeChat flicker; plugins load fast enough for other
  // platforms that the flash was near-invisible). Show a neutral loading
  // placeholder instead so the QR page only appears when we actually know the
  // channel is disconnected.
  const [connectionKnown, setConnectionKnown] = useState(false);
  const [diagStatus, setDiagStatus] = useState<string>('');
  const [monitorRunning, setMonitorRunning] = useState(false);
  const [hasAccount, setHasAccount] = useState(false);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const initializedRef = useRef(false);
  const countdownTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const attemptRef = useRef(0);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const connectedPlugin = plugins.find((p) => p.type === platform || p.id === platform);
  // 微信没有独立的 ChannelPlugin，使用 local state 跟踪连接状态
  // 其他平台：只有插件实际 running（connected）才算已连接。不能把
  // `enabled` 当作已连接 —— 凭证无效/启动失败时插件 enabled 但未
  // running，误判会让用户看到"已连接"界面（与微信假连接同类 bug）。
  const isConnected = platform === 'weixin'
    ? isWeixinConnected(connectedLocally)
    : isPluginChannelConnected(connectedPlugin);

  // Auto-scroll: only follow when user is near the bottom (matches main conversation behavior).
  // Use the container's scrollTop = scrollHeight (like the main conversation's
  // useAutoScroll) instead of chatEndRef.scrollIntoView — scrollIntoView on the
  // trailing empty div can land mid-list and, with behavior:'smooth', visibly
  // sweep from a stale position on every channel switch.
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // True right after switching platform — snap to bottom instantly instead of
  // smooth-scrolling from the previous channel's scroll position.
  const snapToBottomRef = useRef(true);
  // Latest near-bottom state in a ref so scroll following reads fresh value
  // without being gated by an async state update.
  const nearBottomRef = useRef(true);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottomRef.current = gap < 150;
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  // Reset the snap flag whenever the platform changes (the same ChannelsPage
  // instance is reused across /channels/:platformId).
  useEffect(() => {
    snapToBottomRef.current = true;
    nearBottomRef.current = true;
    // Scroll after the next paint + a tick so the new channel's messages are
    // laid out — otherwise scrollHeight is still the previous channel's.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => scrollToBottom('auto'));
    });
  }, [platform, scrollToBottom]);

  // The chat container only mounts once the channel connects (QR page → chat
  // UI), so effects that ran earlier had no element to scroll. When the
  // connection flips, re-arm the snap so the first scroll is instant instead
  // of a visible sweep from the top (the reported WeChat channel bug).
  const wasConnectedRef = useRef(false);
  useEffect(() => {
    if (isConnected && !wasConnectedRef.current) {
      snapToBottomRef.current = true;
      requestAnimationFrame(() => requestAnimationFrame(() => scrollToBottom('auto')));
    }
    wasConnectedRef.current = isConnected;
  }, [isConnected, scrollToBottom]);

  useEffect(() => {
    // Follow the bottom on new messages, but never sweep: on a platform
    // switch snap instantly; on subsequent messages scroll smoothly. User
    // scrolling up (nearBottom=false) pauses following until they return.
    if (!nearBottomRef.current) return;
    const behavior: ScrollBehavior = snapToBottomRef.current ? 'auto' : 'smooth';
    snapToBottomRef.current = false;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => scrollToBottom(behavior));
    });
  }, [messages, scrollToBottom]);

  const loadPlugins = useCallback(async () => {
    try { const list = await channel.getPluginStatus.invoke(); if (list) setPlugins(list); }
    catch { /* ignore */ }
  }, []);

  const saveCache = useCallback((msgs: ChannelChatMessage[]) => { _messageCache.set(platform, msgs); }, [platform]);

  const loadMessages = useCallback(async () => {
    try {
      setDiagStatus('正在获取消息...');
      const res = await channel.getMessages.invoke({ platform });
      if (res) {
        const msgs = Array.isArray(res) ? res : (res as any).messages;
        const diag = !Array.isArray(res) ? (res as any).diag : null;
        if (msgs) { const arr = Array.isArray(msgs) ? msgs : []; setMessages(arr); saveCache(arr); }
        if (diag && platform === 'weixin') {
          const mon = diag as { running: boolean; accountExists: boolean; savedAccounts: string[]; lastError: string | null };
          // Connected ONLY when the monitor is actually running. accountExists
          // alone is not enough — after "断开连接" the credential files are
          // gone, but even if they lingered, a stopped monitor means the phone
          // is NOT connected and the QR page must be shown.
          setConnectedLocally(mon.running === true);
          setMonitorRunning(mon.running === true);
          setHasAccount(mon.accountExists === true);
          const parts: string[] = [];
          parts.push('消息数: ' + (Array.isArray(msgs) ? msgs.length : 0));
          parts.push('monitor: ' + (mon.running ? '✅' : '❌'));
          parts.push('账号: ' + (mon.accountExists ? '✅' : '❌'));
          if (mon.lastError) parts.push('err: ' + mon.lastError.slice(0, 40));
          setDiagStatus(parts.join(' | '));
        } else {
          const count = Array.isArray(msgs) ? msgs.length : 0;
          // No diag available (non-weixin or diag lost): for weixin, do NOT
          // infer "connected" from old messages — history exists regardless of
          // monitor state. Without a live diag we keep the current state.
          if (platform === 'weixin') {
            setDiagStatus('消息数: ' + count + ' | 状态未知');
          } else {
            setDiagStatus('消息数: ' + count + ' | ' + new Date().toLocaleTimeString());
          }
        }
      }
      // Mark initialization complete (for navigation-back reconnection)
      if (!initializedRef.current) {
        initializedRef.current = true;
      }
    } catch (e: any) {
      setDiagStatus('⚠️ 请求失败: ' + (e.message || '未知错误'));
    }
  }, [platform]);

  useEffect(() => {
    // The connection state is only known after the first load round settles.
    // loadPlugins/loadMessages swallow their own errors, so this always runs.
    void Promise.allSettled([loadPlugins(), loadMessages()]).then(() => {
      setConnectionKnown(true);
    });
  }, [loadPlugins, loadMessages, platform]);
  // Poll for new messages every 3 seconds when connected
  useEffect(() => {
    if (!isConnected) return;
    const interval = setInterval(() => { void loadMessages(); }, 3000);
    return () => clearInterval(interval);
  }, [isConnected, loadMessages]);

  const clearTimers = () => {
    if (pollTimer.current) { clearInterval(pollTimer.current); pollTimer.current = null; }
    if (countdownTimer.current) { clearInterval(countdownTimer.current); countdownTimer.current = null; }
  };
  useEffect(() => { clearTimers(); setQr(INITIAL_QR); setSaving(false); setConnectionKnown(false); attemptRef.current += 1; }, [platform]);
  useEffect(() => () => clearTimers(), []);

  const startQr = async () => {
    if (isConnected) return;
    const attempt = ++attemptRef.current;
    clearTimers(); setSaving(false); setQr({ ...INITIAL_QR, status: 'loading' });
    try {
      const r = await channel.qrStart.invoke({ provider: info.qrProvider, isLark: platform === 'lark' });
      if (attempt !== attemptRef.current) return;
      if (!r || !r.ok) { setQr({ ...INITIAL_QR, status: 'error', error: r?.message || 'Backend returned empty response' }); return; }

      setQr({ status: 'showing', url: r.url!, deviceCode: r.deviceCode!, userCode: r.userCode || '', timeLeft: r.expireIn || 120, error: '' });

      countdownTimer.current = setInterval(() => {
        setQr((prev) => {
          if (prev.status !== 'showing') return prev;
          if (prev.timeLeft <= 1) { attemptRef.current += 1; clearTimers(); return { ...prev, status: 'error', timeLeft: 0, error: 'QR code expired' }; }
          return { ...prev, timeLeft: prev.timeLeft - 1 };
        });
      }, 1000);

      const doPoll = async () => {
        try {
          const pollData = await channel.qrPoll.invoke({ provider: info.qrProvider, deviceCode: r.deviceCode!, isLark: platform === 'lark' });
          if (attempt !== attemptRef.current) return;
          if (pollData.done) {
            clearTimers();
            setQr((prev) => ({ ...prev, status: 'success', timeLeft: 0 }));
            setSaving(true);
            try {
              if (platform === 'weixin') {
                setConnectedLocally(true);
                setSaving(false);
                await loadMessages();
              } else {
                const credentials: Record<string, string> = {
                  app_id: pollData.appId || '', app_secret: pollData.appSecret || '',
                  domain: pollData.domain || '',
                };
                await channel.enablePlugin.invoke({ plugin_id: platform, config: { credentials } });
                setSaving(false);
                await loadPlugins();
                await loadMessages();
              }
            } catch { setSaving(false); }
            return;
          }
          if (pollData.error) { attemptRef.current += 1; clearTimers(); setQr((prev) => ({ ...prev, status: 'error', error: pollData.error ?? '' })); }
        } catch { /* cycle */ }
      };
      if (platform === 'weixin') void doPoll();
      else pollTimer.current = setInterval(() => { void doPoll(); }, Math.max(r.interval || 3, 3) * 1000);
    } catch (err: any) {
      if (attempt === attemptRef.current) setQr({ ...INITIAL_QR, status: 'error', error: err.message });
    }
  };

  useEffect(() => { if (connectionKnown && qr.status === 'idle' && !isConnected && initializedRef.current) { void startQr(); } }, [platform, isConnected, connectionKnown]);

  // Send a message from the desktop chat UI. triggerAgent=true routes it
  // through the same agent reply path phone messages use, so the desktop
  // window is a real conversation (and the reply lands in history).
  const handleSend = async () => {
    if (!inputText.trim()) return;
    const content = inputText.trim();
    setInputText('');
    const userMsg: ChannelChatMessage = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), role: 'user', content, timestamp: Date.now(), platform };
    setMessages((prev) => [...prev, userMsg]);
    try {
      await channel.sendMessage.invoke({ platform, content, role: 'user', triggerAgent: true });
      await loadMessages();
    } catch {}
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Disconnect
  const handleDisconnect = async () => {
    try {
      if (platform === 'weixin') {
        await channel.weixinStop.invoke({ accountId: 'weixin' });
        setConnectedLocally(false);
      } else {
        await channel.disablePlugin.invoke({ plugin_id: platform });
        await loadPlugins();
      }
      try { await channel.clearMessages.invoke({ platform }); } catch {}
      setMessages([]);
      setQr(INITIAL_QR);
    } catch (err: any) {
      console.error('Disconnect failed:', err);
    }
  };

  // ── Render ──
  // Connection state not yet known — show a neutral loading placeholder so the
  // QR page never flashes in on channel switch (reported WeChat flicker).
  if (!connectionKnown) {
    return (
      <div className='h-full w-full flex items-center justify-center bg-1'>
        <div className='flex flex-col items-center gap-8px text-t-tertiary'>
          <div className='animate-spin w-22px h-22px border-2 border-current border-t-transparent rd-50%' />
          <span className='text-13px'>{t('channels.status.checking', '正在检查连接状态...')}</span>
        </div>
      </div>
    );
  }

  // If connected, show chat interface
  if (isConnected) {
    return (
      <div className='h-full w-full flex flex-col bg-1'>
        {/* Chat header — matches main conversation header style */}
        <div className='shrink-0 flex items-center gap-12px px-24px h-56px border-b-1 border-solid border-2 bg-2 select-none'>
          <div className='flex items-center justify-center w-32px h-32px rd-8px bg-fill-2 overflow-hidden shrink-0'>
            <img src={info.logo} alt={platform} className='w-20px h-20px object-contain' />
          </div>
          <div className='flex flex-col min-w-0 flex-1'>
            <div className='text-14px font-600 text-t-primary leading-5 truncate'>
              {t(info.labelKey)}
            </div>
            <div className='flex items-center gap-6px text-11px text-t-tertiary leading-4'>
              {platform === 'weixin' ? (
                <>
                  <span className={`inline-block w-6px h-6px rd-50% ${monitorRunning ? 'bg-success-6' : 'bg-danger-6'}`} />
                  <span>{monitorRunning ? t('channels.phone.online', '手机在线') : t('channels.phone.offline', '手机离线')}</span>
                </>
              ) : (
                <span>
                  {connectedPlugin?.connected ? t('connectPhoneConnected', 'Connected') : t('connectPhoneDisconnected', 'Disconnected')}
                </span>
              )}
            </div>
          </div>
          <Button
            size='small'
            onClick={handleDisconnect}
            style={{ height: 30 }}
            className='shrink-0'
          >
            {t('connectPhoneDisconnect', '断开连接')}
          </Button>
        </div>

        {/* Chat messages */}
        <div className='flex-1 min-h-0 overflow-y-auto px-24px py-16px' onScroll={handleScroll} ref={scrollContainerRef}>
          {messages.length === 0 && (
            <div className='flex flex-col items-center justify-center h-full text-13px text-t-tertiary gap-8px'>
              <div className='w-48px h-48px rd-50% flex items-center justify-center text-22px bg-fill-2'>
                <img src={info.logo} alt={platform} className='w-24px h-24px object-contain' />
              </div>
              <div className='font-500 text-14px text-t-secondary'>
                {platform === 'weixin' ? t('channels.weixin.emptyTitle') : t('clawEmptyHeroNeedsInbound', 'Send the first message from the channel to start')}
              </div>
              <div className='max-w-300px text-center leading-5'>
                {platform === 'weixin'
                  ? t('channels.weixin.emptyHint')
                  : 'Connect to the channel and send your first message there.'}
              </div>
              <div className='text-12px bg-fill-2 rd-8px px-12px py-8px mt-4px text-t-tertiary'>
                {platform === 'weixin' ? t('channels.weixin.emptySync') : 'Messages sent locally will sync to the channel.'}
              </div>
            </div>
          )}
          {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div key={msg.id} className={`flex gap-12px mb-24px ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
              {/* Avatar — assistant only */}
              {!isUser && (
                <div className='flex items-start shrink-0'>
                  <div className='w-32px h-32px rd-8px mt-4px flex items-center justify-center bg-fill-2 overflow-hidden'>
                    <img src={info.logo} alt='' className='w-18px h-18px object-contain' />
                  </div>
                </div>
              )}
              <div className={`flex flex-col max-w-[75%] md:max-w-[60%] ${isUser ? 'items-end' : 'items-start'}`}>
                {/* Sender label — assistant only */}
                {!isUser && (
                  <div className='text-12px font-500 text-t-tertiary mb-6px px-4px'>
                    {t(info.labelKey)}
                  </div>
                )}
                {/* Message bubble */}
                <div
                  className={`px-14px py-10px text-14px leading-6 break-words ${
                    isUser
                      ? 'text-white'
                      : 'text-t-primary bg-fill-2'
                  }`}
                  style={{
                    borderRadius: isUser ? '8px 0 8px 8px' : '0 8px 8px 8px',
                    backgroundColor: isUser ? 'var(--brand)' : undefined,
                  }}
                >
                  {isUser ? (
                    <div className='whitespace-pre-wrap break-words'>{msg.content}</div>
                  ) : (
                    <MarkdownView>{msg.content}</MarkdownView>
                  )}
                </div>
                {/* Timestamp */}
                <div className='text-11px mt-4px px-4px text-t-tertiary'>
                  {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
            </div>
          );
        })}         <div ref={chatEndRef} />
        </div>

        {/* Chat input — main conversation SendBox (px-20px matches AcpChat) */}
        <div className='px-20px pb-12px pt-4px'>
          <SendBox
            value={inputText}
            onChange={setInputText}
            onSend={handleSend}
            placeholder={t('connectPhoneInputPlaceholder', 'Type a message...')}
            disabled={!isConnected}
            defaultMultiLine={true}
            lockMultiLine={true}
            compactActions={true}
          />
        </div>
    </div>
  );
}

  // Not connected — show QR code
  return (
    <div className='h-full w-full flex items-center justify-center bg-1'>
      <div className='flex flex-col items-center gap-20px px-24px py-32px max-w-sm'>
        <div className='flex items-center gap-10px'>
          <img src={info.logo} alt={platform} className='w-32px h-32px object-contain' />
          <span className='text-16px font-semibold text-t-primary'>{t(info.labelKey)}</span>
        </div>
        <div className='rd-12px p-24px flex flex-col items-center gap-12px bg-[var(--color-bg-2)] border-1 border-solid border-arco-2'>
          <div className='w-220px h-220px flex items-center justify-center'>
            {qr.status === 'idle' && (
              <Button type='primary' size='large' onClick={() => void startQr()}>
                <svg width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2'>
                  <rect x='3' y='3' width='7' height='7' /><rect x='14' y='3' width='7' height='7' />
                  <rect x='14' y='14' width='7' height='7' /><rect x='3' y='14' width='7' height='7' />
                </svg>
                {t('connectPhoneGenerateQr', '生成二维码')}
              </Button>
            )}
            {qr.status === 'loading' && (
              <div className='flex flex-col items-center gap-8px text-t-tertiary'>
                <div className='animate-spin w-22px h-22px border-2 border-current border-t-transparent rd-50%' />
                <span className='text-13px'>{t('connectPhoneQrLoading', '生成中...')}</span>
              </div>
            )}
            {(qr.status === 'showing' || qr.status === 'success') && qr.url && <QRCodeSVG value={qr.url} size={200} />}
            {qr.status === 'error' && (
              <div className='flex flex-col items-center gap-12px'>
                <div className='text-13px text-danger-6 text-center max-w-260px leading-5'>{qr.error}</div>
                <Button size='small' style={{ height: 30 }} onClick={() => void startQr()}>
                  {t('clawAddImOfficialQrRetry', '重试')}
                </Button>
              </div>
            )}
          </div>
          {qr.status === 'showing' && <div className='text-12px text-t-tertiary'>{t('clawAddImOfficialQrTimeLeft', '剩余 {{seconds}}s', { seconds: qr.timeLeft })}</div>}
          {qr.status === 'success' && <div className='text-13px font-500 text-success-6'>{saving ? t('channels.status.binding') : t('channels.status.connected')}</div>}
        </div>
        <div className='text-13px text-t-tertiary text-center max-w-320px leading-6'>
          <div className='font-500 mb-2px text-t-secondary'>{t('connectPhoneScanHint', '用手机扫描二维码连接')}</div>
          <div>{t('connectPhoneAutoBindHint', '扫码后自动配置')}</div>
        </div>
      </div>
    </div>
  );
};

export default ChannelsPage;
