/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * EmailChatPanel — per-account agent chat for the mailbox. Wraps the existing
 * conversation infrastructure: one persisted conversation per account
 * (extra.email_account_id), so the chat history doubles as the AI-native
 * mailbox interaction record (交互历史回顾). The agent has the email tools
 * (list/search/get) wired into its session; replies stream back via WS.
 */

import { Button, Input, Spin, Tooltip } from '@arco-design/web-react';
import { Edit, Refresh, Search, Send } from '@icon-park/react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ipcBridge } from '@/common';
import type { IResponseMessage } from '@/common/adapter/ipcBridge';
import MarkdownView from '@/renderer/components/Markdown';
import EmailComposeModal from './EmailComposeModal';

interface EmailChatPanelProps {
  accountId: string;
}

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: number;
}

const EmailChatPanel: React.FC<EmailChatPanelProps> = ({ accountId }) => {
  const { t } = useTranslation();
  const [convId, setConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>('');
  const [composeVisible, setComposeVisible] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Load (or create) this account's chat conversation + its message history.
  const loadChat = useCallback(async (): Promise<void> => {
    if (!accountId) {
      setConvId(null);
      setMessages([]);
      setLoading(false);
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const raw = await ipcBridge.email.getChat.invoke({ accountId });
      const data = raw as { conversation_id?: string; messages?: Array<{ id: string; role: string; content: unknown; created_at: number }> } | null;
      if (data?.conversation_id) {
        setConvId(data.conversation_id);
        const msgs: ChatMsg[] = (data.messages ?? [])
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .map((m) => ({
            id: m.id,
            role: m.role as 'user' | 'assistant',
            content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? ''),
            created_at: m.created_at,
          }));
        setMessages(msgs);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  // Init: load chat on account switch
  useEffect(() => {
    void loadChat();
  }, [loadChat, accountId]);

  // Live stream subscription for assistant replies
  useEffect(() => {
    if (!convId) return;
    return ipcBridge.conversation.responseStream.on((msg: IResponseMessage) => {
      if (msg.conversation_id !== convId) return;
      if (msg.type === 'finish') {
        void loadChat();
        setSending(false);
      } else if (msg.type === 'error') {
        setSending(false);
        setError(typeof msg.data === 'string' ? msg.data : t('email.chatFailed', { defaultValue: '处理失败' }));
        void loadChat();
      }
    });
  }, [convId, loadChat]);

  // Scroll to bottom on new messages
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = useCallback(
    async (text: string) => {
      const content = text.trim();
      if (!content || !convId || sending) return;
      setSending(true);
      setError('');
      // Optimistic user bubble
      const optimistic: ChatMsg = {
        id: 'local-' + Date.now(),
        role: 'user',
        content,
        created_at: Date.now(),
      };
      setMessages((prev) => [...prev, optimistic]);
      setInput('');
      try {
        await ipcBridge.conversation.sendMessage.invoke({
          conversation_id: convId,
          input: content,
        });
      } catch (e: unknown) {
        setSending(false);
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [convId, sending]
  );

  const quickActions = useCallback(
    (action: 'inbox' | 'search' | 'organize' | 'triage') => {
      const prompts: Record<string, string> = {
        inbox: t('email.chatPromptInbox', { defaultValue: '请用 email_list_recent 查看收件箱最近邮件，列出主题、发件人、时间。' }),
        search: t('email.chatPromptSearch', { defaultValue: '请用 email_search 搜索邮件。请先告诉我你想搜索什么关键词。' }),
        organize: t('email.chatPromptOrganize', { defaultValue: '请帮我整理收件箱：按发件人/主题归类最近邮件并总结要点。' }),
        triage: t('email.chatPromptTriage', {
          defaultValue:
            '请以我的利益为出发点，用 email_list_recent 查看最近的邮件，逐封用 email_get 读取后用 email_triage 分类判断（事务/关系/信息/机会/风险/垃圾/订阅），并给出每封的建议动作和理由。重点提示需要我决策或值得我注意的邮件。',
        }),
      };
      void send(prompts[action]);
    },
    [send, t]
  );

  return (
    <div className='h-full w-full flex flex-col bg-1'>
      {/* Toolbar */}
      <div className='shrink-0 flex items-center gap-8px px-16px py-8px border-b-1 border-solid border-2'>
        <Button size='mini' icon={<Refresh />} onClick={() => void loadChat()}>
          {t('email.chatRefresh', { defaultValue: '刷新' })}
        </Button>
        <Button size='mini' icon={<Search />} onClick={() => quickActions('search')}>
          {t('email.chatSearch', { defaultValue: '搜索邮件' })}
        </Button>
        <Button size='mini' onClick={() => quickActions('organize')}>
          {t('email.chatOrganize', { defaultValue: '整理收件箱' })}
        </Button>
        <Button size='mini' type='primary' icon={<Edit />} onClick={() => setComposeVisible(true)}>
          {t('email.chatCompose', { defaultValue: '写邮件' })}
        </Button>
        <Button size='mini' status='success' onClick={() => quickActions('triage')}>
          {t('email.chatTriage', { defaultValue: '🧠 员工筛选' })}
        </Button>
        <div className='ml-auto text-11px text-t-tertiary'>
          {sending ? t('email.chatProcessing', { defaultValue: '处理中…' }) : ''}
        </div>
      </div>

      {/* Messages */}
      <div className='flex-1 min-h-0 overflow-y-auto px-24px py-16px' ref={scrollRef}>
        {loading ? (
          <div className='flex items-center justify-center h-full'>
            <Spin />
          </div>
        ) : messages.length === 0 ? (
          <div className='flex flex-col items-center justify-center h-full gap-12px text-13px text-t-tertiary'>
            <div className='w-48px h-48px rd-50% flex items-center justify-center text-22px bg-fill-2'>📧</div>
            <div className='font-500 text-14px text-t-secondary'>
              {t('email.chatEmptyTitle', { defaultValue: '与 1号员工 对话处理邮件' })}
            </div>
            <div className='max-w-320px text-center leading-5'>
              {t('email.chatEmptyHint', {
                defaultValue: '可以让我“查看收件箱”“搜索某封邮件”“整理邮件”，或直接输入你想对邮件做的事。',
              })}
            </div>
            <div className='flex gap-8px mt-4px'>
              <Button size='small' onClick={() => quickActions('inbox')}>
                {t('email.chatViewInbox', { defaultValue: '查看收件箱' })}
              </Button>
              <Button size='small' onClick={() => quickActions('organize')}>
                {t('email.chatOrganize', { defaultValue: '整理收件箱' })}
              </Button>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div key={msg.id} className={`flex gap-12px mb-24px ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
                {!isUser && (
                  <div className='flex items-start shrink-0'>
                    <div className='w-32px h-32px rd-8px mt-4px flex items-center justify-center bg-fill-2'>📧</div>
                  </div>
                )}
                <div
                  className={`max-w-[80%] px-14px py-10px rd-12px text-13px leading-5 break-words ${
                    isUser
                      ? 'bg-primary-6 text-white'
                      : 'bg-fill-2 text-t-primary border-1 border-solid border-2'
                  }`}
                >
                  {isUser ? msg.content : <MarkdownView>{msg.content}</MarkdownView>}
                </div>
              </div>
            );
          })
        )}
        {error && (
          <div className='mb-16px text-12px text-danger-6'>{error}</div>
        )}
      </div>

      {/* Input */}
      <div className='shrink-0 px-24px py-12px border-t-1 border-solid border-2 bg-1'>
        <div className='flex items-end gap-8px'>
          <Input.TextArea
            value={input}
            onChange={setInput}
            onPressEnter={(e) => {
              if (!e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            placeholder={t('email.chatPlaceholder', { defaultValue: '输入指令，如：查看收件箱 / 搜索 DeepSeek 的邮件…' })}
            autoSize={{ minRows: 1, maxRows: 6 }}
            className='flex-1'
          />
          <Tooltip content={t('email.chatSend', { defaultValue: '发送' })}>
            <Button
              type='primary'
              icon={<Send />}
              disabled={sending || !input.trim()}
              onClick={() => void send(input)}
            />
          </Tooltip>
        </div>
      </div>
      <EmailComposeModal
        visible={composeVisible}
        accountId={accountId}
        onClose={() => setComposeVisible(false)}
      />
    </div>
  );
};

export default EmailChatPanel;
