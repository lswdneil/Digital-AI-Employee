/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * 微信 Bridge — 完整实现（匹配 DeepSeek-GUI weixin-bridge-runtime.ts）
 *
 * 核心功能：
 *   1. QR 登录 (web.login.start / web.login.wait) ✅
 *   2. 消息持续后台监控 (monitorAccount) ✅
 *   3. 账号持久化到磁盘 ✅
 *   4. Bridge 启动时自动恢复所有账号 ✅
 *   5. channels.start / stop RPC ✅
 *   6. 错误重试 + 退避 ✅
 */

import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as net from 'net';
import * as crypto from 'crypto';
import { appendChannelMessage, ChannelChatMessage } from '../routes/channels';
import { getDataPath } from '@process/utils/utils';

// ── File logger (writes to project root, bypasses Electron IPC console) ─
const LOG_FILE = require('path').resolve(process.cwd(), 'wechat-bridge-debug.log');
function flog(msg: string): void {
  try { require('fs').appendFileSync(LOG_FILE, new Date().toISOString() + ' [BRIDGE] ' + msg + '\n'); } catch {}
  console.log('[BRIDGE] ' + msg);
}

/** Extract a safe error message from an unknown catch value. */
function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
/** A single message item inside a WeChat message. */
interface WeixinMessageItem {
  type?: number;
  text_item?: { text?: string };
  voice_item?: { text?: string };
}

/** A WeChat message from the getUpdates long-poll protocol. */
interface WeixinMessage {
  message_type?: number;
  message_id?: string;
  from_user_id?: string;
  context_token?: string;
  create_time_ms?: number;
  item_list?: WeixinMessageItem[];
}


// ── Constants ─────────────────────────────────────────────────────────
const BRIDGE_PORT = 18790;
const BRIDGE_PORT_MAX_ATTEMPTS = 20;
const BRIDGE_HEALTH_TIMEOUT = 3_000;
const API_BASE = 'https://ilinkai.weixin.qq.com';
const QR_POLL_TIMEOUT = 35_000;
const LONG_POLL_TIMEOUT = 35_000;
const DEFAULT_API_TIMEOUT = 15_000;
const LOGIN_TTL = 5 * 60_000;
const RETRY_DELAY = 2_000;
const BACKOFF_DELAY = 30_000;

const MessageType = { BOT: 2 } as const;
const MessageItemType = { TEXT: 1, VOICE: 3 } as const;

// ── Types ─────────────────────────────────────────────────────────────
interface PkgInfo { version: string; appId: string; }
interface LoginSession { sessionKey: string; qrcode: string; qrUrl: string; startedAt: number; currentApiBaseUrl?: string; }
interface AccountData { token: string; baseUrl: string; userId?: string; savedAt?: string; }
interface AccountMonitor { accountId: string; controller: AbortController; promise: Promise<void>; }

// ── Helpers ─────────────────────────────────────────────────────────────
const isBlockedObjectKey = (v: string) => v === '__proto__' || v === 'prototype' || v === 'constructor';
function normalizeAccountId(value: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return 'default';
  const lowered = trimmed.toLowerCase();
  // If already safe, keep as-is
  if (/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(trimmed)) return lowered;
  // Normalize: replace non-alphanumeric chars with hyphens
  const normalized = lowered.replace(/[^a-z0-9_-]+/g, '-').replace(/^-+/, '').replace(/-+$/, '').slice(0, 64);
  return normalized && !isBlockedObjectKey(normalized) ? normalized : 'default';
}

// ── State ─────────────────────────────────────────────────────────────
let pkgCache: PkgInfo | null = null;
const activeLogins = new Map<string, LoginSession>();
const monitors = new Map<string, AccountMonitor>();
let bridgeServer: http.Server | null = null;
let bridgeReady: Promise<string> | null = null;
let activeBridgePort = BRIDGE_PORT;

// Per-process random bridge token. Previously this HTTP server was
// unauthenticated with CORS `*`, so any local page could enumerate accounts
// and drive channels.start/stop. Now the RPC endpoint requires this token in
// the `X-Bridge-Token` header; the token is regenerated every process start
// and never persisted. The /health probe stays token-free for liveness checks.
const bridgeToken: string = crypto.randomBytes(24).toString('hex');

// Last error from monitor (for diagnostic)
let _lastMonitorError: string | null = null;
export function getLastMonitorError(): string | null { return _lastMonitorError; }

/** Per-process bridge token for in-process RPC callers (e.g. routes/channels.ts). */
export function getBridgeToken(): string { return bridgeToken; }

// ── Session cleanup ──────────────────────────────────────────────────────
/** Remove login sessions that have exceeded the TTL. */
function purgeExpiredLogins(): void {
  const now = Date.now();
  for (const [key, login] of activeLogins) {
    if (now - login.startedAt > LOGIN_TTL) activeLogins.delete(key);
  }
}
async function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', () => resolve(false));
    probe.listen({ host: '127.0.0.1', port }, () => {
      probe.close(() => resolve(true));
    });
  });
}

async function resolveAvailablePort(): Promise<number> {
  if (bridgeServer) return activeBridgePort;
  for (let offset = 0; offset < 20; offset++) {
    const port = BRIDGE_PORT + offset;
    if (await isPortAvailable(port)) return port;
  }
  return BRIDGE_PORT;
}

// ── Health check (matches DeepSeek-GUI fetchBridgeHealth) ──────────────
async function checkBridgeHealth(port: number): Promise<boolean> {
  try {
    const res = await fetch('http://127.0.0.1:' + port + '/health', {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;
    const data = await res.json().catch((): null => null) as Record<string, unknown> | null;
    return data?.ok === true || data?.status === 'live';
  } catch { return false; }
}

// ── Bridge config (matches DeepSeek-GUI prepareBridgeState) ────────────
function prepareBridgeState(port: number): void {
  ensureDir(accountsDir());
  const cfgPath = path.join(getDataPath(), 'weixin-bridge', 'weixin-bridge.json');
  if (!fs.existsSync(cfgPath)) {
    fs.writeFileSync(cfgPath, JSON.stringify({
      gateway: { mode: 'local', bind: 'loopback', port, auth: { mode: 'none' } },
      channels: { 'openclaw-weixin': { enabled: true } },
    }, null, 2));
  }
}

// ── Package Info ──────────────────────────────────────────────────────
function pkgInfo(): PkgInfo {
  if (pkgCache) return pkgCache;
  try {
    const p = require.resolve('@tencent-weixin/openclaw-weixin/package.json');
    const json = JSON.parse(fs.readFileSync(p, 'utf-8'));
    pkgCache = { version: json.version || '0.0.0', appId: json.ilink_appid || 'bot' };
  } catch { pkgCache = { version: '2.4.4', appId: 'bot' }; }
  return pkgCache;
}
function cv(v: string): number {
  const p = v.split('.').map(s => parseInt(s) || 0);
  return ((p[0] & 0xff) << 16) | ((p[1] & 0xff) << 8) | (p[2] & 0xff);
}
function baseInfo() {
  const info = pkgInfo();
  return { channel_version: info.version, bot_agent: 'Employee1/1.0.0' };
}
function randomWechatUin(): string {
  const uint32 = crypto.randomBytes(4).readUInt32BE(0);
  return Buffer.from(String(uint32), 'utf8').toString('base64');
}
function headers(token?: string) {
  const info = pkgInfo();
  const h: Record<string, string> = {
    'Content-Type': 'application/json', AuthorizationType: 'ilink_bot_token',
    'X-WECHAT-UIN': randomWechatUin(),
    'iLink-App-Id': info.appId, 'iLink-App-ClientVersion': String(cv(info.version)),
  };
  if (token) h['Authorization'] = 'Bearer ' + token;
  return h;
}

// ── HTTP Client ───────────────────────────────────────────────────────
/** True for AbortSignal.timeout() timeouts (normal long-poll idle, not a failure). */
function isTimeoutError(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'TimeoutError';
}

async function wxPost(baseUrl: string, ep: string, body: any, token?: string, timeout = DEFAULT_API_TIMEOUT, validate?: (data: any) => string | null, externalSignal?: AbortSignal) {
  const url = new URL(ep, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/');
  // Combine the caller's abort signal with our own timeout so a stop() can
  // cancel an in-flight long-poll immediately (DeepSeek-GUI requestSignal).
  const signals: AbortSignal[] = [AbortSignal.timeout(timeout)];
  if (externalSignal) signals.push(externalSignal);
  const signal = signals.length === 1 ? signals[0] : AbortSignal.any(signals);
  const res = await fetch(url.toString(), {
    method: 'POST', headers: headers(token), body: JSON.stringify(body),
    signal,
  });
  const t = await res.text();
  let parsed: any;
  try { parsed = JSON.parse(t); } catch { parsed = null; }
  if (!res.ok) {
    const detail = parsed?.message || (parsed ? JSON.stringify(parsed).slice(0, 200) : t.slice(0, 200) || res.statusText);
    throw new Error(ep + ' ' + res.status + ': ' + detail);
  }
  // Business-level validation: the WeChat bot API returns HTTP 200 with
  // ret/errcode set on failed operations (the "200 fake success" trap that
  // DeepSeek-GUI fixed with validateWeixinBusinessOk). Without this, a failed
  // reply send is swallowed and the server stops pushing further messages.
  if (validate) {
    const businessError = validate(parsed ?? {});
    if (businessError) {
      throw new Error(ep + ' ' + businessError + ': ' + (parsed ? JSON.stringify(parsed).slice(0, 200) : t.slice(0, 200)));
    }
  }
  return parsed ?? {};
}
/** Business validator: HTTP 200 may still carry a failed ret/errcode. */
function validateWeixinBusinessOk(data: any): string | null {
  if (!data || typeof data !== 'object') return null;
  const ret = data.ret ?? data.errcode ?? data.code;
  if (ret !== undefined && ret !== null && Number(ret) !== 0) {
    return `business error ret=${String(ret)}`;
  }
  if (data.ok === false) return 'business error ok=false';
  return null;
}
async function wxGet(baseUrl: string, ep: string, timeout: number) {
  const url = new URL(ep, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/');
  const res = await fetch(url.toString(), { method: 'GET', headers: headers(), signal: AbortSignal.timeout(timeout) });
  const t = await res.text();
  let parsed: any;
  try { parsed = JSON.parse(t); } catch { parsed = null; }
  if (!res.ok) {
    const detail = parsed?.message || (parsed ? JSON.stringify(parsed).slice(0, 200) : t.slice(0, 200) || res.statusText);
    throw new Error(ep + ' ' + res.status + ': ' + detail);
  }
  return parsed ?? {};
}


// ── Account Persistence (disk) ────────────────────────────────────────
function accountsDir(): string { return path.join(getDataPath(), 'weixin-bridge', 'accounts'); }
function accountPath(id: string): string { return path.join(accountsDir(), id + '.json'); }
function syncBufPath(id: string): string { return path.join(accountsDir(), id + '.sync.json'); }

function ensureDir(d: string) { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); }

function saveAccount(id: string, data: AccountData): void {
  ensureDir(accountsDir());
  const fp = accountPath(id);
  const tmp = fp + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ ...data, savedAt: new Date().toISOString() }, null, 2));
  fs.renameSync(tmp, fp);
}

function loadAccount(id: string): AccountData | null {
  // Try primary path
  try { return JSON.parse(fs.readFileSync(accountPath(id), 'utf-8')); } catch { /* fall through */ }
  // Legacy OpenClaw credentials: {dataDir}/weixin-bridge/credentials/openclaw-weixin/credentials.json
  if (id === 'weixin') {
    try {
      const legacyPath = path.join(getDataPath(), 'weixin-bridge', 'credentials', 'openclaw-weixin', 'credentials.json');
      const raw = JSON.parse(fs.readFileSync(legacyPath, 'utf-8'));
      if (raw && typeof raw.token === 'string' && raw.token.trim()) {
        return { token: raw.token.trim(), baseUrl: '' };
      }
    } catch { /* no legacy credentials */ }
  }
  return null;
}

function loadSyncBuf(id: string): string {
  try { const d = JSON.parse(fs.readFileSync(syncBufPath(id), 'utf-8')); return d.get_updates_buf || ''; } catch { return ''; }
}

function saveSyncBuf(id: string, buf: string): void {
  ensureDir(accountsDir());
  const fp = syncBufPath(id);
  const tmp = fp + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ get_updates_buf: buf }));
  fs.renameSync(tmp, fp);
}


function listAccountIds(): string[] {
  try {
    ensureDir(accountsDir());
    return fs.readdirSync(accountsDir())
      .filter(f => f.endsWith('.json') && !f.endsWith('.sync.json') && !f.endsWith('.context.json'))
      .map(f => f.replace('.json', ''));
  } catch { return []; }
}

/** Delete accounts with the same userId but different accountId. */
function clearStaleAccountsForUserId(currentAccountId: string, userId: string): void {
  if (!userId.trim()) return;
  // Stop any live monitor whose account file maps to the same WeChat user
  // (whether or not the file still exists on disk — a re-scanned account must
  // own the long-poll connection exclusively, otherwise the stale monitor
  // steals the user's inbound messages).
  for (const id of [...monitors.keys()]) {
    if (id === currentAccountId) continue;
    try {
      const data: AccountData = JSON.parse(fs.readFileSync(accountPath(id), 'utf-8'));
      if (data.userId?.trim() === userId) void stopAccountMonitor(id);
    } catch { /* file gone — nothing to inspect */ }
  }
  for (const id of listAccountIds()) {
    if (id === currentAccountId) continue;
    try {
      const data: AccountData = JSON.parse(fs.readFileSync(accountPath(id), 'utf-8'));
      if (data.userId?.trim() === userId) {
        // Stop the stale account's live monitor FIRST — otherwise it keeps a
        // second long-poll connection to the WeChat server for the same user
        // and steals messages from the freshly re-scanned account.
        stopAccountMonitor(id);
        for (const fp of [accountPath(id), syncBufPath(id), contextTokenPath(id)]) {
          try { fs.unlinkSync(fp); } catch {}
        }
      }
    } catch { /* ignore */ }
  }
}
// ── Message deduplication ────────────────────────────────────────────────
/** Set of message_ids currently being processed by _messageHandler. */
const processingMessages = new Set<string>();

// ── Per-sender dispatch chains ───────────────────────────────────────────
// A single agent turn (Pi SDK prompt) can run for many seconds. Awaiting it
// inside the long-poll loop froze the whole channel — the WeChat server's
// long-poll connection idles out while we are busy, and it stops pushing
// further messages for this account (the "one turn then silent" hang).
// Chaining per sender keeps one conversation ordered while the poll loop
// keeps moving (ported from DeepSeek-GUI's weixin-bridge-channel).
const senderChains = new Map<string, Promise<void>>();

interface DispatchMessage {
  accountId: string;
  baseUrl: string;
  token: string;
  from: string;
  text: string;
  ctxToken?: string;
  msgId: string;
  /** Monitor abort signal — when aborted the reply is dropped (no zombie sends after stop). */
  signal?: AbortSignal;
}

function dispatchToSender(dm: DispatchMessage): void {
  const task = async (): Promise<void> => {
    try {
      if (dm.signal?.aborted) return;
      if (!_messageHandler) return;
      const reply = await _messageHandler(dm.text, dm.from);
      if (dm.signal?.aborted) return;
      if (reply) {
        const savedCtx = dm.ctxToken || getContextToken(dm.accountId, dm.from);
        await sendWeixinMessage(dm.baseUrl, dm.token, dm.from, reply, savedCtx, dm.signal);
        appendChannelMessage('weixin', {
          id: crypto.randomUUID().slice(0, 8),
          role: 'assistant', content: reply,
          timestamp: Date.now(), platform: 'weixin',
        });
      }
    } catch (error) {
      // A failed reply send (HTTP 200 + ret!=0) can leave the WeChat server
      // thinking the bot never answered, so it stops pushing this account's
      // messages. Rebuild the monitor connection to recover (DeepSeek-GUI
      // surfaced this with validateWeixinBusinessOk; we also self-heal).
      console.warn('[WeChatBridge] dispatch failed:', error instanceof Error ? error.message : String(error));
      try { void startAccountMonitor(dm.accountId); } catch { /* best-effort */ }
    } finally {
      if (dm.msgId) processingMessages.delete(dm.msgId);
    }
  };
  const chained = (senderChains.get(dm.from) ?? Promise.resolve())
    .then(task)
    .catch(() => { /* chain-level error already surfaced by task */ });
  senderChains.set(dm.from, chained);
  void chained.finally(() => {
    if (senderChains.get(dm.from) === chained) senderChains.delete(dm.from);
  });
}

// ── Message handler callback (set by employee1 server for AI processing) ──
export type WechatMessageHandler = (text: string, fromUserId: string) => Promise<string | null>;
let _messageHandler: WechatMessageHandler | null = null;

export function setWechatMessageHandler(handler: WechatMessageHandler): void {
  _messageHandler = handler;
}
const contextTokenStore = new Map<string, string>();   // key = "accountId:userId"

function contextTokenKey(accountId: string, userId: string): string {
  return accountId + ':' + userId;
}

function contextTokenPath(id: string): string { return path.join(accountsDir(), id + '.context.json'); }

/** Persist all in-memory tokens for an account to disk. */
function persistContextTokens(accountId: string): void {
  const prefix = accountId + ':';
  const tokens: Record<string, string> = {};
  for (const [key, value] of contextTokenStore) {
    if (key.startsWith(prefix)) tokens[key.slice(prefix.length)] = value;
  }
  try {
    const fp = contextTokenPath(accountId);
    ensureDir(accountsDir());
    fs.writeFileSync(fp, JSON.stringify(tokens));
  } catch { /* best-effort */ }
}

/** Load all context tokens from disk into the in-memory store. */
function restoreContextTokens(accountId: string): void {
  try {
    const tokens: Record<string, string> = JSON.parse(fs.readFileSync(contextTokenPath(accountId), 'utf-8'));
    for (const [userId, token] of Object.entries(tokens)) {
      if (typeof token === 'string' && token) {
        contextTokenStore.set(contextTokenKey(accountId, userId), token);
      }
    }
  } catch { /* no persisted tokens */ }
}

function saveContextToken(accountId: string, userId: string, token: string): void {
  contextTokenStore.set(contextTokenKey(accountId, userId), token);
  persistContextTokens(accountId);
}

function getContextToken(accountId: string, userId: string): string | undefined {
  return contextTokenStore.get(contextTokenKey(accountId, userId));
}

// ── Send message to WeChat (matches DeepSeek-GUI sendMessageWeixin) ─────
async function sendWeixinMessage(baseUrl: string, token: string, toUserId: string, text: string, contextToken?: string, signal?: AbortSignal): Promise<void> {
  const msgId = 'e1-weixin-' + crypto.randomUUID();
  const body: any = {
    msg: {
      from_user_id: '',
      to_user_id: toUserId,
      client_id: msgId,
      message_type: MessageType.BOT,
      message_state: 2, // FINISH
      item_list: [{ type: MessageItemType.TEXT, text_item: { text } }],
    },
    base_info: baseInfo(),
  };
  if (contextToken) body.msg.context_token = contextToken;
  await wxPost(baseUrl, 'ilink/bot/sendmessage', body, token, DEFAULT_API_TIMEOUT, validateWeixinBusinessOk, signal);
}

/**
 * Push a proactive text message to the user's own WeChat via a logged-in
 * bridge account (REQ-004 new-mail notifications). The bridge account carries
 * the bound `userId` (the user's own WeChat id), so no incoming message is
 * required — this is a true outbound push.
 *
 * Returns the account id used, or throws when no account/userId is available.
 */
export async function pushWeixinText(
  text: string,
  opts: { accountId?: string } = {},
): Promise<{ accountId: string; userId: string }> {
  const ids = opts.accountId ? [opts.accountId] : listAccountIds();
  for (const id of ids) {
    const data = loadAccount(id);
    if (!data?.token) continue;
    const userId = data.userId || '';
    if (!userId) {
      flog('[WeChatBridge] pushWeixinText: account ' + id + ' has no bound userId, skipping');
      continue;
    }
    await sendWeixinMessage(data.baseUrl || API_BASE, data.token, userId, text);
    flog('[WeChatBridge] pushWeixinText: OK -> ' + userId.slice(0, 12) + '...');
    return { accountId: id, userId };
  }
  throw new Error('微信未登录或账号未绑定用户：请先在「渠道 → 微信」完成扫码登录');
}

/** Whether at least one account with a bound userId is available for push. */
export function canPushWeixinText(): boolean {
  for (const id of listAccountIds()) {
    const data = loadAccount(id);
    if (data?.token && data.userId) return true;
  }
  return false;
}

// ── Token storage (in-memory + disk) ──────────────────────────────────
export function saveWeixinToken(accountId: string, token: string, baseUrl: string) {
  flog('[WeChatBridge] saveWeixinToken: account=' + accountId + ' token=' + (token ? token.slice(0, 10) + '...' : 'EMPTY'));
  saveAccount(accountId, { token, baseUrl });
}

export function saveWeixinTokenWithLogin(accountId: string, token: string, baseUrl: string) {
  flog('[WeChatBridge] saveWeixinTokenWithLogin: account=' + accountId + ' starting monitor...');
  saveWeixinToken(accountId, token, baseUrl);
  startAccountMonitor(accountId);
}

// ── Message Monitor (matches DeepSeek-GUI monitorWeixinAccount) ──────
function extractText(itemList: WeixinMessageItem[] | undefined): string {
  if (!Array.isArray(itemList)) return '';
  for (const item of itemList) {
    if (item.type === MessageItemType.TEXT && item.text_item?.text) return String(item.text_item.text).trim();
    if (item.type === MessageItemType.VOICE && item.voice_item?.text) return String(item.voice_item.text).trim();
  }
  return '';
}

async function monitorAccount(accountId: string, signal: AbortSignal): Promise<void> {
  const data = loadAccount(accountId);
  flog('[WeChatBridge] monitorAccount start: account=' + accountId + ' hasData=' + (data !== null) + ' hasToken=' + (data?.token ? true : false));
  if (!data || !data.token) {
    flog('[WeChatBridge] monitorAccount: NO ACCOUNT DATA, exiting');
    return;
  }
  const baseUrl = data.baseUrl || API_BASE;
  const token = data.token;
  flog('[WeChatBridge] monitorAccount: baseUrl=' + baseUrl + ' token=' + token.slice(0, 10) + '...');

  // notifyStart (best-effort, like DeepSeek-GUI)
  try {
    await wxPost(baseUrl, 'ilink/bot/msg/notifystart', { base_info: baseInfo() }, token, 10_000);
    flog('[WeChatBridge] notifyStart: OK');
  } catch (e: unknown) {
    flog('[WeChatBridge] notifyStart: FAILED - ' + errMsg(e));
  }

  // Restore context tokens from disk for this account
  restoreContextTokens(accountId);

  let buf = loadSyncBuf(accountId);
  flog('[WeChatBridge] monitorAccount: syncBuf=' + (buf ? buf.slice(0, 20) + '...' : '(empty)'));
  let timeout = LONG_POLL_TIMEOUT;
  let failures = 0;

  _lastMonitorError = 'monitor started';
  let loopCount = 0;
  while (!signal.aborted) {
    loopCount++;
    try {
      const resp = await wxPost(baseUrl, 'ilink/bot/getupdates',
        { get_updates_buf: buf, base_info: baseInfo() }, token, timeout, undefined, signal);
      if (loopCount === 1 || loopCount % 10 === 0) {
        flog('[WeChatBridge] getUpdates loop=' + loopCount + ' timeout=' + timeout);
      }
      // DEBUG: surface the raw response shape so we can see whether the
      // server returns a sync cursor with no messages or an unexpected field.
      if (loopCount === 1 || loopCount % 10 === 0) {
        flog('[WeChatBridge] getUpdates resp keys=' + Object.keys(resp).join(',') + ' msgs=' + (Array.isArray(resp.msgs) ? resp.msgs.length : 'n/a'));
      }
      if (typeof resp.longpolling_timeout_ms === 'number' && resp.longpolling_timeout_ms > 0) {
        timeout = resp.longpolling_timeout_ms;
      }
      const ret = Number(resp.ret ?? 0);
      const errcode = Number(resp.errcode ?? 0);

      if (ret !== 0 || errcode !== 0) {
        flog('[WeChatBridge] getUpdates error: ret=' + ret + ' errcode=' + errcode);
        _lastMonitorError = 'getUpdates ret=' + ret + ' errcode=' + errcode;
        failures++;
        await sleep(failures >= 3 ? BACKOFF_DELAY : RETRY_DELAY);
        if (failures >= 3) failures = 0;
        continue;
      }
      failures = 0;
      if (typeof resp.get_updates_buf === 'string' && resp.get_updates_buf) {
        buf = resp.get_updates_buf;
        saveSyncBuf(accountId, buf);
      }
      const msgs: WeixinMessage[] = Array.isArray(resp.msgs) ? resp.msgs : [];
      if (msgs.length > 0) console.log('[WeChatBridge] getUpdates: received ' + msgs.length + ' messages');
      for (const m of msgs) {
        if (signal.aborted) break;
        if (m.message_type === MessageType.BOT) continue;
        const from = m.from_user_id || '';
        if (!from) continue;
        const text = extractText(m.item_list);
        if (!text) continue;
        const ctxToken = m.context_token as string | undefined;
        if (ctxToken) saveContextToken(accountId, from, ctxToken);
        // Save to message store — always use 'weixin' (frontend reads this platform key)
        appendChannelMessage('weixin', {
          id: m.message_id || crypto.randomUUID().slice(0, 8),
          role: 'user', content: text, timestamp: m.create_time_ms || Date.now(), platform: 'weixin',
        });
      // Forward to AI handler and send reply — async per-sender chain so the
      // long-poll loop is never blocked by a slow agent turn (DeepSeek-GUI
      // pattern). Dedup via processingMessages.
      if (_messageHandler) {
        const msgId = m.message_id || '';
        if (msgId && processingMessages.has(msgId)) continue;
        if (msgId) processingMessages.add(msgId);
        dispatchToSender({ accountId, baseUrl, token, from, text, ctxToken, msgId, signal });
      }

    }
    } catch (e: unknown) {
      if (signal.aborted) break;
      // A long-poll timeout is normal idle behavior, not a failure — continue
      // polling immediately instead of counting it against the backoff.
      if (isTimeoutError(e)) {
        flog('[WeChatBridge] getUpdates timeout (normal idle), continuing');
        continue;
      }
      flog('[WeChatBridge] getUpdates exception loop=' + loopCount + ': ' + (errMsg(e) || 'unknown'));
      _lastMonitorError = errMsg(e) || 'unknown error';
      failures++;
      await sleep(failures >= 3 ? BACKOFF_DELAY : RETRY_DELAY);
      if (failures >= 3) failures = 0;
    }
  }

  // Drain in-flight per-sender replies so the notifyStop does not race them
  // (DeepSeek-GUI awaits Promise.allSettled before notifyStop).
  await Promise.allSettled([...senderChains.values()]);

  // notifyStop on exit — reached on BOTH normal loop end and abort (break),
  // so the server never keeps a ghost session pushing to nobody.
  try { await wxPost(baseUrl, 'ilink/bot/msg/notifystop', { base_info: baseInfo() }, token, 10_000, undefined, signal); } catch {}
}

function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }

async function startAccountMonitor(accountId: string): Promise<void> {
  // Don't abort a healthy running monitor — avoid unnecessary notifyStop/notifyStart
  const existing = monitors.get(accountId);
  if (existing && !existing.controller.signal.aborted) return;
  // Wait for the old monitor to fully exit (incl. its notifyStop + in-flight
  // sends) before opening a new long-poll — otherwise two monitors share the
  // account's getupdates stream and steal each other's messages (DeepSeek-GUI
  // awaits existing.promise in startAccountMonitor).
  if (existing) {
    existing.controller.abort();
    await existing.promise;
  }
  const controller = new AbortController();
  const promise = monitorAccount(accountId, controller.signal).catch(() => {}).finally(() => {
    if (monitors.get(accountId)?.controller === controller) monitors.delete(accountId);
  });
  monitors.set(accountId, { accountId, controller, promise });
}

async function stopAccountMonitor(accountId: string): Promise<void> {
  const monitor = monitors.get(accountId);
  if (!monitor) return;
  monitor.controller.abort();
  await monitor.promise;
}

export async function startWeixinChannels(accountId?: string): Promise<string[]> {
  const allIds = accountId ? [accountId] : listAccountIds().filter(id => loadAccount(id)?.token);
  // Skip legacy 'weixin' alias when a real account also exists
  const ids = allIds.length > 1 ? allIds.filter(id => id !== 'weixin') : allIds;
  // Start sequentially so each monitor fully exits before the next opens
  // (parallel starts on the same account would double-connect).
  for (const id of ids) await startAccountMonitor(id);
  return ids;
}

export async function stopWeixinChannels(accountId?: string): Promise<string[]> {
  const ids = accountId ? [accountId] : [...monitors.keys()];
  // Wait for every monitor (incl. its notifyStop + in-flight sends) so
  // "stopped" actually means stopped — DeepSeek-GUI awaits allSettled.
  await Promise.all(ids.map((id) => stopAccountMonitor(id)));
  return ids;
}

/**
 * Disconnect WeChat entirely: stop every monitor AND delete the saved account
 * credential files so the app returns to the logged-out state (QR page).
 * Chat history is stored separately (employee1-channel-messages-weixin.json)
 * and is intentionally NOT deleted — re-scanning with the same account
 * restores the old conversation.
 */
export async function disconnectWeixinAccounts(): Promise<string[]> {
  const stopped = await stopWeixinChannels();
  const removed: string[] = [];
  for (const id of listAccountIds()) {
    try {
      fs.unlinkSync(accountPath(id));
      try { fs.unlinkSync(syncBufPath(id)); } catch { /* ignore */ }
      try { fs.unlinkSync(contextTokenPath(id)); } catch { /* ignore */ }
      removed.push(id);
    } catch { /* keep going */ }
  }
  // Report what was actually removed (DeepSeek-GUI semantic mismatch fixed).
  return removed.length > 0 ? removed : stopped;
}

// ── Monitor + account status diagnostics ────────────────────────────────
export function getMonitorStatus(): { running: boolean; accountExists: boolean; savedAccounts: string[]; monitorCount: number; lastError: string | null } {
  const accounts = listAccountIds();
  return {
    running: monitors.size > 0,
    accountExists: accounts.length > 0,
    savedAccounts: accounts,
    monitorCount: monitors.size,
    lastError: _lastMonitorError,
  };
}

// ── pollWeixinMessages (kept for backward compat, but monitor handles it) ──
export function pollWeixinMessages(_accountId: string): { id: string; text: string; time: number }[] {
  return [];
}

// ── RPC Handlers ──────────────────────────────────────────────────────

async function handleLoginStart() {
  purgeExpiredLogins();
  pkgInfo();
  const sessionKey = crypto.randomUUID();
  // Collect existing tokens to help WeChat recognize bound accounts
  const existingTokens: string[] = [];
  for (const id of listAccountIds()) {
    const d = loadAccount(id);
    if (d?.token) existingTokens.push(d.token);
    if (existingTokens.length >= 10) break;
  }
  const qr = await wxPost(API_BASE, 'ilink/bot/get_bot_qrcode?bot_type=3', {
    local_token_list: existingTokens,
  });
  const qrcode: string = qr.qrcode || '';
  const qrUrl: string = qr.qrcode_img_content || qr.qrcodeUrl || '';
  if (!qrcode || !qrUrl) throw new Error(qr.message || 'QR generation failed');
  activeLogins.set(sessionKey, { sessionKey, qrcode, qrUrl, startedAt: Date.now() });
  return { qrcode: qrUrl, qrUrl, qrDataUrl: qrUrl, sessionKey };
}

async function handleLoginWait(params: any) {
  purgeExpiredLogins();

  const sessionKey = params.accountId || params.sessionKey || '';
  const login = activeLogins.get(sessionKey);
  if (!login) return { connected: false, message: 'No active login' };
  if (Date.now() - login.startedAt > LOGIN_TTL) { activeLogins.delete(sessionKey); return { connected: false, message: 'QR expired' }; }
  const timeout = Math.max(Number(params.timeoutMs) || 480_000, 1000);
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const status = await (async () => {
      const apiBase = login.currentApiBaseUrl || API_BASE;
      try { return await wxGet(apiBase, 'ilink/bot/get_qrcode_status?qrcode=' + encodeURIComponent(login.qrcode), QR_POLL_TIMEOUT); }
      catch { return { status: 'wait' }; }
    })();
    const s: string = status.status || '';
    if (s === 'confirmed') {
      const rawId: string = status.ilink_bot_id || '';
      const token: string = status.bot_token || '';
      const baseUrl: string = status.baseurl || API_BASE;
      const userId: string = status.ilink_user_id || '';
      if (!rawId || !token) return { connected: false, message: 'Login failed: no account info' };
      activeLogins.delete(sessionKey);
      const accountId = normalizeAccountId(rawId);
      // Migrate legacy 'weixin' account data to real accountId, then delete alias files
      const legacy = loadAccount('weixin');
      if (legacy) {
        saveAccount(accountId, { ...legacy, token, baseUrl, userId: userId || legacy.userId });
        try { fs.unlinkSync(accountPath('weixin')); } catch {}
        try { fs.unlinkSync(syncBufPath('weixin')); } catch {}
        try { fs.unlinkSync(contextTokenPath('weixin')); } catch {}
      } else {
        saveAccount(accountId, { token, baseUrl, userId: userId || undefined });
      }
      // Clean up old accounts for the same user
      if (userId) clearStaleAccountsForUserId(accountId, userId);
      // Start monitor with real accountId
      startAccountMonitor(accountId);
      return { connected: true, accountId, sessionKey, baseUrl, userId };
    }
    if (s === 'binded_redirect') {
      activeLogins.delete(sessionKey);
      // Already connected — start monitors for all saved accounts
      for (const id of listAccountIds()) startAccountMonitor(id);
      return { connected: true, alreadyConnected: true, accountId: sessionKey, sessionKey };
    }
    if (s === 'scaned_but_redirect') {
      const redirectHost: string = status.redirect_host || '';
      if (redirectHost) login.currentApiBaseUrl = 'https://' + redirectHost;
      await sleep(1000); continue;
    }
    if (s === 'expired') { activeLogins.delete(sessionKey); return { connected: false, message: 'QR expired' }; }
    if (s === 'need_verifycode') {
      return { connected: false, message: '微信要求输入手机端验证码，当前不支持。请重新生成二维码。' };
    }
    if (s === 'verify_code_blocked') {
      activeLogins.delete(sessionKey);
      return { connected: false, message: '多次输入错误，连接已停止。请稍后再试。' };
    }
    await sleep(1000);
  }
  activeLogins.delete(sessionKey);
  return { connected: false, message: 'Login timeout' };
}

async function startServer(): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, status: 'live' }));
        return;
      }
      if (req.method !== 'POST' || url.pathname !== '/api/v1/admin/rpc') {
        res.writeHead(404); res.end(); return;
      }
      // Security: require the per-process bridge token. No CORS header is sent,
      // so browsers cannot read responses; non-browser clients that know the
      // token are unaffected.
      const rawToken = req.headers['x-bridge-token'];
      const providedToken = Array.isArray(rawToken) ? rawToken[0] : (rawToken || '');
      const providedBuf = Buffer.from(String(providedToken));
      const tokenBuf = Buffer.from(bridgeToken);
      const authorized =
        providedBuf.length === tokenBuf.length &&
        crypto.timingSafeEqual(providedBuf, tokenBuf);
      if (!authorized) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, ok: false, error: { message: 'Unauthorized' } }));
        return;
      }
      let body = '';
      req.on('data', (c) => body += c);
      req.on('end', async () => {
        let rpc: any;
        try { rpc = JSON.parse(body); } catch {
          res.writeHead(400); res.end(JSON.stringify({ jsonrpc: '2.0', id: null, ok: false, error: { message: 'Invalid JSON' } }));
          return;
        }
        const ok = (r: any) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, ok: true, result: r })); };
        const fail = (m: string) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, ok: false, error: { message: m } })); };
        try {
          switch (rpc.method) {
            case 'web.login.start': ok(await handleLoginStart()); break;
            case 'web.login.wait': ok(await handleLoginWait(rpc.params || {})); break;
            case 'channels.start': ok({ started: await startWeixinChannels(rpc.params?.accountId) }); break;
            case 'channels.stop': ok({ stopped: await stopWeixinChannels(rpc.params?.accountId) }); break;
            case 'accounts.list': ok({ accounts: listAccountIds() }); break;
            default: fail('Unknown method: ' + rpc.method);
          }
        } catch (e: unknown) { fail(errMsg(e)); }
      });
    });
    // Use resolved port (like DeepSeek-GUI's resolveAvailableBridgePort)
    const port = activeBridgePort;
    prepareBridgeState(port);
    server.listen(port, '127.0.0.1', () => {
      bridgeServer = server;
      activeBridgePort = port;
      flog('[WeChatBridge] Started on port ' + port);
      // Auto-start monitors for ALL saved accounts (like DeepSeek-GUI)
      void startWeixinChannels().then((restored) => {
        if (restored.length > 0) console.log('[WeChatBridge] Restored ' + restored.length + ' account monitors');
      });
      resolve('http://127.0.0.1:' + port);
    });
    server.on('error', (err: any) => {
      if (err.code === 'EADDRINUSE') { console.log('[WeChatBridge] Port ' + port + ' in use, checking existing bridge...');
        checkBridgeHealth(port).then(healthy => {
          if (healthy) resolve('http://127.0.0.1:' + port);
          else reject(new Error('Port ' + port + ' in use but bridge not healthy'));
        });
      } else reject(err);
    });
  });
}

export async function ensureWeixinBridge(): Promise<string> {
  // Check if existing bridge is healthy (like DeepSeek-GUI)
  if (await checkBridgeHealth(activeBridgePort)) {
    bridgeReady = Promise.resolve('http://127.0.0.1:' + activeBridgePort);
    return bridgeReady;
  }
  // Resolve available port before starting
  activeBridgePort = await resolveAvailablePort();
  if (!bridgeReady) bridgeReady = startServer().catch(e => { bridgeReady = null; throw e; });
  return bridgeReady;
}

export function stopWeixinBridge(): void {
  bridgeReady = null;
  for (const m of monitors.values()) m.controller.abort();
  monitors.clear();
  if (bridgeServer) { bridgeServer.close(); bridgeServer = null; }
}