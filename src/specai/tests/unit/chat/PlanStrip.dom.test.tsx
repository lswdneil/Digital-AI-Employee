/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import PlanStrip from '@/renderer/components/chat/PlanStrip';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
  }),
}));

// PlanStrip fetches through httpBridge.httpRequest (JWT-attached), not raw fetch.
const mockHttpRequest = vi.fn();
vi.mock('@/common/adapter/httpBridge', () => ({
  httpRequest: (...args: unknown[]) => mockHttpRequest(...args),
}));

beforeEach(() => {
  vi.clearAllMocks();
  // Simulate the Electron renderer exposing the backend port.
  (window as unknown as { __backendPort?: number }).__backendPort = 7719;
});

const planMessage = (entries: Array<{ content: string; status?: string }>) => ({
  items: [{ type: 'plan', content: { entries } }],
});

describe('PlanStrip', () => {
  it('renders nothing when the conversation has no plan messages', async () => {
    mockHttpRequest.mockResolvedValueOnce({ items: [{ type: 'text', content: 'hi' }] });
    const { container } = render(<PlanStrip conversation_id='conv-1' />);
    await waitFor(() => expect(mockHttpRequest).toHaveBeenCalled());
    expect(container.querySelector('[data-plan-strip]')).toBeNull();
  });

  it('renders plan entries with status glyphs and count', async () => {
    mockHttpRequest.mockResolvedValueOnce(
      planMessage([
        { content: 'step one', status: 'completed' },
        { content: 'step two', status: 'in_progress' },
        { content: 'step three' },
      ])
    );
    render(<PlanStrip conversation_id='conv-1' />);
    await waitFor(() => expect(screen.getByText(/step one/)).toBeTruthy());
    expect(screen.getByText(/step two/)).toBeTruthy();
    expect(screen.getByText(/step three/)).toBeTruthy();
    // count shows done/total
    expect(screen.getByText(/1\/3/)).toBeTruthy();
    // completed glyph
    expect(screen.getByText('✓')).toBeTruthy();
  });

  it('collapses and expands on header click', async () => {
    mockHttpRequest.mockResolvedValueOnce(
      planMessage([
        { content: 'only task', status: 'completed' },
      ])
    );
    const { container } = render(<PlanStrip conversation_id='conv-1' />);
    await waitFor(() => expect(screen.getByText(/only task/)).toBeTruthy());

    // Collapse: list hidden
    fireEvent.click(container.querySelector('[data-plan-strip] button')!);
    expect(screen.queryByText(/only task/)).toBeNull();

    // Expand again
    fireEvent.click(container.querySelector('[data-plan-strip] button')!);
    expect(screen.getByText(/only task/)).toBeTruthy();
  });

  it('renders nothing when fetch fails', async () => {
    mockHttpRequest.mockRejectedValueOnce(new Error('network'));
    const { container } = render(<PlanStrip conversation_id='conv-1' />);
    await waitFor(() => expect(mockHttpRequest).toHaveBeenCalled());
    expect(container.querySelector('[data-plan-strip]')).toBeNull();
  });

  it('polls and reflects plan entries changes', async () => {
    // First poll: one pending entry. Second poll (after 3s): completed + new entry.
    mockHttpRequest.mockResolvedValueOnce(
      planMessage([{ content: 'step a', status: 'pending' }])
    );
    mockHttpRequest.mockResolvedValueOnce(
      planMessage([
        { content: 'step a', status: 'completed' },
        { content: 'step b', status: 'in_progress' },
      ])
    );
    render(<PlanStrip conversation_id='conv-1' />);
    await waitFor(() => expect(screen.getByText(/step a/)).toBeTruthy());
    expect(screen.getByText(/0\/1/)).toBeTruthy();

    // Advance past the 3s poll interval; the second mock response applies.
    await waitFor(() => expect(screen.getByText(/step b/)).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByText(/step a/)).toBeTruthy();
    expect(screen.getByText(/1\/2/)).toBeTruthy();
  });
});
