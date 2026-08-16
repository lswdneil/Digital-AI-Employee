/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * useConversationCommandQueue.steer() — unit tests.
 * Verifies the steer action removes the item from the queue on success and
 * keeps it (and reports failure) when the backend call rejects.
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

// Module-level SWR state + a stable mutate that forces a re-render through a
// subscription installed by the mocked useSWR hook — mirrors the real SWR
// contract (stable mutate identity, data snapshot on every render).
const swrMock = vi.hoisted(() => {
  const state = { items: [] as unknown[], isPaused: false };
  let forceRender: () => void = () => {};
  return {
    state,
    setForceRender: (fn: () => void) => {
      forceRender = fn;
    },
    reset: () => {
      state.items = [];
      state.isPaused = false;
      forceRender = () => {};
    },
    mutate: (updater: unknown, _options?: unknown) => {
      const next = typeof updater === 'function' ? (updater as (c: typeof state) => typeof state)(state) : updater;
      // Mutate in place (same object identity) so hooks holding a reference
      // to `state` observe the new contents after the forced re-render.
      state.items = next.items;
      state.isPaused = next.isPaused;
      forceRender();
      return Promise.resolve(state);
    },
  };
});

vi.mock('@/common/utils', () => ({
  uuid: () => 'mock-uuid',
}));

vi.mock('@/renderer/utils/emitter', () => ({
  useAddEventListener: () => {},
}));

vi.mock('@arco-design/web-react', () => ({
  Message: { warning: vi.fn() },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
  }),
}));

vi.mock('swr', async () => {
  const React = await import('react');
  return {
    __esModule: true,
    default: () => {
      const [, force] = React.useReducer((x: number) => x + 1, 0);
      React.useEffect(() => {
        swrMock.setForceRender(force);
      }, []);
      // Fresh data object per render: reference change lets the hook's
      // `useEffect([data])` resync its stateRef alongside the forced render.
      return {
        data: { items: swrMock.state.items.slice(), isPaused: swrMock.state.isPaused },
        mutate: swrMock.mutate,
      };
    },
  };
});

import { useConversationCommandQueue } from '@/renderer/pages/conversation/platforms/useConversationCommandQueue';
import type { ConversationCommandQueueItem } from '@/renderer/pages/conversation/platforms/useConversationCommandQueue';

const renderQueue = (isBusy = true) =>
  renderHook(() =>
    useConversationCommandQueue({
      conversation_id: 'conv-1',
      enabled: true,
      isBusy,
      onExecute: vi.fn().mockResolvedValue(undefined),
    })
  );

describe('useConversationCommandQueue.steer', () => {
  beforeEach(() => {
    swrMock.reset();
    vi.clearAllMocks();
  });

  it('removes the item from the queue when the backend steer succeeds', async () => {
    const onSteer = vi.fn().mockResolvedValue(undefined);
    const { result } = renderQueue();

    // Seed the queue via the public enqueue API so stateRef mirrors SWR data.
    const enqueued = await act(async () => result.current.enqueue({ input: 'steer me', files: [] })) as ConversationCommandQueueItem | null;
    expect(enqueued).not.toBeNull();
    await waitFor(() => expect(result.current.items.some((i) => i.id === enqueued!.id)).toBe(true));

    const ok = await act(async () => result.current.steer(enqueued!.id, onSteer));
    expect(onSteer).toHaveBeenCalledWith(expect.objectContaining({ id: enqueued!.id }));
    expect(ok).toBe(true);
    // Item removed from the queue after success.
    await waitFor(() => expect(result.current.items.some((i) => i.id === enqueued!.id)).toBe(false));
  });

  it('returns false and keeps the item when the backend steer rejects', async () => {
    const onSteer = vi.fn().mockRejectedValue(new Error('backend down'));
    const { result } = renderQueue();

    const enqueued = await act(async () => result.current.enqueue({ input: 'will fail', files: [] })) as ConversationCommandQueueItem | null;
    expect(enqueued).not.toBeNull();
    await waitFor(() => expect(result.current.items.some((i) => i.id === enqueued!.id)).toBe(true));

    const ok = await act(async () => result.current.steer(enqueued!.id, onSteer));
    expect(ok).toBe(false);
    expect(onSteer).toHaveBeenCalled();
    // Item still present after failure.
    expect(result.current.items.some((i) => i.id === enqueued!.id)).toBe(true);
  });

  it('returns false when the item is not in the queue', async () => {
    const { result } = renderQueue();
    const ok = await act(async () => result.current.steer('missing-id', vi.fn()));
    expect(ok).toBe(false);
  });

  it('returns false when the queue is disabled', async () => {
    const { result } = renderHook(() =>
      useConversationCommandQueue({
        conversation_id: 'conv-1',
        enabled: false,
        isBusy: false,
        onExecute: vi.fn().mockResolvedValue(undefined),
      })
    );
    const ok = await act(async () => result.current.steer('x', vi.fn()));
    expect(ok).toBe(false);
  });
});
