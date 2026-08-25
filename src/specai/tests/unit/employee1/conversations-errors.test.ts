/**
 * Unit tests for the conversation error-semantics helpers introduced with the
 * conversation-core fixes: sanitizeError maps raw backend failures to
 * user-safe, actionable text without leaking keys or stack traces.
 */
import { describe, expect, it } from 'vitest';
import { sanitizeError } from '@process/services/employee1/routes/conversations';

describe('sanitizeError', () => {
  it('maps the 120s timeout to a clear abort message', () => {
    expect(sanitizeError('Prompt timed out after 120s')).toContain('处理超时');
    expect(sanitizeError('Prompt timed out after 120s')).toContain('120 秒');
  });

  it('maps auth failures to an API-key hint without leaking the raw error', () => {
    const out = sanitizeError('401 Unauthorized: No API key found for provider deepseek sk-abc123');
    expect(out).toContain('认证失败');
    expect(out).not.toContain('sk-abc123');
  });

  it('maps quota / rate-limit failures to a retry hint', () => {
    expect(sanitizeError('429 Too Many Requests')).toContain('受限');
    expect(sanitizeError('Monthly usage limit reached')).toContain('受限');
  });

  it('maps "agent already processing" to a wait hint', () => {
    expect(sanitizeError('Agent is already processing. Specify streamingBehavior')).toContain('仍在处理中');
  });

  it('keeps a short generic message with a prefix', () => {
    expect(sanitizeError('boom')).toBe('处理失败：boom');
  });

  it('truncates long generic errors', () => {
    const long = 'x'.repeat(500);
    const out = sanitizeError(long);
    expect(out.length).toBeLessThan(200);
    expect(out.startsWith('处理失败：')).toBe(true);
  });

  it('handles empty / unknown input', () => {
    expect(sanitizeError('')).toBe('处理失败：未知错误。');
    expect(sanitizeError('   ')).toBe('处理失败：未知错误。');
  });
});
