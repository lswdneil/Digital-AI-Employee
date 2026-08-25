/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Tests for stripThinkingBlocks — the WeChat reply sanitizer that removes
 * the model's chain-of-thought (leaked as <thinking> blocks or dedicated
 * thinking parts) so users never see the reasoning behind the reply.
 */

import { describe, it, expect } from 'vitest';
import { stripThinkingBlocks } from '@process/services/employee1/agent-service';

describe('stripThinkingBlocks', () => {
  it('strips <thinking> block from assistant text', () => {
    const text =
      '<thinking>收到一条来自微信用户的消息。根据系统设计，微信消息会转发给 Pi SDK Agent…</thinking>\n\n你好！我是「1号员工」数字助理 🤖';
    const out = stripThinkingBlocks(text);
    expect(out).not.toContain('<thinking>');
    expect(out).not.toContain('收到一条来自微信用户');
    expect(out).toContain('你好！我是「1号员工」');
  });

  it('strips multiple thinking blocks', () => {
    const out = stripThinkingBlocks('<thinking>第一步推理</thinking>中间<thinking>第二步推理</thinking>最终答复');
    expect(out).toBe('中间最终答复');
  });

  it('returns text unchanged when no thinking block', () => {
    const text = '你好，有什么可以帮你？';
    expect(stripThinkingBlocks(text)).toBe(text);
  });

  it('handles empty input', () => {
    expect(stripThinkingBlocks('')).toBe('');
  });

  it('trims surrounding whitespace', () => {
    expect(stripThinkingBlocks('  你好  ')).toBe('你好');
  });
});
