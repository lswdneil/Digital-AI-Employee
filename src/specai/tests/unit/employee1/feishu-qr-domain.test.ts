/**
 * Tests for the Lark/Feishu device-flow QR domain fix in channels.ts.
 *
 * The QR must ALWAYS be minted on accounts.feishu.cn (even for Lark) —
 * minting on accounts.larksuite.com yields an open.larksuite.com launcher
 * link that the Lark app rejects as "链接已失效" / "Link expired" (the bug
 * reported). The poll switches to accounts.larksuite.com only once
 * tenant_brand reveals a Lark tenant.
 *
 * These tests assert on the source of channels.ts (pure, no module side
 * effects) so the fix is guarded against regression.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const CHANNELS_SRC = resolve(
  'packages/desktop/src/process/services/employee1/routes/channels.ts'
);

describe('Feishu/Lark QR domain fix', () => {
  const src = readFileSync(CHANNELS_SRC, 'utf-8');

  it('begin always mints the QR on accounts.feishu.cn (never larksuite.com)', () => {
    // The begin request must target the feishu accounts host regardless of
    // isLark — the code comment documents why.
    expect(src).toContain('const baseUrl = FEISHU_ACCOUNTS_URL;');
    // The begin branch mints on FEISHU_ACCOUNTS_URL (larksuite.com appears
    // only inside the explanatory comment, which is fine) and goes through
    // the timeout-guarded feishuDeviceFlowPost helper.
    const beginStart = src.indexOf("provider === 'feishu' || provider === 'lark'");
    const weixinStart = src.indexOf('} else if (provider === \'weixin\') {', beginStart);
    const beginSection = src.slice(beginStart, weixinStart);
    expect(beginSection).toContain('const baseUrl = FEISHU_ACCOUNTS_URL;');
    expect(beginSection).toContain('feishuDeviceFlowPost(baseUrl, body1)');
  });

  it('device-flow requests have a hard timeout and status check (no hang)', () => {
    expect(src).toContain('req2.setTimeout(timeoutMs');
    expect(src).toContain("req2.destroy(new Error(`Feishu request timed out after ${timeoutMs}ms`))");
    expect(src).toContain("'Content-Length': Buffer.byteLength(formBody)");
    expect(src).toContain('resolve({ ok: status >= 200 && status < 300');
  });

  it('requests tenant_brand so polling can detect a Lark tenant', () => {
    expect(src).toContain('request_user_info=open_id%20tenant_brand');
  });

  it('poll resolves the accounts host per device_code and switches to lark on tenant_brand', () => {
    expect(src).toContain('let domain = resolveFeishuInstallDomain(deviceCode)');
    expect(src).toContain("tenantBrand === 'lark' && !hasSecret");
    expect(src).toContain("rememberFeishuInstallDomain(deviceCode, 'lark')");
    expect(src).toContain('feishuAccountsBaseUrl(pollDomain)');
  });

  it('tracks per-device-code domain with a bounded map', () => {
    expect(src).toContain('const feishuInstallDomains = new Map<string, FeishuRegistrationDomain>()');
    expect(src).toContain('MAX_FEISHU_INSTALL_TARGETS');
    expect(src).toContain('function resolveFeishuInstallDomain');
    expect(src).toContain('function rememberFeishuInstallDomain');
  });

  it('documents the larksuite.com "Link expired" root cause', () => {
    // The comment explains WHY feishu.cn is always used — guards future edits.
    expect(src).toContain('链接已失效');
  });
});
