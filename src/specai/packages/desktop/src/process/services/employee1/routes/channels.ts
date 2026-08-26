/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Real channel route handlers for Employee #1.
 *
 * Wires ChannelManager + plugin instances (Lark, WeCom) to the HTTP API
 * consumed by the frontend IPC bridge. Handles plugin lifecycle, pairing
 * flows, authorized users, and active sessions with JSON persistence.
 */

import type http from 'http';
import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import type { ChannelPlugin, ChannelConfig, ChannelMessage } from '../channels/channel-plugin';
import { ChannelManager } from '../channels/channel-plugin';
import { LarkChannel } from '../channels/lark';
import { WeComChannel } from '../channels/wecom';
import { TelegramChannel } from '../channels/telegram';
import { DingTalkChannel } from '../channels/dingtalk';
import { getDataPath } from '@process/utils/utils';
import { getMonitorStatus, getBridgeToken, disconnectWeixinAccounts } from '../channels/weixin-bridge';
import type {
  IChannelPluginStatus,
  IChannelPairingRequest,
  IChannelUser,
  IChannelSession,
} from '@/common/types/channel/channel';
/** Extract a safe error message from an unknown catch value. */
function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Lark/Feishu device-flow accounts hosts. The QR must ALWAYS be minted on
 * accounts.feishu.cn — minting on accounts.larksuite.com yields an
 * open.larksuite.com launcher link that the Lark app rejects as "链接已失效"
 * / "Link expired" (same issue DeepSeek-GUI fixed). The poll switches to
 * accounts.larksuite.com only once tenant_brand reveals a Lark tenant.
 */
const FEISHU_ACCOUNTS_URL = 'https://accounts.feishu.cn';
const LARK_ACCOUNTS_URL = 'https://accounts.larksuite.com';
type FeishuRegistrationDomain = 'feishu' | 'lark';

/** Per device_code: which accounts host to poll (switches feishu -> lark once the tenant brand is known). */
const feishuInstallDomains = new Map<string, FeishuRegistrationDomain>();
const MAX_FEISHU_INSTALL_TARGETS = 64;

function feishuAccountsBaseUrl(domain: FeishuRegistrationDomain): string {
  return domain === 'lark' ? LARK_ACCOUNTS_URL : FEISHU_ACCOUNTS_URL;
}

function rememberFeishuInstallDomain(deviceCode: string, domain: FeishuRegistrationDomain): void {
  feishuInstallDomains.delete(deviceCode);
  feishuInstallDomains.set(deviceCode, domain);
  while (feishuInstallDomains.size > MAX_FEISHU_INSTALL_TARGETS) {
    const oldest = feishuInstallDomains.keys().next().value;
    if (oldest !== undefined) feishuInstallDomains.delete(oldest);
  }
}

function resolveFeishuInstallDomain(deviceCode: string): FeishuRegistrationDomain {
  // Default feishu: minted on feishu.cn; the domain switches once
  // tenant_brand reveals a Lark tenant.
  return feishuInstallDomains.get(deviceCode) ?? 'feishu';
}

/**
 * The WeChat bridge is a local process; only allow loopback URLs so a caller
 * cannot turn httpPostJson into an SSRF probe against internal services.
 */
function resolveBridgeUrl(candidate: unknown): string {
  const raw = (typeof candidate === 'string' && candidate) || process.env.WEIXIN_BRIDGE_URL || 'http://127.0.0.1:18790/api/v1/admin/rpc';
  try {
    const u = new URL(raw);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      if (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '::1') {
        return raw;
      }
    }
  } catch { /* fall through to default below */ }
  return 'http://127.0.0.1:18790/api/v1/admin/rpc';
}

/** Response shape of the Lark/Feishu OAuth device-flow endpoints. */
interface LarkOAuthResult {
  verification_uri_complete?: string;
  device_code?: string;
  error_description?: string;
  user_code?: string;
  interval?: string | number;
  expire_in?: string | number;
  expires_in?: string | number;
  error?: string;
  message?: string;
  client_id?: string;
  client_secret?: string;
  user_info?: { tenant_brand?: string; open_id?: string };
}

/**
 * POST a form body to the Feishu/Lark device-flow endpoint with a hard
 * timeout and HTTP status check (mirrors DeepSeek-GUI's postForm/postFormResult
 * which use AbortSignal.timeout(10_000)). Without this, a hanging upstream
 * keeps the QR handler's promise unsettled forever, accumulating sockets.
 */
function feishuDeviceFlowPost(
  baseUrl: string,
  formBody: string,
  timeoutMs = 10_000
): Promise<{ ok: boolean; status: number; data: LarkOAuthResult }> {
  const https = require('https');
  return new Promise((resolve, reject) => {
    const req2 = https.request(baseUrl + '/oauth/v1/app/registration', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(formBody),
      },
    }, (res2: http.IncomingMessage) => {
      let d = '';
      res2.on('data', (c: string) => d += c);
      res2.on('end', () => {
        let parsed: LarkOAuthResult;
        try {
          parsed = JSON.parse(d);
        } catch {
          // Non-JSON (e.g. an HTML error page from a gateway) — surface the
          // status and a sanitized snippet instead of leaking raw HTML.
          const status = res2.statusCode ?? 0;
          reject(new Error(`Feishu request HTTP ${status}: ${d.trim().slice(0, 200) || 'non-JSON response'}`));
          return;
        }
        const status = res2.statusCode ?? 0;
        resolve({ ok: status >= 200 && status < 300, status, data: parsed });
      });
    });
    req2.setTimeout(timeoutMs, () => {
      req2.destroy(new Error(`Feishu request timed out after ${timeoutMs}ms`));
    });
    req2.on('error', reject);
    req2.write(formBody);
    req2.end();
  });
}

/** Extract a safe error message from a device-flow response (DeepSeek-GUI chain). */
function feishuFlowError(data: LarkOAuthResult, status: number): string {
  return data.error_description || data.message || (status ? `HTTP ${status}` : 'Feishu request failed');
}

/** A pending pairing request surfaced from a Lark/WeCom channel. */
interface ChannelPairing {
  code: string;
  platformUserId: string;
  platformType: string;
  display_name?: string;
  requestedAt: number;
  expiresAt: number;
}

/** An authorized user surfaced from a Lark/WeCom channel. */
interface ChannelUser {
  id: string;
  platformUserId: string;
  platformType: string;
  display_name?: string;
  authorizedAt: number;
  lastActive?: number;
  session_id?: string;
}


const PLUGIN_CONFIGS_FILE = 'employee1-channel-configs.json';

let _manager: ChannelManager | null = null;
const _lark = new LarkChannel();
const _wecom = new WeComChannel();
const _telegram = new TelegramChannel();
const _dingtalk = new DingTalkChannel();

interface PluginConfig extends ChannelConfig {
  enabled: boolean;
  credentials: Record<string, unknown>;
  extra: Record<string, unknown>;
}

interface ChannelStore {
  plugins: Record<string, PluginConfig>;
}

function storePath(): string {
  return path.join(getDataPath(), PLUGIN_CONFIGS_FILE);
}

function readStore(): ChannelStore {
  try {
    const raw = fs.readFileSync(storePath(), 'utf-8');
    return JSON.parse(raw) as ChannelStore;
  } catch {
    return { plugins: {} };
  }
}

function writeStore(store: ChannelStore): void {
  const fp = storePath();
  const dir = path.dirname(fp);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = fp + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmp, fp);
}

function getManager(): ChannelManager {
  if (!_manager) {
    _manager = new ChannelManager();
    _manager.register(_lark);
    _manager.register(_wecom);
    _manager.register(_telegram);
    _manager.register(_dingtalk);
    const store = readStore();
    for (const plugin of [_lark, _wecom, _telegram, _dingtalk]) {
      const cfg = store.plugins[plugin.id] || { enabled: false, credentials: {}, extra: {} };
      plugin.initialize(cfg).catch((err: Error) =>
        console.error('[Channels] Failed to init ' + plugin.id + ':', errMsg(err))
      );
    }
  }
  return _manager;
}

async function applyConfig(pluginId: string, cfg: PluginConfig): Promise<void> {
  const store = readStore();
  store.plugins[pluginId] = cfg;
  writeStore(store);
  const manager = getManager();
  const plugin = manager.getPlugin(pluginId);
  if (!plugin) throw new Error('Plugin "' + pluginId + '" not found');
  // Telegram: the frontend form posts credentials.token; TelegramChannel
  // reads config.botToken — bridge the field names here so the saved config
  // initializes the channel correctly.
  if (plugin instanceof TelegramChannel) {
    const creds = cfg.credentials || {};
    const token = String(creds.token || creds.botToken || '');
    cfg = { ...cfg, botToken: token };
  }
  // DingTalk: frontend posts client_id/client_secret (AppKey/AppSecret) —
  // normalize aliases so the channel always sees a canonical shape.
  if (plugin instanceof DingTalkChannel) {
    const creds = cfg.credentials || {};
    cfg = {
      ...cfg,
      credentials: {
        ...creds,
        client_id: creds.client_id || creds.clientId || creds.appKey || '',
        client_secret: creds.client_secret || creds.clientSecret || creds.appSecret || '',
      },
    };
  }
  if (cfg.enabled) {
    const wasRunning = plugin.isRunning();
    // Detect runtime credential changes so a running channel is rebuilt with
    // the new credentials instead of silently keeping the old connection
    // (DeepSeek-GUI recomputes channelKeys and reconnects on change).
    let credsChanged = false;
    if (wasRunning && plugin instanceof LarkChannel) {
      const oldKey = plugin.getCredentialKey();
      await plugin.initialize(cfg);
      credsChanged = plugin.getCredentialKey() !== oldKey;
      if (credsChanged) await plugin.stop();
    } else {
      await plugin.initialize(cfg);
    }
    if (!plugin.isRunning()) await plugin.start();
  } else {
    if (plugin.isRunning()) await plugin.stop();
  }
}

function getPluginConfig(pluginId: string): PluginConfig {
  const store = readStore();
  return store.plugins[pluginId] || { enabled: false, credentials: {}, extra: {} };
}

/**
 * Persist a plugin's config (credentials/extra) to disk without restarting it.
 * Used by channels themselves (e.g. Lark approving a pairing code by reply)
 * so authorizations survive app restarts — mirrors what the approve endpoint
 * does after a settings-page approval.
 */
export function persistChannelPluginConfig(pluginId: string, extra: Record<string, unknown>): void {
  const cfg = getPluginConfig(pluginId);
  const newCfg: PluginConfig = { ...cfg, extra: { ...cfg.extra, ...extra } };
  const s = readStore();
  s.plugins[pluginId] = newCfg;
  writeStore(s);
}

function buildPluginStatus(plugin: ChannelPlugin): IChannelPluginStatus {
  const cfg = getPluginConfig(plugin.id);
  const running = plugin.isRunning();
  const hasToken = !!cfg.credentials?.app_secret
    || !!cfg.credentials?.webhook_key
    || !!cfg.credentials?.app_id
    || !!cfg.credentials?.client_secret
    || !!cfg.credentials?.token;

  let extensionMeta: IChannelPluginStatus['extensionMeta'];
  if (plugin.id === 'lark') {
    extensionMeta = {
      description: 'Feishu / Lark messaging integration',
      extensionName: 'Lark Channel',
      credentialFields: [
        { key: 'app_id', label: 'App ID', type: 'text', required: true },
        { key: 'app_secret', label: 'App Secret', type: 'password', required: true },
        { key: 'domain', label: 'Domain (feishu | lark)', type: 'text', required: false },
        { key: 'encrypt_key', label: 'Encrypt Key', type: 'password', required: false },
        { key: 'verification_token', label: 'Verification Token', type: 'password', required: false },
      ],
      configFields: [],
    };
  } else if (plugin.id === 'wecom') {
    extensionMeta = {
      description: 'WeChat Work / WeCom Bot integration',
      extensionName: 'WeCom Channel',
      credentialFields: [
        { key: 'webhook_key', label: 'Webhook Key', type: 'password', required: true },
      ],
      configFields: [
        { key: 'callback_config.port', label: 'Callback Port', type: 'number', required: false, default: 0 },
      ],
    };
  } else if (plugin.id === 'dingtalk') {
    extensionMeta = {
      description: 'DingTalk Bot integration (Stream mode)',
      extensionName: 'DingTalk Channel',
      credentialFields: [
        { key: 'client_id', label: 'Client ID (AppKey)', type: 'text', required: true },
        { key: 'client_secret', label: 'Client Secret (AppSecret)', type: 'password', required: true },
      ],
      configFields: [],
    };
  }

  let activeUsers = 0;
  if (plugin instanceof LarkChannel) activeUsers = plugin.getAuthorizedUsers().length;
  else if (plugin instanceof WeComChannel) activeUsers = plugin.getAuthorizedUsers().length;
  else if (plugin instanceof DingTalkChannel) activeUsers = plugin.getAuthorizedUsers().length;

  return {
    id: plugin.id,
    type: plugin.platform,
    name: plugin.name,
    enabled: cfg.enabled,
    connected: running,
    status: running ? 'connected' : 'disconnected',
    last_connected: running ? Date.now() : undefined,
    activeUsers,
    hasToken,
    isExtension: true,
    extensionMeta,
  };
}

function buildSessions(plugin: ChannelPlugin): IChannelSession[] {
  let users: Array<{
    id: string; platformUserId: string; display_name?: string;
    authorizedAt: number; lastActive?: number; session_id?: string;
  }> = [];
  if (plugin instanceof LarkChannel || plugin instanceof WeComChannel || plugin instanceof DingTalkChannel) {
    users = plugin.getAuthorizedUsers();
  }
  return users.map((u): {
    id: string;
    user_id: string;
    agent_type: string;
    conversation_id: string | undefined;
    workspace: string | undefined;
    chatId: string;
    created_at: number;
    lastActivity: number;
  } => ({
    id: u.session_id || ('sess-' + plugin.id + '-' + u.platformUserId),
    user_id: u.id,
    agent_type: 'employee1',
    conversation_id: undefined,
    workspace: undefined,
    chatId: u.platformUserId,
    created_at: u.authorizedAt,
    lastActivity: u.lastActive || u.authorizedAt,
  }));
}

function parseBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    let body = '';
    const finish = () => {
      try { resolve(body ? JSON.parse(body) : null); }
      catch { resolve(null); }
    };
    req.on('data', (chunk: Buffer) => { body += chunk.toString(); if (body.length > 65536) req.destroy(); });
    req.on('end', finish);
    // req.destroy() (oversized body) or a client abort must not leave the
    // awaiting handler hanging forever.
    req.on('error', () => resolve(null));
    req.on('close', () => { if (body.length > 65536) resolve(null); });
  });
}

function setCorsHeaders(res: http.ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function json(res: http.ServerResponse, data: unknown, status = 200): void {
  setCorsHeaders(res);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: true, data }));
}
function jsonError(res: http.ServerResponse, error: string, status = 400): void {
  setCorsHeaders(res);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: false, error }));
}

/**
 * POST JSON to a URL and parse the JSON-RPC response.
 * Used for WeChat bridge communication (openclaw-gateway compatible).
 */
async function httpPostJson(url: string, body: string, timeoutMs: number): Promise<Record<string, unknown>> {
  try {
    const u = new URL(url);
    const httpModule = u.protocol === 'https:' ? require('https') : require('http');
    // Bridge token: the weixin-bridge RPC endpoint requires X-Bridge-Token
    // (per-process random). Inject it lazily to avoid a circular import —
    // the token is only needed for requests to the local bridge.
    let bridgeTokenHeader: Record<string, string> = {};
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') {
      try {
        const token = getBridgeToken();
        if (token) bridgeTokenHeader = { 'X-Bridge-Token': token };
      } catch { /* bridge module not loaded — leave header absent */ }
    }
    return await new Promise<Record<string, unknown>>((resolve) => {
      const req = httpModule.request({
        hostname: u.hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: u.pathname + u.search,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...bridgeTokenHeader },
        timeout: timeoutMs,
      }, (res2: http.IncomingMessage) => {
        let d = '';
        res2.on('data', (c: string) => d += c);
        res2.on('end', () => {
          try {
            const j = JSON.parse(d);
            if (j.error) {
              const msg = j.error.message || JSON.stringify(j.error);
              resolve({ ok: false, message: msg });
            } else if (j.result && typeof j.result === 'object') {
              resolve({ ok: true, ...j.result });
            } else if (j.payload && typeof j.payload === 'object') {
              resolve({ ok: true, ...j.payload });
            } else if (j.result) {
              resolve({ ok: true, result: j.result });
            } else {
              resolve({ ok: true, ...j });
            }
          } catch {
            resolve({ ok: false, message: d.trim() || '桥接服务器无响应' });
          }
        });
      });
      req.on('error', (err: Error) => resolve({ ok: false, message: errMsg(err) }));
      req.on('timeout', () => { req.destroy(); resolve({ ok: false, message: '桥接请求超时' }); });
      req.write(body);
      req.end();
    });
  } catch (err: unknown) {
    return { ok: false, message: errMsg(err) };
  }
}

export async function handleChannelRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
): Promise<boolean> {
  if (!pathname.startsWith('/api/channel/')) return false;

  try {
    if (req.method === 'GET' && pathname === '/api/channel/plugins') {
      const manager = getManager();
      const statuses = manager.getStatuses().map((p) => {
        const plugin = manager.getPlugin(p.id);
        return plugin ? buildPluginStatus(plugin) : {
          id: p.id, type: p.platform, name: p.name,
          enabled: false, connected: p.running,
          status: p.running ? 'connected' : 'disconnected',
          activeUsers: 0, hasToken: false, isExtension: true,
        } as IChannelPluginStatus;
      });
      json(res, statuses);
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/channel/plugins/enable') {
      const body = await parseBody(req) as Record<string, unknown> | null;
      if (!body || !body.plugin_id) { jsonError(res, 'Missing plugin_id'); return true; }
      const pluginId = body.plugin_id as string;
      const config = (body.config as Record<string, unknown>) || {};
      const oldCfg = getPluginConfig(pluginId);
      // Merge extra instead of replacing it wholesale — otherwise a config
      // save that doesn't carry extra.authorizedUsers (e.g. from the QR
      // authorize flow or a Lark pairing-code approval) wipes the persisted
      // authorization list on disk.
      const newCfg: PluginConfig = {
        enabled: true,
        credentials: (config.credentials as Record<string, unknown>) || oldCfg.credentials,
        extra: { ...(oldCfg.extra || {}), ...config },
      };
      await applyConfig(pluginId, newCfg);
      json(res, { plugin_id: pluginId, enabled: true });
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/channel/plugins/disable') {
      const body = await parseBody(req) as Record<string, unknown> | null;
      if (!body || !body.plugin_id) { jsonError(res, 'Missing plugin_id'); return true; }
      const pluginId = body.plugin_id as string;
      const oldCfg = getPluginConfig(pluginId);
      const newCfg: PluginConfig = { ...oldCfg, enabled: false };
      await applyConfig(pluginId, newCfg);
      json(res, { plugin_id: pluginId, enabled: false });
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/channel/plugins/test') {
      const body = await parseBody(req) as Record<string, unknown> | null;
      if (!body || !body.plugin_id) { jsonError(res, 'Missing plugin_id'); return true; }
      const pluginId = body.plugin_id as string;
      const token = body.token as string || '';
      const extraConfig = body.extra_config as Record<string, unknown> || {};
      const manager = getManager();
      const plugin = manager.getPlugin(pluginId);
      if (!plugin) { jsonError(res, 'Plugin "' + pluginId + '" not found', 404); return true; }
      try {
        const testCfg: PluginConfig = {
          enabled: true,
          credentials: { ...extraConfig, webhook_key: token, app_secret: token, app_id: extraConfig.app_id || '' },
          extra: {},
        };
        await plugin.initialize(testCfg);
        const hasCredentials = pluginId === 'lark'
          ? !!testCfg.credentials.app_id && !!testCfg.credentials.app_secret
          : !!testCfg.credentials.webhook_key || !!token;
        json(res, {
          success: hasCredentials,
          bot_username: hasCredentials ? 'bot@' + pluginId : undefined,
          error: hasCredentials ? undefined : 'Missing required credentials',
        });
      } catch (err: unknown) { json(res, { success: false, error: errMsg(err) }); }
      return true;
    }

    // POST /api/channel/qr/start — Generate QR code for channel authorization
    // Matches DeepSeek-GUI's startClawImInstallQr pattern
    if (req.method === 'POST' && pathname === '/api/channel/qr/start') {
      const body = await parseBody(req) as Record<string, unknown> | null;
      const provider = (body?.provider as string) || '';
      const isLark = body?.isLark === true;

      try {
        if (provider === 'feishu' || provider === 'lark') {
          // Always begin on Feishu — even for Lark. The official Lark CLI and
          // the larksuite SDK both mint the QR on accounts.feishu.cn (so the
          // user scans an open.feishu.cn launcher link) and only switch to
          // Lark while polling once tenant_brand comes back "lark". Minting on
          // accounts.larksuite.com yields an open.larksuite.com link that the
          // Lark app rejects as "链接已失效" / "Link expired".
          const baseUrl = FEISHU_ACCOUNTS_URL;
          // request_user_info includes tenant_brand so polling can detect a
          // Lark tenant and switch the accounts host accordingly.
          const body1 = 'action=begin&archetype=PersonalAgent&auth_method=client_secret&request_user_info=open_id%20tenant_brand';
          const flow = await feishuDeviceFlowPost(baseUrl, body1);
          if (!flow.ok) {
            json(res, { ok: false, message: feishuFlowError(flow.data, flow.status) });
            return true;
          }
          const result = flow.data;
          const url = result.verification_uri_complete || '';
          const deviceCode = result.device_code || '';
          if (!url || !deviceCode) {
            json(res, { ok: false, message: result.error_description || result.message || 'Failed to get QR code' });
            return true;
          }
          rememberFeishuInstallDomain(deviceCode, 'feishu');
          json(res, {
            ok: true,
            url,
            deviceCode,
            userCode: result.user_code || '',
            interval: Math.max(3, Math.floor(Number(result.interval) || 5)),
            expireIn: Math.max(3, Math.floor(Number(result.expire_in ?? result.expires_in) || 300)),
            provider,
            isLark,
          });
        } else if (provider === 'weixin') {
          // 微信 (Personal WeChat) — 通过 bridge JSON-RPC 协议生成二维码
          // 默认 bridge 地址: http://127.0.0.1:18790/api/v1/admin/rpc
          // 与 DeepSeek-GUI 的 openclaw-gateway 协议完全兼容
          const bridgeUrl = resolveBridgeUrl(body?.bridgeUrl);
          const uuid = crypto.randomUUID();
          const rpcBody = JSON.stringify({
            jsonrpc: '2.0',
            id: uuid,
            method: 'web.login.start',
            params: { force: true, timeoutMs: 300_000, verbose: true },
          });

          const result = await httpPostJson(bridgeUrl, rpcBody, 10_000);
          if (!result.ok) {
            json(res, { ok: false, message: result.message || '微信 bridge 不可用，请确保 openclaw-gateway 正在运行 (端口 18790)。' });
            return true;
          }

          const qrUrl = result.qrDataUrl || result.qrUrl || result.qrcode || result.url || '';
          if (!qrUrl) {
            json(res, { ok: false, message: '微信 bridge 未返回二维码数据。' });
            return true;
          }

          json(res, {
            ok: true,
            url: qrUrl,
            deviceCode: result.sessionKey || uuid,
            userCode: '',
            interval: 3,
            expireIn: 120,
            provider: 'weixin',
          });
        } else {
          json(res, { ok: false, message: 'Unknown provider: ' + provider });
        }
      } catch (err: unknown) {
        json(res, { ok: false, message: errMsg(err) });
      }
      return true;
    }

    // POST /api/channel/qr/poll — Poll QR code scan result
    if (req.method === 'POST' && pathname === '/api/channel/qr/poll') {
      const body = await parseBody(req) as Record<string, unknown> | null;
      const provider = (body?.provider as string) || '';
      const deviceCode = (body?.deviceCode as string) || '';

      try {
        if (provider === 'feishu' || provider === 'lark') {
          let domain = resolveFeishuInstallDomain(deviceCode);
          const pollOnce = async (pollDomain: FeishuRegistrationDomain): Promise<LarkOAuthResult> => {
            const baseUrl = feishuAccountsBaseUrl(pollDomain);
            const body2 = 'action=poll&device_code=' + encodeURIComponent(deviceCode);
            const flow = await feishuDeviceFlowPost(baseUrl, body2);
            if (!flow.ok) {
              throw new Error(feishuFlowError(flow.data, flow.status));
            }
            return flow.data;
          };

          let result: LarkOAuthResult;
          try {
            result = await pollOnce(domain);
            // Once the scanning user is identified as a Lark tenant, the
            // credentials are issued by accounts.larksuite.com — switch there
            // and re-poll immediately, then persist the switch for subsequent
            // polls (matches the official CLI/SDK). The Feishu poll returns
            // tenant_brand="lark" with no secret yet.
            if (domain === 'feishu') {
              const tenantBrand = result.user_info?.tenant_brand ?? '';
              const hasSecret = typeof result.client_secret === 'string' && result.client_secret.trim() !== '';
              if (tenantBrand === 'lark' && !hasSecret) {
                domain = 'lark';
                rememberFeishuInstallDomain(deviceCode, 'lark');
                result = await pollOnce(domain);
              }
            }
          } catch (err: unknown) {
            // Network error / timeout / HTTP failure — drop the domain entry
            // so a retry starts from the default host (DeepSeek-GUI deletes
            // on every failure path too).
            feishuInstallDomains.delete(deviceCode);
            json(res, { done: false, error: errMsg(err) });
            return true;
          }

          const error = result.error || '';
          if (error === 'authorization_pending' || error === 'slow_down') {
            json(res, { done: false });
            return true;
          }
          if (error) {
            feishuInstallDomains.delete(deviceCode);
            json(res, { done: false, error: result.error_description || error });
            return true;
          }

          const appId = result.client_id || '';
          const appSecret = result.client_secret || '';
          if (appId && appSecret) {
            feishuInstallDomains.delete(deviceCode);
            json(res, {
              done: true,
              kind: 'feishu',
              appId,
              appSecret,
              domain,
            });
          } else {
            json(res, { done: false });
          }
        } else if (provider === 'weixin') {
          // 微信 poll — 调用 bridge web.login.wait
          const bridgeUrl = resolveBridgeUrl(body?.bridgeUrl);
          const rpcBody = JSON.stringify({
            jsonrpc: '2.0',
            id: crypto.randomUUID(),
            method: 'web.login.wait',
            params: { timeoutMs: 480_000, accountId: deviceCode || '' },
          });

          const result = await httpPostJson(bridgeUrl, rpcBody, 495_000);
          if (!result.ok) {
            json(res, { done: false, error: result.message || '微信 poll 失败' });
            return true;
          }

          const connected = result.connected === true || result.alreadyConnected === true;
          if (!connected) {
            json(res, { done: false, error: (result.message as string) || '微信扫码未完成。' });
            return true;
          }

          const accountId = (result.accountId as string) || deviceCode;
          if (!accountId) {
            json(res, { done: false, error: '微信登录已完成，但未返回 accountId。' });
            return true;
          }



          json(res, {
            done: true,
            kind: 'weixin',
            accountId,
            sessionKey: (result.sessionKey as string) || deviceCode,
          });
        } else {
          json(res, { done: false, error: 'Unknown provider: ' + provider });
        }
      } catch (err: unknown) {
        json(res, { done: false, error: errMsg(err) });
      }
      return true;
    }

    if (req.method === 'GET' && pathname === '/api/channel/pairings') {
      const manager = getManager();
      const allPairings: IChannelPairingRequest[] = [];
      for (const p of manager.getStatuses()) {
        const plugin = manager.getPlugin(p.id);
        if (!plugin) continue;
        let pairings: ChannelPairing[] = [];
        if (plugin instanceof LarkChannel || plugin instanceof WeComChannel || plugin instanceof DingTalkChannel) pairings = plugin.getPendingPairings();
        for (const p of pairings) {
          allPairings.push({
            code: p.code, platformUserId: p.platformUserId, platformType: p.platformType,
            display_name: p.display_name, requestedAt: p.requestedAt, expiresAt: p.expiresAt,
          });
        }
      }
      json(res, allPairings);
      return true;
    }

    if (req.method === 'POST' && (pathname === '/api/channel/pairings/approve' || pathname === '/api/channel/approve')) {
      const body = await parseBody(req) as Record<string, unknown> | null;
      if (!body || !body.code) { jsonError(res, 'Missing pairing code'); return true; }
      const code = body.code as string;
      const manager = getManager();
      for (const p of manager.getStatuses()) {
        const plugin = manager.getPlugin(p.id);
        if (!plugin) continue;
        if (plugin instanceof LarkChannel || plugin instanceof WeComChannel || plugin instanceof DingTalkChannel) {
          const user = plugin.approvePairing(code);
          if (user) {
            const cfg = getPluginConfig(p.id);
            const newCfg: PluginConfig = { ...cfg, extra: { ...cfg.extra, authorizedUsers: plugin.getAuthorizedUsers() } };
            const s = readStore(); s.plugins[p.id] = newCfg; writeStore(s);
            json(res, { approved: true, user });
            return true;
          }
        }
      }
      json(res, { approved: false, error: 'Invalid or expired pairing code' });
      return true;
    }

    if (req.method === 'POST' && (pathname === '/api/channel/pairings/reject' || pathname === '/api/channel/reject')) {
      const body = await parseBody(req) as Record<string, unknown> | null;
      if (!body || !body.code) { jsonError(res, 'Missing pairing code'); return true; }
      const code = body.code as string;
      const manager = getManager();
      for (const p of manager.getStatuses()) {
        const plugin = manager.getPlugin(p.id);
        if (!plugin) continue;
        if ((plugin instanceof LarkChannel || plugin instanceof WeComChannel || plugin instanceof DingTalkChannel) && plugin.rejectPairing(code)) {
          json(res, { rejected: true }); return true;
        }
      }
      json(res, { rejected: false, error: 'Pairing code not found' });
      return true;
    }

    if (req.method === 'GET' && pathname === '/api/channel/users') {
      const manager = getManager();
      const allUsers: IChannelUser[] = [];
      for (const p of manager.getStatuses()) {
        const plugin = manager.getPlugin(p.id);
        if (!plugin) continue;
        let users: ChannelUser[] = [];
        if (plugin instanceof LarkChannel || plugin instanceof WeComChannel || plugin instanceof DingTalkChannel) users = plugin.getAuthorizedUsers();
        for (const u of users) {
          allUsers.push({
            id: u.id, platformUserId: u.platformUserId, platformType: u.platformType,
            display_name: u.display_name, authorizedAt: u.authorizedAt,
            lastActive: u.lastActive, session_id: u.session_id,
          });
        }
      }
      json(res, allUsers);
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/channel/users/revoke') {
      const body = await parseBody(req) as Record<string, unknown> | null;
      if (!body || !body.user_id) { jsonError(res, 'Missing user_id'); return true; }
      const userId = body.user_id as string;
      const manager = getManager();
      for (const p of manager.getStatuses()) {
        const plugin = manager.getPlugin(p.id);
        if (!plugin) continue;
        if (plugin instanceof LarkChannel || plugin instanceof WeComChannel || plugin instanceof DingTalkChannel) {
          if (plugin.revokeUser(userId)) {
            const cfg = getPluginConfig(p.id);
            const newCfg: PluginConfig = { ...cfg, extra: { ...cfg.extra, authorizedUsers: plugin.getAuthorizedUsers() } };
            const s = readStore(); s.plugins[p.id] = newCfg; writeStore(s);
            json(res, { revoked: true });
            return true;
          }
        }
      }
      json(res, { revoked: false, error: 'User not found' });
      return true;
    }

    if (req.method === 'GET' && pathname === '/api/channel/sessions') {
      const manager = getManager();
      const allSessions: IChannelSession[] = [];
      for (const p of manager.getStatuses()) {
        const plugin = manager.getPlugin(p.id);
        if (plugin) allSessions.push(...buildSessions(plugin));
      }
      json(res, allSessions);
      return true;
    }

    if (req.method === 'POST' && (pathname === '/api/channel/settings/sync' || pathname === '/api/channel/sync')) {
      const body = await parseBody(req) as Record<string, unknown> | null;
      const platform = body?.platform as string || '';
      const manager = getManager();
      const store = readStore();
      for (const [pId, cfg] of Object.entries(store.plugins)) {
        if (platform && pId !== platform) continue;
        const plugin = manager.getPlugin(pId);
        if (!plugin) continue;
        if (plugin.isRunning()) await plugin.stop();
        await plugin.initialize(cfg);
        if (cfg.enabled && !plugin.isRunning()) await plugin.start();
      }
      json(res, { synced: true, platform: platform || 'all' });
      return true;
    }

    if (req.method === 'GET' && pathname === '/api/channel/settings') {
      json(res, { plugins: readStore().plugins });
      return true;
    }

    // POST /api/channel/weixin/stop — Disconnect WeChat entirely
    // The frontend passes accountId='weixin', but real monitors register under
    // their actual account id (e.g. 7bb29e06df5b-im-bot) after login — stop
    // ALL weixin monitors AND delete the saved account credentials so the
    // "断开连接" button truly disconnects (returns to the QR page). Chat
    // history is kept (separate storage file) and restored on re-login.
    if (req.method === 'POST' && pathname === '/api/channel/weixin/stop') {
      try {
        const stopped = await disconnectWeixinAccounts();
        json(res, { stopped });
      } catch { json(res, { stopped: [] }); }
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/channel/pair') {
      json(res, { paired: false, message: 'Use /api/channel/pairings/approve instead' });
      return true;
    }

    // ── Channel Chat Messages API ────────────────────────────────────────
    // GET /api/channel/messages/:platform — get chat history for a channel
    // WeChat 消息由后台 monitorAccount 持续轮询写入存储，此处仅读取
    // For weixin, also triggers a server-side poll to fetch new messages from WeChat
    const MSG_PREFIX = '/api/channel/messages/';
    if (req.method === 'GET' && pathname.startsWith(MSG_PREFIX)) {
      const platformId = pathname.slice(MSG_PREFIX.length).split('/')[0];
      // WeChat 消息由后台 monitorAccount 持续轮询并保存到存储
      // 此处仅从存储读取
      const allMsgs = readChannelMessages(platformId);
      // For weixin, include monitor diagnostic info
      if (platformId === 'weixin') {
        // Static import — avoid dynamic require in ESM bundled code
        let diag = null;
        try {
          diag = getMonitorStatus();
        } catch (e) {
          console.error('[channels] getMonitorStatus failed:', e);
        }
        json(res, { messages: allMsgs, diag });
      } else {
        json(res, allMsgs);
      }
      return true;
    }

    // POST /api/channel/messages/:platform — add a message to chat history.
    // When the caller sets triggerAgent=true (the desktop channel chat input),
    // the message is ALSO routed through the agent reply handler — the same
    // handler phone-originated platform messages use — so the desktop chat
    // window behaves like a real conversation (user types -> AI replies),
    // mirroring the phone side instead of being a dead-end local log.
    if (req.method === 'POST' && pathname.startsWith(MSG_PREFIX)) {
      const platformId = pathname.slice(MSG_PREFIX.length).split('/')[0];
      const body = await parseBody(req) as Record<string, unknown> | null;
      if (!body || !body.content) { jsonError(res, 'Missing content'); return true; }
      const msg: ChannelChatMessage = {
        id: generateMsgId(),
        role: (body.role as ChannelChatMessage['role']) || 'user',
        content: body.content as string,
        timestamp: Date.now(),
        platform: platformId,
      };
      appendChannelMessage(platformId, msg);
      const triggerAgent = body.triggerAgent === true;
      if (triggerAgent && _channelReplyHandler) {
        try {
          const reply = await _channelReplyHandler(msg.content, 'desktop', platformId, platformId);
          if (reply) {
            appendChannelMessage(platformId, {
              id: generateMsgId(),
              role: 'assistant',
              content: reply,
              timestamp: Date.now(),
              platform: platformId,
            });
          }
        } catch (err: unknown) {
          console.error('[Channels] triggerAgent reply failed:', errMsg(err));
          appendChannelMessage(platformId, {
            id: generateMsgId(),
            role: 'assistant',
            content: `❌ 处理出错：${errMsg(err)}`,
            timestamp: Date.now(),
            platform: platformId,
          });
        }
      }
      json(res, msg);
      return true;
    }

    // POST /api/channel/messages/:platform/clear — clear chat history
    if (req.method === 'POST' && pathname.endsWith('/clear')) {
      const platformId = pathname.slice(MSG_PREFIX.length).split('/')[0];
      clearChannelMessages(platformId);
      json(res, { cleared: true });
      return true;
    }

    json(res, null);
    return true;
  } catch (err: unknown) {
    console.error('[Channels] Route error:', errMsg(err));
    jsonError(res, errMsg(err), 500);
    return true;
  }
}

// ── Channel Chat Message Store ───────────────────────────────────────────

export interface ChannelChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  platform: string;
}

function msgStorePath(platformId: string): string {
  return path.join(getDataPath(), 'employee1-channel-messages-' + platformId + '.json');
}

function readChannelMessages(platformId: string): ChannelChatMessage[] {
  try {
    const raw = fs.readFileSync(msgStorePath(platformId), 'utf-8');
    return JSON.parse(raw) as ChannelChatMessage[];
  } catch {
    return [];
  }
}

export function appendChannelMessage(platformId: string, msg: ChannelChatMessage): void {
  const msgs = readChannelMessages(platformId);
  msgs.push(msg);
  const fp = msgStorePath(platformId);
  const dir = path.dirname(fp);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = fp + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(msgs, null, 2), 'utf-8');
  fs.renameSync(tmp, fp);
}

function clearChannelMessages(platformId: string): void {
  try { fs.unlinkSync(msgStorePath(platformId)); } catch { /* ignore */ }
}

function generateMsgId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/**
 * Wire the AI reply handler onto every registered channel plugin so inbound
 * messages (Telegram long-poll, Lark/WeCom webhooks) are routed to the agent
 * core and responses delivered back. Mirrors the WeChat bridge pattern in
 * server.ts (agentService.prompt -> getLastAssistantResponse). The handler is
 * set lazily here — plugins created after this call (e.g. via applyConfig)
 * reuse the same function through a module-level reference.
 *
 * The handler receives the platform AND both fromUserId and chatId: session
 * isolation is keyed by `platform:chatId` (one session per conversation — a
 * group shares one context, cross-platform ids never collide), while
 * fromUserId is kept for audit/logging.
 */
type ChannelReplyHandler = (text: string, fromUserId: string, chatId: string, platform: string) => Promise<string>;
let _channelReplyHandler: ChannelReplyHandler | null = null;

export function initChannelMessageHandlers(handler: ChannelReplyHandler): void {
  _channelReplyHandler = handler;
  const manager = getManager();
  for (const plugin of [_lark, _wecom, _telegram, _dingtalk]) {
    const p = plugin as unknown as { setMessageHandler?: (h: (msg: ChannelMessage) => Promise<string>) => void };
    if (typeof p.setMessageHandler === 'function') {
      p.setMessageHandler(async (msg) => {
        const reply = _channelReplyHandler
          ? await _channelReplyHandler(msg.text, msg.userId, msg.chatId, msg.platform)
          : '(no reply handler)';
        return reply;
      });
    }
  }
}
