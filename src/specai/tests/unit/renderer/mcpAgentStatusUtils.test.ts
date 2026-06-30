import { describe, expect, it } from 'vitest';

import { isDisplayableMcpAgentSource, sanitizeMcpAgentInstallStatus } from '@/renderer/hooks/mcp/mcpAgentStatusUtils';

describe('mcpAgentStatusUtils', () => {
  it('hides the internal specai config source from install status', () => {
    expect(isDisplayableMcpAgentSource('specai')).toBe(false);
    expect(isDisplayableMcpAgentSource('specai')).toBe(false);
    expect(isDisplayableMcpAgentSource('claude')).toBe(true);
  });

  it('removes specai from cached agent install status', () => {
    expect(
      sanitizeMcpAgentInstallStatus({
        'chrome-devtools': ['claude', 'specai', 'codex'],
        'db-only-server': ['specai'],
      })
    ).toEqual({
      'chrome-devtools': ['claude', 'codex'],
    });
  });
});
