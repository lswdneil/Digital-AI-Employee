/**
 * @license
 * Copyright 2026 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sessions Manager — list, resume, rename, delete saved Pi SDK sessions.
 */

import { ipcBridge } from '@/common';
import { Button, Empty, Input, Message, Modal, Spin, Tooltip, Typography } from '@arco-design/web-react';
import { DeleteOne, EditOne, PlayOne, Text, AlarmClock } from '@icon-park/react';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import AionScrollArea from '@/renderer/components/base/AionScrollArea';

type SessionItem = {
  id: string;
  name: string;
  cwd?: string;
  created: string;
  modified: string;
  messageCount?: number;
  firstMessage?: string;
};

const SessionsManager: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [resumingId, setResumingId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await ipcBridge.sessionManager.list.invoke({ limit: 100 });
      if (result?.items && Array.isArray(result.items)) {
        setSessions(result.items as SessionItem[]);
      } else {
        setSessions([]);
      }
    } catch {
      setSessions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const filtered = search
    ? sessions.filter((s) =>
        s.name.toLowerCase().includes(search.toLowerCase()) ||
        s.firstMessage?.toLowerCase().includes(search.toLowerCase())
      )
    : sessions;

  const handleResume = async (session: SessionItem) => {
    setResumingId(session.id);
    try {
      const result = await ipcBridge.sessionManager.resume.invoke({ id: session.id });
      if (result?.conversationId) {
        Message.success(t('settings.sessionResumed', `Session resumed: ${session.name}`));
        // Navigate to the new conversation created from the session
        void navigate(`/conversation/${result.conversationId}`);
      } else {
        Message.error(t('settings.sessionResumeFailed', 'Failed to resume session'));
      }
    } catch {
      Message.error(t('settings.sessionResumeFailed', 'Failed to resume session'));
    } finally {
      setResumingId(null);
    }
  };

  const handleDelete = (sessionId: string, sessionName: string) => {
    Modal.confirm({
      title: t('settings.deleteSession', 'Delete Session'),
      content: t('settings.deleteSessionConfirm', 'Delete "{{name}}"?', { name: sessionName }),
      okText: t('settings.deleteSession', 'Delete'),
      cancelText: t('common.cancel'),
      okButtonProps: { status: 'warning' },
      style: { borderRadius: '12px' },
      alignCenter: true,
      getPopupContainer: () => document.body,
      onOk: async () => {
        try {
          await ipcBridge.sessionManager.delete.invoke({ id: sessionId });
          Message.success(t('settings.sessionDeleted', 'Session deleted'));
          void refresh();
        } catch {
          Message.error(t('settings.sessionDeleteFailed', 'Failed to delete session'));
        }
      },
    });
  };

  const handleRenameStart = (session: SessionItem) => {
    setRenamingId(session.id);
    setRenameDraft(session.name);
  };

  const handleRenameSubmit = async () => {
    if (!renamingId || !renameDraft.trim()) return;
    try {
      await ipcBridge.sessionManager.rename.invoke({ id: renamingId, name: renameDraft.trim() });
      Message.success(t('settings.sessionRenamed', 'Session renamed'));
      setRenamingId(null);
      void refresh();
    } catch {
      Message.error(t('settings.sessionRenameFailed', 'Failed to rename session'));
    }
  };

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleString();
  };

  if (loading) {
    return (
      <div className='flex-center h-200px'>
        <Spin />
      </div>
    );
  }

  return (
    <div className='flex flex-col gap-8px'>
      <div className='px-16px'>
        <Input.Search
          placeholder={t('settings.searchSessions', 'Search sessions...')}
          value={search}
          onChange={setSearch}
          allowClear
        />
      </div>

      {filtered.length === 0 ? (
        <Empty className='py-40px' description={t('settings.noSessions', 'No saved sessions')} />
      ) : (
        <AionScrollArea className='flex-1 min-h-0'>
          <div className='flex flex-col gap-2px px-8px'>
            {filtered.map((session) => {
              const isResuming = resumingId === session.id;
              const isRenaming = renamingId === session.id;
              return (
                <div
                  key={session.id}
                  className='flex items-center justify-between px-12px py-10px rd-8px bg-aou-1 hover:bg-aou-2 gap-8px'
                >
                  <div className='flex items-center gap-10px min-w-0 flex-1'>
                    <Text theme='outline' size='16' className='text-t-secondary shrink-0' />
                    <div className='min-w-0 flex-1'>
                      {isRenaming ? (
                        <Input
                          size='small'
                          value={renameDraft}
                          onChange={setRenameDraft}
                          onPressEnter={() => void handleRenameSubmit()}
                          onBlur={() => {
                            void handleRenameSubmit();
                          }}
                          autoFocus
                          className='w-full'
                        />
                      ) : (
                        <Typography.Text className='text-14px font-medium block truncate'>
                          {session.name}
                        </Typography.Text>
                      )}
                      <div className='flex items-center gap-6px text-11px text-t-tertiary mt-2px'>
                        <AlarmClock theme='outline' size={12} />
                        <span>{formatDate(session.modified)}</span>
                        {session.messageCount !== undefined && (
                          <span>{session.messageCount} msgs</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className='flex items-center gap-4px shrink-0'>
                    <Tooltip content={t('settings.resumeSession', 'Resume')}>
                      <Button
                        size='mini'
                        type='text'
                        icon={<PlayOne theme='outline' size='16' />}
                        loading={isResuming}
                        onClick={() => void handleResume(session)}
                      />
                    </Tooltip>
                    <Tooltip content={t('settings.renameSession', 'Rename')}>
                      <Button
                        size='mini'
                        type='text'
                        icon={<EditOne theme='outline' size='16' />}
                        onClick={() => handleRenameStart(session)}
                      />
                    </Tooltip>
                    <Tooltip content={t('settings.deleteSession', 'Delete')}>
                      <Button
                        size='mini'
                        type='text'
                        status='danger'
                        icon={<DeleteOne theme='outline' size='16' />}
                        onClick={() => handleDelete(session.id, session.name)}
                      />
                    </Tooltip>
                  </div>
                </div>
              );
            })}
          </div>
        </AionScrollArea>
      )}
    </div>
  );
};

export default SessionsManager;
