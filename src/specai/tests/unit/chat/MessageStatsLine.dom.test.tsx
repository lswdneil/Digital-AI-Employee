/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MessageStatsLine from '@/renderer/pages/conversation/Messages/components/MessageStatsLine';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    // Minimal i18next-compatible mock supporting both call shapes:
    //   t(key, { defaultValue })        — two-arg form
    //   t(key, defaultValue, options)   — three-arg form with {{var}} interpolation
    t: (key: string, second?: string | { defaultValue?: string }, options?: Record<string, unknown>) => {
      let s = key;
      if (typeof second === 'string') {
        s = second;
      } else if (second && typeof second === 'object' && 'defaultValue' in second) {
        s = second.defaultValue ?? key;
      }
      if (options) {
        for (const [k, v] of Object.entries(options)) {
          s = s.split(`{{${k}}}`).join(String(v));
        }
      }
      return s;
    },
  }),
}));

describe('MessageStatsLine', () => {
  it('renders token counts and cost without runtime stats', () => {
    render(
      <MessageStatsLine
        totalTokens={10500}
        inputTokens={10000}
        outputTokens={500}
        cost={0.00006}
      />
    );
    // 10K 输入 · 500 输出 · 成本 ¥0.00006 · tokens · 本回合
    expect(screen.getByText(/10K/)).toBeTruthy();
    expect(screen.getByText(/500/)).toBeTruthy();
    expect(screen.getByText(/¥0\.00006/)).toBeTruthy();
    expect(screen.getByText(/tokens · 本回合/)).toBeTruthy();
  });

  it('renders turns/steps group and llm+tool durations when runtime stats present', () => {
    render(
      <MessageStatsLine
        totalTokens={10500}
        inputTokens={10000}
        outputTokens={500}
        runtimeStats={{ turns: 2, steps: 3, llmMs: 125000, toolMs: 40000, outputTokens: 500 }}
      />
    );
    expect(screen.getByText(/2 轮 · 3 步/)).toBeTruthy();
    expect(screen.getByText(/模型 2m5s/)).toBeTruthy();
    expect(screen.getByText(/工具 40s/)).toBeTruthy();
    // tok/s = 500 tokens / 125s = 4 tok/s
    expect(screen.getByText(/4\s*tok\/s/)).toBeTruthy();
  });

  it('omits duration groups when times are zero', () => {
    render(
      <MessageStatsLine
        totalTokens={100}
        inputTokens={100}
        outputTokens={0}
        runtimeStats={{ turns: 1, steps: 1, llmMs: 0, toolMs: 0, outputTokens: 0 }}
      />
    );
    expect(screen.getByText(/1 轮 · 1 步/)).toBeTruthy();
    expect(screen.queryByText(/模型/)).toBeNull();
    expect(screen.queryByText(/工具/)).toBeNull();
  });

  it('omits cost when cost is missing or falsy', () => {
    render(
      <MessageStatsLine totalTokens={100} inputTokens={100} outputTokens={0} />
    );
    expect(screen.queryByText(/成本/)).toBeNull();
  });

  it('shows cache-hit percent only when cacheRead > 0', () => {
    render(
      <MessageStatsLine
        totalTokens={10500}
        inputTokens={10000}
        outputTokens={500}
        runtimeStats={{ turns: 1, steps: 1, llmMs: 1000, toolMs: 0, outputTokens: 500, cacheRead: 9000, cacheWrite: 1000 }}
      />
    );
    // 9000 / (10000 + 9000 + 1000) = 45%
    expect(screen.getByText(/缓存命中/)).toBeTruthy();
    expect(screen.getByText(/45%/)).toBeTruthy();
  });

  it('omits cache-hit group when cacheRead is zero or absent', () => {
    render(
      <MessageStatsLine
        totalTokens={10500}
        inputTokens={10000}
        outputTokens={500}
        runtimeStats={{ turns: 1, steps: 1, llmMs: 1000, toolMs: 0, outputTokens: 500 }}
      />
    );
    expect(screen.queryByText(/缓存命中/)).toBeNull();
  });

  it('applies D+B semantic color classes per data group', () => {
    render(
      <MessageStatsLine
        totalTokens={10500}
        inputTokens={10000}
        outputTokens={500}
        cost={0.00006}
        runtimeStats={{ turns: 2, steps: 3, llmMs: 125000, toolMs: 40000, outputTokens: 500 }}
      />
    );
    const stats = screen.getByText(/tokens · 本回合/).parentElement!;
    const hasClass = (text: RegExp, cls: string): boolean => {
      // CSS Modules hashes class names in tests (e.g. _output_1ybif_1),
      // and group classes mix case (groupCost), so match case-insensitively.
      return Array.from(stats.querySelectorAll('span, b')).some(
        (n) => n.textContent && text.test(n.textContent) && String(n.className).toLowerCase().includes(cls.toLowerCase())
      );
    };
    // durations group → warning; input b → info; output b → success; cost b → brand
    expect(hasClass(/模型 2m5s/, 'groupDurations')).toBe(true);
    expect(hasClass(/^10K$/, 'input')).toBe(true);
    expect(hasClass(/^500$/, 'output')).toBe(true);
    expect(hasClass(/¥0\.00006/, 'cost')).toBe(true);
    expect(hasClass(/tokens · 本回合/, 'label')).toBe(true);
  });
});
