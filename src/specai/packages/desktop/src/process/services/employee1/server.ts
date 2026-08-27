/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import * as http from 'http';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import * as fsp from 'fs/promises';
import type { WebSocket } from 'ws';
import { WebSocketServer } from 'ws';
import type { Employee1AgentService } from './agent-service';
import { UserStore } from './auth';
import type { UserPublic } from './auth/user.repository';
import type { AgentSessionEvent } from '@earendil-works/pi-coding-agent';
import { getDataPath } from '@process/utils/utils';
import { generateId, collectBody, MAX_BODY_SIZE } from './utils';
import { serveLogo, handleFsEndpoint, handleShellEndpoint, injectProviderEnv, sanitizePath, sanitizeUrl, execShellCmd, probeCliOnPath } from './routes/services';
import { discoverModels } from './routes/model-discovery';
import { handleExtensionsRoute, handleHubRoute, handleSkillsRoute, handleMiscStubs, handleWebuiRoutes } from './routes/stubs';
import { handleChannelRoute, initChannelMessageHandlers } from './routes/channels';
import { ensureWeixinBridge, setWechatMessageHandler, stopWeixinBridge } from './channels/weixin-bridge';
import { handleRemoteAgentRoutes } from './routes/remote-agents';
import { handleCronRoutes } from './routes/cron';
import { handleSystemRoutes } from './routes/system';
import { handleMultiAgentRoutes } from './routes/multi-agent';
import { dispatchHandlers } from './routes/registry';
import type { ConversationStub } from './routes/registry';
import type { Employee1ServerOptions, IAssistant, ICustomAgent, IMcpServer, IProvider, IRemoteAgent } from './routes/types';
import { createAgentWorktree, saveAgentMeta, commitWorktreeChanges, mergeWorktreeBranch } from './routes/git-worktree';
import './routes/providers';
import './routes/conversations';
import './routes/assistants';
import './routes/auth';
import './routes/agents';
import './routes/mcp';
import './routes/sessions';
import './routes/teams';
import './routes/logo';
import './routes/email';
import { handleEmployee1Routes } from './routes/employee1';
import { WS_CLOSE_AUTH_FAILED, e1Global, errMsg } from './server-utils';
import type { WsClientState } from './websocket';
import { setupWebSocketServer } from './websocket';

// Server entry point
// ---------------------------------------------------------------------------

/**
 * Bound a channel sender's pooled session context. Channel bridges (WeChat /
 * Telegram / Lark / WeCom) must not grow an unbounded shared context — every
 * message used to land in the main session, so each reply got slower as the
 * conversation accumulated. Each sender keeps an isolated session trimmed to
 * the most recent turns, restoring fast replies.
 */
const CHANNEL_CONTEXT_KEEP_LATEST = 12;
const CHANNEL_PROMPT_TIMEOUT_MS = 120_000;

/**
 * Run a channel message through the agent on a per-conversation pooled
 * session and return the visible reply. Each `platform:chatId` pair owns one
 * isolated session:
 *  - one session per conversation (a group chat shares one context; the
 *    members' messages all land in the group's session)
 *  - cross-platform ids never collide (weixin:/telegram:/lark: prefixes)
 *  - the bounded window (trimPoolSessionMessages) keeps replies fast
 */
async function channelReply(
  agentService: Employee1AgentService,
  text: string,
  fromUserId: string,
  chatId: string,
  platform: string
): Promise<string | null> {
  const convId = `${platform}:${chatId}`;
  const { ProviderPool } = await import('./provider-pool');
  const pool = await ProviderPool.getInstance();
  const model = pool.getCurrentModel() ?? undefined;
  // Ensure this conversation's own pooled agent session is live (fresh on
  // first message, reused afterwards — same pattern as UI conversations).
  const sessionBound = await agentService.ensureSession(convId, model as never, null);
  if (!sessionBound) {
    console.warn('[Channel] ensureSession failed for', convId);
    return null;
  }
  // Timeout must abort this sender's Pi SDK turn (mirrors conversations.ts).
  const timeoutPromise = new Promise<never>((_, reject) =>
    setTimeout(() => {
      void agentService.abortPool(convId).catch(() => {});
      reject(new Error('Prompt timed out after ' + CHANNEL_PROMPT_TIMEOUT_MS + 'ms'));
    }, CHANNEL_PROMPT_TIMEOUT_MS)
  );
  await Promise.race([
    agentService.promptForConversation(convId, text),
    timeoutPromise,
  ]);
  const reply = agentService.getLastAssistantResponseForConversation(convId);
  // Bound the context after the reply so the next message starts from a
  // fresh, fast window instead of an ever-growing shared session.
  agentService.trimPoolSessionMessages(convId, CHANNEL_CONTEXT_KEEP_LATEST);
  return reply;
}

export async function startEmployee1Server(
  agentService: Employee1AgentService,
  userStore?: UserStore,
  options?: Employee1ServerOptions
): Promise<{ port: number; close: () => Promise<void> }> {
  const conversations = new Map<string, ConversationStub>();
  const CONVERSATIONS_FILE = 'employee1-conversations.json';
  let latestConversationId: string | null = null;
  const settingsStore: Record<string, unknown> = {};
  const providers = new Map<string, IProvider>();
  const PROVIDERS_FILE = 'employee1-providers.json';
  const assistants = new Map<string, IAssistant>();
  const ASSISTANTS_FILE = 'employee1-assistants.json';
  const CUSTOM_AGENTS_FILE = 'employee1-custom-agents.json';
  const customAgents = new Map<string, ICustomAgent>();
  const REMOTE_AGENTS_FILE = 'employee1-remote-agents.json';
  const remoteAgents = new Map<string, IRemoteAgent>();
  const mcpServers = new Map<string, IMcpServer>();
  const CRON_JOBS_FILE = 'employee1-cron-jobs.json';
  const cronJobs = new Map<string, Record<string, unknown>>();

  /** Reload the ProviderPool after provider CRUD so new API keys are picked up. */
  /** Reload the ProviderPool after provider CRUD so new API keys and models are picked up. */
 async function reloadProviderPool(): Promise<void> {
   try {
      // Re-inject all provider env vars so Pi SDK can authenticate
      for (const [, p] of providers) {
        if (p.api_key) injectProviderEnv(p.platform || p.type || '', p.api_key, p.base_url);
      }
      // Reload the ProviderPool singleton so it picks up the newly saved
      // provider + models. Without this, agentService.prompt() would fail
      // because getCurrentModel() returns undefined.
      const { ProviderPool } = await import('./provider-pool');
      await ProviderPool.reloadInstance();
    } catch { /* best effort */ }
  }
  let _webuiPassword = '';

  // Use provided UserStore or create default one
  const _userStore: UserStore = userStore ?? new UserStore();
  // Seed dev account ONLY in development runs, never in production.
  // Previously a fixed dev/123 account was created on every startup — a
  // hardcoded backdoor credential in production builds. Now: enabled only
  // when NODE_ENV !== 'production' AND no user exists yet, and explicitly
  // controllable via E1_SEED_DEV_ACCOUNT=1 (force) / =0 (force off).
  const seedDevAccount =
    process.env['E1_SEED_DEV_ACCOUNT'] === '1' ||
    (process.env['NODE_ENV'] !== 'production' && process.env['E1_SEED_DEV_ACCOUNT'] !== '0');
  if (seedDevAccount) {
    try {
      if (_userStore.getUserCount() === 0) {
        _userStore.createUser('dev', '123');
      }
      // Dedicated developer account (dev_spec@spec.ai / spec123456) — created
      // independently of dev/123 so it exists even when other users are
      // already present. createUser() is a no-op if the username is taken.
      _userStore.createUser('dev_spec@spec.ai', 'spec123456');
    } catch { /* best-effort */ }
  }

  /** Extract Bearer token. */
  function extractBearerToken(req: http.IncomingMessage): string | null {
    const auth = req.headers['authorization'] || '';
    const m = auth.match(/^Bearer\s+(.+)$/i);
    return m ? m[1] : null;
  }

  /** Authenticate via Bearer token. */
  function getUserFromRequest(req: http.IncomingMessage): UserPublic | null {
    const token = extractBearerToken(req);
    if (!token) return null;
    try { return _userStore.authenticateAccessToken(token); }
    catch { return null; }
  }

  function requireAuth(req: http.IncomingMessage, res: http.ServerResponse): UserPublic | null {
    // JWT auth is mandatory in ALL modes (desktop + WebUI) — the desktop
    // renderer now performs a real login and attaches the access token.
    // No-token requests (except public /api/auth/* endpoints) get 401 and
    // the frontend routes to /login.
    const user = getUserFromRequest(req);
    if (user) return user;

    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
    return null;
  }

  function isPathSafe(targetPath: string): boolean {
    const allowedRoots = [getDataPath(), process.cwd(), os.tmpdir()];
    const resolved = path.resolve(targetPath);
    return allowedRoots.some(root => resolved.startsWith(path.resolve(root)));
  }

  /** Atomic file write: write to .tmp then rename (crash-safe). */
  function atomicWriteJson(filePath: string, data: unknown): void {
    const tmpPath = filePath + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  }

  function saveProviders(): void {
    try {
      const filePath = path.join(getDataPath(), PROVIDERS_FILE);
      atomicWriteJson(filePath, Array.from(providers.values()));
    } catch (e) {
      console.error('[Employee1Server] Failed to save providers:', e);
    }
  }

  function saveAssistants(): void {
    try {
      const filePath = path.join(getDataPath(), ASSISTANTS_FILE);
      atomicWriteJson(filePath, Array.from(assistants.values()));
    } catch (e) {
      console.error('[Employee1Server] Failed to save assistants:', e);
    }
  }

  // Load OfficeCLI SKILL.md files from disk
  const officecliSkills = new Map<string, { description: string; context: string }>();
  function seedBuiltinSkills(): void {
    // Look for builtin skills in the project assets directory
    const skillsDir = (() => {
      // Dev mode: project root > packages/desktop/assets/builtin-skills
      const cwdPath = path.join(process.cwd(), 'packages', 'desktop', 'assets', 'builtin-skills');
      if (fs.existsSync(cwdPath)) return cwdPath;
      // Packaged app: next to the binary
      const resPath = (process as typeof process & { resourcesPath?: string }).resourcesPath;
      if (resPath) {
        const pkgPath = path.join(resPath, 'assets', 'builtin-skills');
        if (fs.existsSync(pkgPath)) return pkgPath;
      }
      // Fallback: data dir
      return path.join(getDataPath(), '..', 'assets', 'builtin-skills');
    })();
    if (!fs.existsSync(skillsDir)) {
      console.log('[Employee1Server] Builtin skills dir not found (tried multiple paths)');
      return;
    }
    const loaded: string[] = [];
    try {
      for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const skillFile = path.join(skillsDir, entry.name, 'SKILL.md');
        if (!fs.existsSync(skillFile)) continue;
        const content = fs.readFileSync(skillFile, 'utf-8');
        // Extract name and description from YAML frontmatter
        const nameMatch = content.match(/^---\s*\nname:\s*(\S+)/m);
        const descMatch = content.match(/^description:\s*"(.+)"/m);
        const name = nameMatch?.[1] || entry.name;
        const description = descMatch?.[1] || '';
        officecliSkills.set(name, { description, context: content });
        loaded.push(name);
      }
    } catch (e) {
      console.error('[Employee1Server] Failed to load builtin skills:', e);
    }
    if (loaded.length > 0) {
      console.log(`[Employee1Server] Loaded ${loaded.length} builtin skills: ${loaded.join(', ')}`);
    }
  }

  function seedBuiltinAssistants(): void {
    // Sync builtin assistants: remove deleted, add new.
    // This ensures the assistants list stays in sync with the code.
    const now = new Date().toISOString();
    let changed = false;
    // Try loading from JSON file first, fallback to inline data
    const assistantsFile = path.join(getDataPath(), '..', 'assets', 'builtin-assistants.json');
    let builtins: IAssistant[] = [];
    try {
      if (fs.existsSync(assistantsFile)) {
        builtins = JSON.parse(fs.readFileSync(assistantsFile, 'utf-8'));
        // Resolve skill contexts that are computed at runtime
        for (const a of builtins) {
          if (a.context === '' && a.enabled_skills?.length) {
            const skillCtx = a.enabled_skills.map((s: string) => officecliSkills.get(s)?.context).filter(Boolean).join('\n\n');
            if (skillCtx) a.context = skillCtx;
          }
        }
        console.log(`[Employee1Server] Loaded ${builtins.length} assistants from JSON`);
      }
    } catch {}
    if (builtins.length === 0) {
      builtins = [
        { id: 'cowork', source: 'builtin', name: 'Cowork', name_i18n: { 'en-US': 'Cowork', 'zh-CN': 'Cowork' }, avatar: '🛠️', enabled: true, sort_order: 1, preset_agent_type: 'employee1', enabled_skills: ['officecli-docx', 'officecli-pptx', 'officecli-xlsx', 'officecli-data-dashboard', 'pdf', 'skill-creator', 'mermaid'], custom_skill_names: [], disabled_builtin_skills: [], context: '全能 Office 助手，可创建 Word 文档、PPT 演示、Excel 表格、数据仪表盘、PDF，以及 Mermaid 图表。当用户需要创建或编辑任何办公文档时使用此助手。', context_i18n: {}, created_at: now, updated_at: now },
        { id: 'pitch-deck-creator', source: 'builtin', name: 'Pitch Deck Creator', name_i18n: { 'en-US': 'Pitch Deck Creator', 'zh-CN': 'Pitch Deck 创建' }, avatar: '📽️', enabled: true, sort_order: 2, preset_agent_type: 'employee1', enabled_skills: ['officecli-pitch-deck'], custom_skill_names: [], disabled_builtin_skills: [], context: officecliSkills.get('officecli-pitch-deck')?.context || '', context_i18n: {}, created_at: now, updated_at: now },
        { id: 'morph-ppt', source: 'builtin', name: 'Morph PPT', name_i18n: { 'en-US': 'Morph PPT', 'zh-CN': 'Morph PPT' }, avatar: '🔄', enabled: true, sort_order: 3, preset_agent_type: 'employee1', enabled_skills: ['morph-ppt'], custom_skill_names: [], disabled_builtin_skills: [], context: officecliSkills.get('morph-ppt')?.context || '', context_i18n: {}, created_at: now, updated_at: now },
        { id: 'morph-ppt-3d', source: 'builtin', name: '3D Morph PPT', name_i18n: { 'en-US': '3D Morph PPT', 'zh-CN': '3D Morph PPT' }, avatar: '🎲', enabled: true, sort_order: 4, preset_agent_type: 'employee1', enabled_skills: ['morph-ppt-3d'], custom_skill_names: [], disabled_builtin_skills: [], context: officecliSkills.get('morph-ppt-3d')?.context || '', context_i18n: {}, created_at: now, updated_at: now },
        { id: 'academic-paper', source: 'builtin', name: 'Academic Paper', name_i18n: { 'en-US': 'Academic Paper', 'zh-CN': '学术论文' }, avatar: '📚', enabled: true, sort_order: 5, preset_agent_type: 'employee1', enabled_skills: ['officecli-academic-paper'], custom_skill_names: [], disabled_builtin_skills: [], context: officecliSkills.get('officecli-academic-paper')?.context || '', context_i18n: {}, created_at: now, updated_at: now },
        { id: 'financial-model-creator', source: 'builtin', name: 'Financial Model Creator', name_i18n: { 'en-US': 'Financial Model Creator', 'zh-CN': '财务建模' }, avatar: '💰', enabled: true, sort_order: 6, preset_agent_type: 'employee1', enabled_skills: ['officecli-financial-model'], custom_skill_names: [], disabled_builtin_skills: [], context: officecliSkills.get('officecli-financial-model')?.context || '', context_i18n: {}, created_at: now, updated_at: now },
        { id: 'word-form-creator', source: 'builtin', name: 'Word Form Creator', name_i18n: { 'en-US': 'Word Form Creator', 'zh-CN': '可填表单' }, avatar: '📋', enabled: true, sort_order: 7, preset_agent_type: 'employee1', enabled_skills: ['officecli-word-form'], custom_skill_names: [], disabled_builtin_skills: [], context: officecliSkills.get('officecli-word-form')?.context || '', context_i18n: {}, created_at: now, updated_at: now },
      ];
    }

    // Build set of current builtin IDs for quick lookup
    const builtinIds = new Set(builtins.map((a) => a.id));

    // Remove assistants that are no longer builtin (consolidated/deleted)
    for (const id of assistants.keys()) {
      if (!builtinIds.has(id)) {
        assistants.delete(id);
        changed = true;
      }
    }

    // Add new builtins that don't exist yet
    for (const assistant of builtins) {
      if (!assistants.has(assistant.id)) {
        assistants.set(assistant.id, assistant);
        changed = true;
      }
    }

    if (changed) {
      saveAssistants();
      console.log(`[Employee1Server] Synced builtin assistants (total ${assistants.size}).`);
    }
  }

  function saveCustomAgents(): void {
    try {
      const filePath = path.join(getDataPath(), CUSTOM_AGENTS_FILE);
      atomicWriteJson(filePath, Array.from(customAgents.values()));
    } catch (e) {
      console.error('[Employee1Server] Failed to save custom agents:', e);
    }
  }

  function loadAssistants(): void {
    try {
      const filePath = path.join(getDataPath(), ASSISTANTS_FILE);
      if (fs.existsSync(filePath)) {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        for (const a of data) assistants.set(a.id, a);
      }
    } catch (e) {
      console.error('[Employee1Server] Failed to load assistants:', e);
    }
  }

  function loadCustomAgents(): void {
    try {
      const filePath = path.join(getDataPath(), CUSTOM_AGENTS_FILE);
      if (fs.existsSync(filePath)) {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        for (const a of data) customAgents.set(a.id, a);
      }
    } catch (e) {
      console.error('[Employee1Server] Failed to load custom agents:', e);
    }
  }

  function saveRemoteAgents(): void {
    try {
      const filePath = path.join(getDataPath(), REMOTE_AGENTS_FILE);
      atomicWriteJson(filePath, Array.from(remoteAgents.values()));
    } catch (e) {
      console.error('[Employee1Server] Failed to save remote agents:', e);
    }
  }

  function loadRemoteAgents(): void {
    try {
      const filePath = path.join(getDataPath(), REMOTE_AGENTS_FILE);
      if (fs.existsSync(filePath)) {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        for (const a of data) remoteAgents.set(a.id, a);
      }
    } catch (e) {
      console.error('[Employee1Server] Failed to load remote agents:', e);
    }
  }

  function loadCronJobs(): void {
    try {
      const filePath = path.join(getDataPath(), CRON_JOBS_FILE);
      if (fs.existsSync(filePath)) {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        for (const job of data) cronJobs.set(job.id, job);
      }
    } catch (e) {
      console.error('[Employee1Server] Failed to load cron jobs:', e);
    }
  }

  function saveCronJobs(): void {
    try {
      const filePath = path.join(getDataPath(), CRON_JOBS_FILE);
      atomicWriteJson(filePath, Array.from(cronJobs.values()));
    } catch (e) {
      console.error('[Employee1Server] Failed to save cron jobs:', e);
    }
  }

  function saveMcpServers(): void {
    try {
      const filePath = path.join(getDataPath(), 'employee1-mcp-servers.json');
      atomicWriteJson(filePath, Array.from(mcpServers.values()));
    } catch (e) {
      console.error('[Employee1Server] Failed to save MCP servers:', e);
    }
  }

  function saveConversations(): void {
    try {
      const filePath = path.join(getDataPath(), CONVERSATIONS_FILE);
      atomicWriteJson(filePath, Array.from(conversations.values()));
    } catch (e) {
      console.error('[Employee1Server] Failed to save conversations:', e);
    }
  }

  // Load conversations from disk on startup with migration
  try {
    const filePath = path.join(getDataPath(), CONVERSATIONS_FILE);
    const data = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(data);
    if (Array.isArray(parsed)) {
      for (const c of parsed) {
        // Migrate: old conversations had 'title' instead of 'name', string dates
        if (c.name === undefined || c.name === null) {
          c.name = c.title || 'Chat';
        }
        delete c.title;
        if (typeof c.created_at === 'string') {
          const ts = Date.parse(c.created_at);
          c.created_at = isNaN(ts) ? Date.now() : ts;
        }
        if (typeof c.modified_at === 'string' || c.modified_at === undefined) {
          c.modified_at = typeof c.created_at === 'number' ? c.created_at : Date.now();
        }
        // A status left as 'running' from a previous process means the agent
        // died mid-turn — never restore a stale "processing" state.
        if (c.status === 'running') {
          c.status = 'idle';
        }
        conversations.set(c.id, c);
      }
    }
  } catch { /* No saved conversations */ }

  function loadProviders(): void {
    try {
      const filePath = path.join(getDataPath(), PROVIDERS_FILE);
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf-8');
        // Strip a UTF-8 BOM if present (JSON.parse rejects it; see
        // ProviderPool.loadFromStorage for the same guard).
        const cleaned = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
        const data = JSON.parse(cleaned);
        for (const p of data) {
          // Ensure models is always an array — renderer expects string[] not undefined
          if (!Array.isArray(p.models)) p.models = [];
          providers.set(p.id, p);
        }
      }
    } catch (e) {
      console.error('[Employee1Server] Failed to load providers:', e);
    }
  }

  loadProviders();
  // Inject provider API keys into environment so Pi SDK can find them
  for (const [, p] of providers) {
    if (p.api_key) {
      const platform = p.platform || p.type;
      if (platform) {
        injectProviderEnv(platform, p.api_key, p.base_url);
      }
    }
  }
  loadAssistants();
  seedBuiltinAssistants();
  seedBuiltinSkills();
  // Register skills with agent service
  agentService.registerSkills?.(Array.from(assistants.values()).map(a => ({
    name: a.id,
    description: a.description || '',
    context: a.context || '',
  })));
  // Register OfficeCLI skills
  if (agentService.skills) {
    for (const [name, skill] of officecliSkills) {
      if (!agentService.skills.has(name)) {
        agentService.registerSkill({ name, description: skill.description, context: skill.context });
      }
    }
  }
  // Register handoff targets (Agent-as-Tool collaboration, v3.0)
  agentService.registerHandoffTargets(Array.from(assistants.values()).map(a => ({
    id: a.id,
    name: a.name,
    description: a.description || a.name,
  })));
  loadCustomAgents();
  loadRemoteAgents();
  loadCronJobs();

  // Create initial welcome conversation
  const initialConv: ConversationStub = {
    id: generateId(),
    title: 'New Chat',
    type: 'employee1',
    created_at: Date.now(),
    messages: [],
  };
  conversations.set(initialConv.id, initialConv);
  latestConversationId = initialConv.id;

  const wssClients = new Set<WebSocket>();
  /** Per-connection state for prompt response correlation. */
  const wsStates = new Map<WebSocket, WsClientState>();

  // Note: Pi SDK events are forwarded to WebSocket clients via
  // Employee1AgentService.wsBroadcast (set below), not via this subscribe.
  // The frontend listens for 'message.stream' events (wsBroadcast).

  // Origin allowlist for browser requests. The server binds to loopback, but any
  // page in the user's browser can still reach 127.0.0.1 — so without an origin
  // gate, a malicious website could call the local API (previously CORS was `*`).
  // Allow: Electron shell (file://), WebUI/standalone (localhost / 127.0.0.1),
  // and dev-server origins. Requests with NO Origin header (curl, native clients,
  // server-to-server) are allowed — the gate targets browsers only.
  const _ALLOWED_ORIGIN_RE = /^(file:|tauri:|https?:\/\/localhost(:\d+)?|https?:\/\/127\.0\.0\.1(:\d+)?)$/;
  function _originAllowed(origin: string | null | undefined): boolean {
    return !origin || _ALLOWED_ORIGIN_RE.test(origin);
  }

  // One-shot guard so the cron scheduler is wired on the first handled request
  // (runs exactly once per server instance, across requests).
  let cronSchedulerWired = false;

  const server = http.createServer(async (req, res) => {
    const requestOrigin = req.headers.origin;
    if (_originAllowed(requestOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin || '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      // Reject preflight from disallowed origins instead of echoing a permissive
      // response. Browsers enforce this gate; non-browser clients skip preflight.
      if (!_originAllowed(requestOrigin)) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Origin not allowed' }));
        return;
      }
      res.writeHead(204);
      res.end();
      return;
    }

    // Non-preflight browser request from a disallowed origin: reject before any
    // handler runs. Non-browser clients (no Origin header) are unaffected.
    if (!_originAllowed(requestOrigin)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Origin not allowed' }));
      return;
    }

    const url = req.url || '/';
    const parsedUrl = new URL(url, 'http://localhost');
    const pathname = parsedUrl.pathname;

    try {
      // Serve frontend static files when in WebUI/standalone mode
      if (options?.staticDir) {
        const staticPath = path.join(options.staticDir, pathname === '/' ? 'index.html' : pathname.slice(1));
        // Security: prevent directory traversal
        const resolved = path.resolve(staticPath);
        if (resolved.startsWith(path.resolve(options.staticDir))) {
          try {
            const content = await fsp.readFile(resolved);
            const ext = path.extname(resolved).toLowerCase();
            const mime: Record<string, string> = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };
            res.writeHead(200, {
              'Content-Type': mime[ext] || 'application/octet-stream',
              // Cache immutable hashed assets aggressively; HTML revalidates
              'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
            });
            res.end(content);
            return;
          } catch {
            // fall through to API handler
          }
        }
      }

        // Build route context for extracted handlers
  // Persist each cron run's outcome back into the job record so the UI shows
  // live last-run status (run_count / last_run_at_ms / last_status / last_error).
  const persistCronRun = (jobId: string, outcome: { ok: boolean; result?: string; error?: string }): void => {
    const job = cronJobs.get(jobId) as Record<string, unknown> | undefined;
    if (!job) return;
    const state = (job.state ?? {}) as Record<string, unknown>;
    state.run_count = (typeof state.run_count === 'number' ? state.run_count : 0) + 1;
    state.last_run_at_ms = Date.now();
    state.last_status = outcome.ok ? 'ok' : 'error';
    if (outcome.error !== undefined) state.last_error = outcome.error;
    else delete state.last_error;
    job.state = state;
    job.updated_at = new Date().toISOString();
    saveCronJobs();
  };
  const routeCtx = {
    agentService, userStore: _userStore, options,
    providers, assistants, customAgents, remoteAgents, mcpServers, cronJobs,
    conversations, latestConversationId, settingsStore,
    requireAuth, getUserFromRequest, generateId, isPathSafe, getDataPath, officecliSkills,
    saveConversations, saveProviders, saveAssistants, saveCustomAgents, saveRemoteAgents, saveCronJobs, saveMcpServers,
    onCronRun: persistCronRun,
    injectProviderEnv, reloadProviderPool,
  };

  // ── Unified API auth gate ─────────────────────────────────────────────
  // Every /api/* route requires a valid JWT except the public whitelist:
  //   • auth bootstrap — /api/auth/status|login|refresh|setup
  //   • boot-time admin seeding — /api/auth/internal/users/system
  //     (process-local callers run before any login exists)
  //   • health/status probes — /api/health, /api/status
  //   • password recovery — /api/webui/reset-password (loopback + Origin
  //     gate above already block browser cross-site abuse; this is the
  //     designed "forgot password" recovery channel)
  //   • agent logos — /api/assets/logos/* (public brand assets; <img> tags
  //     cannot send Authorization headers, and serveLogo() already serves
  //     only whitelisted logo files / CDN copies, never user data)
  // Everything else (cron/sessions/fs/shell/channel/multi-agent/
  // employee1/teams/providers GET/skills/messages/stt/…) now requires a
  // valid token, closing the unauth surface individual handlers missed.
  // Already-auth'd handlers run their own requireAuth again — harmless.
  const AUTH_PUBLIC_EXACT = new Set<string>([
    '/api/auth/status',
    '/api/auth/login',
    '/api/auth/refresh',
    '/api/auth/setup',
    '/api/auth/online-session',
    '/api/auth/admin-login',
    '/api/auth/internal/users/system',
    '/api/health',
    '/api/status',
    '/api/webui/reset-password',
  ]);
  const isPublicApiPath = AUTH_PUBLIC_EXACT.has(pathname) || pathname.startsWith('/api/assets/logos/');
  if (pathname.startsWith('/api/') && !isPublicApiPath) {
    const user = requireAuth(req, res);
    if (!user) return;
  }

  // ── API 请求日志（排查辅助）──────────────────────────────────────────
  // 记录每个 /api/ 请求的方法 / 路径 / 状态码（finish 时），认证失败/异常
  // 也能从状态码看出链路断点（BUG-002 教训：仅靠服务端反推耗时）。
  if (pathname.startsWith('/api/')) {
    const startTs = Date.now();
    res.on('finish', () => {
      try {
        const costMs = Date.now() - startTs;
        const status = res.statusCode ?? 0;
        console.log(`[API] ${req.method} ${pathname} -> ${status} (${costMs}ms)`);
      } catch {
        // logging must never break a request
      }
    });
    res.on('close', () => {
      // If the socket closed before finish (client abort), still log it.
      if (!res.writableEnded) {
        try {
          const costMs = Date.now() - startTs;
          console.log(`[API] ${req.method} ${pathname} -> ABORTED (${costMs}ms)`);
        } catch {
          // noop
        }
      }
    });
  }

  // Wire the cron scheduler on the first handled request: register the task
  // handler and replay persisted jobs so scheduled tasks actually fire
  // (previously the scheduler was never started — jobs were stored but never
  // executed). persistCronRun (shared with the cron CRUD routes) writes each
  // run's outcome back to the job record so the UI shows live last-run status.
  // Guarded by a module flag so it runs exactly once per server instance.
  if (!cronSchedulerWired) {
    cronSchedulerWired = true;
    agentService.initCronScheduler();
    agentService.syncCronJobs(Array.from(cronJobs.values()), persistCronRun);
    // Email assistant new-mail watcher (REQ-004) — starts only when
    // credentials are configured; runs on its own 15 min poll.
    agentService.initEmailWatcher();
    // GitHub sync — twice-daily pull to detect new user PRs / Bug submissions.
    agentService.initGitSync();
  }

  if (dispatchHandlers(routeCtx, req, res, pathname, url)) return;

  // Extracted route handlers (legacy function-style dispatch, kept for
  // routes that predate the registry pattern).
  if (handleCronRoutes(req, res, pathname, routeCtx)) return;
  if (handleRemoteAgentRoutes(req, res, pathname, routeCtx)) return;

  // POST /api/providers/test-model - lightweight API health check (direct LLM call, no agent session)
  if (req.method === 'POST' && pathname === '/api/providers/test-model') {
    collectBody(req, res, async (body: string) => {
      try {
        const { base_url, api_key, model } = JSON.parse(body);
        if (!base_url || !api_key || !model) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Missing base_url, api_key, or model' }));
          return;
        }
        const apiUrl = base_url.replace(/\/+$/, '') + '/chat/completions';
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 20_000);
        try {
          const apiRes = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + api_key, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 5, stream: false }),
            signal: ac.signal,
          });
          clearTimeout(timer);
          if (apiRes.ok) {
            const data = await apiRes.json();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: { model: data.model || model } }));
          } else {
            const err = await apiRes.text();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.substring(0, 200) }));
          }
        } catch (e: unknown) {
          clearTimeout(timer);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: errMsg(e) || 'Request failed' }));
        }
      } catch (e: unknown) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: errMsg(e) }));
      }
    });
    return true;
  }

  // GET /api/health// GET /api/health — Health check (used by frontend to verify backend identity)
      if (req.method === 'GET' && pathname === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          data: {
            status: 'ok',
            type: 'employee1',
            uptime: Date.now() - (e1Global().__e1StartTime ?? 0),
          },
        }));
        return;
      }

      // POST /api/telemetry/device — cloud device-count telemetry (reserved).
      // The hashed device ID (see renderer useDeviceId) would be uploaded here
      // so the cloud dashboard can count how many hardware devices run the app
      // worldwide. Cloud integration is NOT implemented yet — accept the report
      // shape and return success so the client contract is stable.
      if (req.method === 'POST' && pathname === '/api/telemetry/device') {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            // TODO(cloud): forward payload { deviceId, appVersion, os, platform }
            // to the cloud platform for global device counting. Not implemented.
            console.log('[Telemetry] device report received (cloud not implemented):', JSON.stringify(payload).slice(0, 200));
          } catch {
            // ignore malformed body
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: { accepted: true } }));
        });
        return;
      }

// GET / — Control Panel
      if (req.method === 'GET' && (pathname === '/' || pathname === '/control-panel')) {
        // Resolve from multiple locations (mirrors /devtools):
        //   Electron built:    static/control-panel.html (copied by viteStaticCopy)
        //   WebUI tsx source:  packages/desktop/src/renderer/assets/control-panel.html
        const panelCandidates = [
          path.resolve(__dirname, 'static/control-panel.html'),
          path.resolve(__dirname, '../../renderer/assets/control-panel.html'),
          path.resolve(__dirname, '../../../src/renderer/assets/control-panel.html'),
          path.resolve(process.cwd(), 'packages/desktop/src/renderer/assets/control-panel.html'),
        ];
        for (const panelPath of panelCandidates) {
          try {
            if (fs.existsSync(panelPath)) {
              res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
              res.end(fs.readFileSync(panelPath, 'utf-8'));
              return;
            }
          } catch {
            // try next candidate
          }
        }
      }

      // GET /devtools — Tracing DevTools Panel
      // Resolve the HTML from multiple possible locations:
      //   Electron built:    ../../renderer/assets/devtools.html (relative to out/main)
      //   WebUI tsx source:  packages/desktop/src/renderer/assets/devtools.html
      //   Project root:      renderer/assets/devtools.html
      if (req.method === 'GET' && pathname === '/devtools') {
        const possiblePaths = [
          path.resolve(__dirname, '../../renderer/assets/devtools.html'),
          path.resolve(__dirname, '../../../src/renderer/assets/devtools.html'),
          path.resolve(__dirname, 'static/devtools.html'),
          path.resolve(process.cwd(), 'packages/desktop/src/renderer/assets/devtools.html'),
          path.resolve(process.cwd(), 'out/renderer/assets/devtools.html'),
        ];
        for (const devtoolsPath of possiblePaths) {
          try {
            if (fs.existsSync(devtoolsPath)) {
              res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
              res.end(fs.readFileSync(devtoolsPath, 'utf-8'));
              return;
            }
          } catch {
            continue;
          }
        }
      }

      // GET /api/system/info
      if (req.method === 'GET' && pathname === '/api/system/info') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { version: '1.0.0', platform: process.platform } }));
        return;
      }

      // GET /api/conversations/:id/messages — Paginated messages
      const messagesGetMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/messages$/);
      if (req.method === 'GET' && messagesGetMatch) {
        const convId = messagesGetMatch[1];
        const conv = conversations.get(convId);
        if (!conv) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Conversation not found' }));
          return;
        }
        const parsedMsgUrl = new URL(req.url || '/', 'http://localhost');
        const page = parseInt(parsedMsgUrl.searchParams.get('page') || '1', 10);
        const pageSize = parseInt(parsedMsgUrl.searchParams.get('page_size') || '50', 10);
        const messages = conv.messages || [];
        const total = messages.length;
        const start = (page - 1) * pageSize;
        const items = messages.slice(start, start + pageSize);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          data: { items, total, has_more: start + pageSize < total }
        }));
        return;
      }

      // GET/PUT /api/conversations/:id/mode
      const modeMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/mode$/);
      if (modeMatch) {
        const convId = modeMatch[1];
        if (!conversations.has(convId)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Conversation not found' }));
          return;
        }
        if (req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: { mode: 'default', initialized: false } }));
          return;
        }
        if (req.method === 'PUT') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: null }));
          return;
        }
      }

      // GET/PUT /api/conversations/:id/model
      const convModelMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/model$/);
      if (convModelMatch) {
        const convId = convModelMatch[1];
        if (!conversations.has(convId)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Conversation not found' }));
          return;
        }
        if (req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: { model_info: null } }));
          return;
        }
        if (req.method === 'PUT') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: null }));
          return;
        }
      }

      // POST /api/conversations/:id/warmup
      const warmupMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/warmup$/);
      if (req.method === 'POST' && warmupMatch) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: null }));
        return;
      }

      // POST /api/conversations/:id/slash-commands
      const slashCmdsMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/slash-commands$/);
      if (req.method === 'GET' && slashCmdsMatch) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: [] }));
        return;
      }

      // POST /api/conversations/:id/artifacts
      const artifactsMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/artifacts/);
      if (artifactsMatch) {
        if (req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: [] }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: null }));
        return;
      }

      // POST /api/conversations/:id/side-question
      const sideQuestionMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/side-question$/);
      if (req.method === 'POST' && sideQuestionMatch) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { status: 'unsupported' } }));
        return;
      }

      // POST /api/providers/:id/models — Fetch models by provider ID
      // Dynamic discovery from /v1/models endpoint. Empty array when unavailable.
      const providerModelsMatch = pathname.match(/^\/api\/providers\/([^/]+)\/models$/);
      if (req.method === 'POST' && providerModelsMatch) {
        const providerId = providerModelsMatch[1];
        const provider = providers.get(providerId);
        if (provider?.base_url) {
          discoverModels(provider.platform || 'custom', provider.base_url || '', provider.api_key || '')
            .then((result) => {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true, data: { models: result.models, status: result.status } }));
            })
            .catch(() => {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true, data: { models: [], status: 'error' } }));
            });
        } else {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: { models: [], status: 'no-key' } }));
        }
        return;
      }

      
      // Stub: /api/skills/*
      if (pathname.startsWith('/api/skills/')) {
        // GET /api/skills/paths — return empty dirs (Employee1 manages skills internally)
        if (pathname === '/api/skills/paths') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: { user_skills_dir: '', builtin_skills_dir: '' } }));
          return;
        }
        // GET /api/skills/external-paths — no external skill paths yet
        if (pathname === '/api/skills/external-paths') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: [] }));
          return;
        }
        // GET /api/skills/assistant-rule/read/:id — no custom rules yet
        const ruleReadMatch = pathname.match(/^\/api\/skills\/assistant-rule\/read\/(.+)$/);
        if (ruleReadMatch) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: null }));
          return;
        }
        // GET /api/skills/assistant-skill/read/:id — no custom skills yet
        const skillReadMatch = pathname.match(/^\/api\/skills\/assistant-skill\/read\/(.+)$/);
        if (skillReadMatch) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: null }));
          return;
        }
        // 404 if read endpoints hit without an id
        if (pathname === '/api/skills/assistant-rule/read/' || pathname === '/api/skills/assistant-skill/read/' ||
            pathname === '/api/skills/assistant-rule/read' || pathname === '/api/skills/assistant-skill/read') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Not found' }));
          return;
        }
        // Fallback stub for unknown skill paths
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: [] }));
        return;
      }

      // Stub: /api/messages/*
      if (pathname.startsWith('/api/messages/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { items: [], total: 0, has_more: false } }));
        return;
      }

      // Real: /api/fs/dir — List directory contents
      if (pathname === '/api/fs/dir' && req.method === 'POST') {
        collectBody(req, res, async (body) => {
          try {
            const { dir: dirPath, root } = JSON.parse(body);
            const targetDir = root ? path.resolve(root, dirPath || '') : path.resolve(dirPath || '.');
            if (!isPathSafe(targetDir)) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Forbidden: path outside allowed directories' }));
              return;
            }
            const entries = fs.readdirSync(targetDir, { withFileTypes: true });
            const items = entries.map((e) => ({
              name: e.name,
              fullPath: path.join(targetDir, e.name),
              relativePath: e.name,
              isDir: e.isDirectory(),
              isFile: e.isFile(),
            }));
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: items }));
          } catch (err: unknown) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: errMsg(err) }));
          }
        });
        return;
      }

      // Real: /api/fs/list — Flat list of workspace files
      // Async traversal so a large workspace (node_modules-heavy) cannot block
      // the main-process event loop (which would freeze the whole app, same
      // class as the secure-storage sendSync hang). Bounded by max depth /
      // max entries and skips heavy standard directories.
      if (pathname === '/api/fs/list' && req.method === 'POST') {
        const FS_LIST_MAX_DEPTH = 8;
        const FS_LIST_MAX_ENTRIES = 20000;
        const FS_LIST_SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'coverage']);
        collectBody(req, res, async (body) => {
          try {
            const { root: rootDir } = JSON.parse(body);
            const resolvedRoot = rootDir ? path.resolve(rootDir) : undefined;
            if (resolvedRoot && !isPathSafe(resolvedRoot)) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Forbidden: path outside allowed directories' }));
              return;
            }
            const results: Array<{ name: string; path: string; is_directory: boolean }> = [];
            let truncated = false;
            async function walk(dir: string, relative: string, depth: number): Promise<void> {
              if (depth > FS_LIST_MAX_DEPTH || results.length >= FS_LIST_MAX_ENTRIES) {
                if (results.length >= FS_LIST_MAX_ENTRIES) truncated = true;
                return;
              }
              let entries: fs.Dirent[];
              try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
              for (const e of entries) {
                if (results.length >= FS_LIST_MAX_ENTRIES) { truncated = true; return; }
                if (e.name.startsWith('.')) continue;
                const full = path.join(dir, e.name);
                const rel = relative ? `${relative}/${e.name}` : e.name;
                results.push({ name: e.name, path: full, is_directory: e.isDirectory() });
                if (e.isDirectory() && !FS_LIST_SKIP_DIRS.has(e.name)) {
                  await walk(full, rel, depth + 1);
                }
              }
            }
            if (resolvedRoot && fs.existsSync(resolvedRoot)) await walk(resolvedRoot, '', 0);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: results, truncated }));
          } catch (err: unknown) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: errMsg(err) }));
          }
        });
        return;
      }

      // Real: /api/fs/read — Read file content as text
      if (pathname === '/api/fs/read' && req.method === 'POST') {
        collectBody(req, res, async (body) => {
          try {
            const { path: filePath, workspace } = JSON.parse(body);
            const targetPath = workspace ? path.resolve(workspace, filePath) : path.resolve(filePath);
            if (!isPathSafe(targetPath)) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Forbidden: path outside allowed directories' }));
              return;
            }
            if (!fs.existsSync(targetPath)) {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'File not found' }));
              return;
            }
            const content = await fsp.readFile(targetPath, 'utf-8');
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: content }));
          } catch (err: unknown) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: errMsg(err) }));
          }
        });
        return;
      }

      // Real: /api/fs/read-buffer — Read file as base64
      if (pathname === '/api/fs/read-buffer' && req.method === 'POST') {
        collectBody(req, res, async (body) => {
          try {
            const { path: filePath, workspace } = JSON.parse(body);
            const targetPath = workspace ? path.resolve(workspace, filePath) : path.resolve(filePath);
            if (!isPathSafe(targetPath)) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Forbidden: path outside allowed directories' }));
              return;
            }
            if (!fs.existsSync(targetPath)) {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'File not found' }));
              return;
            }
            const buf = await fsp.readFile(targetPath);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: buf.toString('base64') }));
          } catch (err: unknown) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: errMsg(err) }));
          }
        });
        return;
      }

      // Real: /api/fs/write — Write file
      if (pathname === '/api/fs/write' && req.method === 'POST') {
        collectBody(req, res, async (body) => {
          try {
            const { path: filePath, data } = JSON.parse(body);
            const targetPath = path.resolve(filePath);
            if (!isPathSafe(targetPath)) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Forbidden: path outside allowed directories' }));
              return;
            }
            await fsp.mkdir(path.dirname(targetPath), { recursive: true });
            await fsp.writeFile(targetPath, data, 'utf-8');
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: true }));
          } catch (err: unknown) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: errMsg(err) }));
          }
        });
        return;
      }

      // Real: /api/fs/metadata — Get file metadata
      if (pathname === '/api/fs/metadata' && req.method === 'POST') {
        collectBody(req, res, async (body) => {
          try {
            const { path: filePath, workspace } = JSON.parse(body);
            const targetPath = workspace ? path.resolve(workspace, filePath) : path.resolve(filePath);
            if (!isPathSafe(targetPath)) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Forbidden: path outside allowed directories' }));
              return;
            }
            if (!fs.existsSync(targetPath)) {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'File not found' }));
              return;
            }
            const stat = fs.statSync(targetPath);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              success: true, data: {
                name: path.basename(targetPath),
                path: targetPath,
                size: stat.size,
                type: stat.isDirectory() ? 'directory' : 'file',
                lastModified: stat.mtimeMs,
                isDirectory: stat.isDirectory(),
              }
            }));
          } catch (err: unknown) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: errMsg(err) }));
          }
        });
        return;
      }

      // Real: /api/fs/getFilesByDir — Directory listing (POST /api/fs/dir alias)
      if (pathname === '/api/fs/getFilesByDir' && req.method === 'POST') {
        collectBody(req, res, async (body) => {
          try {
            const { dir: dirPath, root } = JSON.parse(body);
            const targetDir = root ? path.resolve(root, dirPath || '') : path.resolve(dirPath || '.');
            if (!isPathSafe(targetDir)) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Forbidden: path outside allowed directories' }));
              return;
            }
            const entries = fs.readdirSync(targetDir, { withFileTypes: true });
            const items = entries.map((e) => ({
              name: e.name,
              fullPath: path.join(targetDir, e.name),
              relativePath: e.name,
              isDir: e.isDirectory(),
              isFile: e.isFile(),
            }));
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: items }));
          } catch (err: unknown) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: errMsg(err) }));
          }
        });
        return;
      }

      // Real: /api/fs/remove — Delete file or empty directory
      if (pathname === '/api/fs/remove' && req.method === 'POST') {
        collectBody(req, res, async (body) => {
          try {
            const { path: filePath } = JSON.parse(body);
            const targetPath = path.resolve(filePath);
            if (!isPathSafe(targetPath)) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Forbidden: path outside allowed directories' }));
              return;
            }
            if (!fs.existsSync(targetPath)) {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Not found' }));
              return;
            }
            const stat = fs.statSync(targetPath);
            if (stat.isDirectory()) {
              fs.rmdirSync(targetPath);
            } else {
              fs.unlinkSync(targetPath);
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: null }));
          } catch (err: unknown) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: errMsg(err) }));
          }
        });
        return;
      }

      // Real: /api/fs/rename — Rename file or directory
      if (pathname === '/api/fs/rename' && req.method === 'POST') {
        collectBody(req, res, async (body) => {
          try {
            const { path: filePath, new_name: newName } = JSON.parse(body);
            const targetPath = path.resolve(filePath);
            if (!isPathSafe(targetPath)) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Forbidden: path outside allowed directories' }));
              return;
            }
            const parentDir = path.dirname(targetPath);
            const newPath = path.join(parentDir, newName);
            if (!isPathSafe(newPath)) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Forbidden: path outside allowed directories' }));
              return;
            }
            if (!fs.existsSync(targetPath)) {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Not found' }));
              return;
            }
            fs.renameSync(targetPath, newPath);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: { new_path: newPath } }));
          } catch (err: unknown) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: errMsg(err) }));
          }
        });
        return;
      }

      // Real: /api/fs/temp — Create temp file
      if (pathname === '/api/fs/temp' && req.method === 'POST') {
        collectBody(req, res, async (body) => {
          try {
            const { file_name } = JSON.parse(body);
            const tmpDir = path.join(require('os').tmpdir(), 'employee1');
            if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
            const tmpPath = path.join(tmpDir, file_name || `tmp-${Date.now()}`);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: tmpPath }));
          } catch (err: unknown) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: errMsg(err) }));
          }
        });
        return;
      }

      // Real: /api/fs/image-base64 — Read image as base64
      if (pathname === '/api/fs/image-base64' && req.method === 'POST') {
        collectBody(req, res, async (body) => {
          try {
            const { path: filePath, workspace } = JSON.parse(body);
            const targetPath = workspace ? path.resolve(workspace, filePath) : path.resolve(filePath);
            if (!isPathSafe(targetPath)) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Forbidden: path outside allowed directories' }));
              return;
            }
            if (!fs.existsSync(targetPath)) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true, data: null }));
              return;
            }
            const buf = await fsp.readFile(targetPath);
            const ext = path.extname(targetPath).toLowerCase().replace('.', '');
            const mime = ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'gif' ? 'image/gif' : ext === 'svg' ? 'image/svg+xml' : 'application/octet-stream';
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: `data:${mime};base64,${buf.toString('base64')}` }));
          } catch {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: null }));
          }
        });
        return;
      }

      // Stub: /api/skills/*
      if (pathname === '/api/skills' || pathname.startsWith('/api/skills/')) {
        if (pathname === '/api/skills/paths' || pathname === '/api/skills/external-paths') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: [] }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: [] }));
        return;
      }

      // Extensions + Hub stubs
      if (handleExtensionsRoute(req, res, pathname)) return;
      if (handleHubRoute(req, res, pathname)) return;
      if (handleSkillsRoute(req, res, pathname)) return;
      if (handleMiscStubs(req, res, pathname)) return;
      if (handleWebuiRoutes(req, res, pathname)) return;

      if (handleEmployee1Routes(routeCtx, req, res, pathname)) return;

// Channels stubs
// Channels stubs
      if (await handleChannelRoute(req, res, pathname)) return;

// Multi-Agent (Pi-Multi-Agent SDK)
      if (await handleMultiAgentRoutes(req, res, pathname)) return;

// Stub: /api/stt
      if (pathname === '/api/stt') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: '' }));
        return;
      }

      // --- File system endpoints (/api/fs/*) ---
      if (pathname.startsWith('/api/fs/')) {
        handleFsEndpoint(req, res, pathname);
        return;
      }

      // --- Shell endpoints (/api/shell/*) ---
      if (pathname.startsWith('/api/shell/')) {
        handleShellEndpoint(req, res, pathname);
        return;
      }

      // --- Skills endpoints (/api/skills/*) ---
      if (pathname.startsWith('/api/skills/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (req.method === 'GET') {
          res.end(JSON.stringify({ success: true, data: [] }));
        } else {
          res.end(JSON.stringify({ success: true, data: null }));
        }
        return;
      }

      // 404 for everything else
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Not found' }));
    } catch (err) {
      console.error('[Employee1Server] request error:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Internal server error' }));
    }
  });

  const wss = setupWebSocketServer({ server, agentService, userStore: _userStore, wssClients, wsStates });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      e1Global().__e1StartTime = Date.now();
      e1Global().__e1Port = port;
      console.log(`[Employee1Server] HTTP+WebSocket server listening on port ${port}`);
      // Start built-in WeChat bridge (same design as DeepSeek-GUI)
      ensureWeixinBridge().catch((err: Error) =>
        console.warn('[Employee1Server] WeChat bridge start failed:', errMsg(err))
      );
      // Set message handler — forward WeChat inbound messages to Pi SDK Agent
      setWechatMessageHandler(async (text: string, fromUserId: string) => {
        try {
          // Auto-initialize Pi SDK session if not yet ready (e.g. no UI chat yet)
          const state = agentService.getState();
          if (!state.model) {
            console.log('[WeChat] Auto-initializing Pi SDK Agent...');
            const { ProviderPool } = await import('./provider-pool');
            const pool = await ProviderPool.getInstance();
            const model = pool.getCurrentModel();
            await agentService.initialize({ model });
            console.log('[WeChat] Pi SDK Agent initialized, model:', model);
          }
          console.log('[WeChat] Sending to Pi SDK:', text.slice(0, 50));
          // Per-conversation isolated, bounded session (see channelReply
          // below) so each user's chat never accumulates into a shared
          // unbounded context and cross-platform ids never collide.
          const reply = await channelReply(agentService, text, fromUserId, fromUserId, 'weixin');
          console.log('[WeChat] Pi SDK reply:', reply ? reply.slice(0, 50) + '...' : '(empty)');
          return reply || '已收到，正在处理中（模型未返回可见回复）。';
        } catch (err) {
          console.error('[WeChat] Pi SDK error:', err);
          return '抱歉，处理遇到问题（模型未返回回复）。请稍后重试。';
        }
      });
      // Wire the same Pi SDK routing onto the plugin channels (Telegram,
      // Lark, WeCom) — same auto-init + prompt + reply pattern as WeChat.
      // Session isolation is keyed by platform:chatId (one session per
      // conversation — a group shares one context, cross-platform ids never
      // collide). fromUserId is kept for logging/audit.
      initChannelMessageHandlers(async (text: string, fromUserId: string, chatId: string, platform: string) => {
        try {
          const state = agentService.getState();
          if (!state.model) {
            console.log('[Channels] Auto-initializing Pi SDK Agent...');
            const { ProviderPool } = await import('./provider-pool');
            const pool = await ProviderPool.getInstance();
            const model = pool.getCurrentModel();
            await agentService.initialize({ model });
          }
          const reply = await channelReply(agentService, text, fromUserId, chatId, platform);
          return reply || '已收到，正在处理中（模型未返回可见回复）。';
        } catch (err) {
          console.error('[Channels] Pi SDK error:', err);
          return '抱歉，处理遇到问题（模型未返回回复）。请稍后重试。';
        }
      });
      resolve({
        port,
        close: async () => {
          // 0. Stop WeChat bridge (release port + abort monitors)
          stopWeixinBridge();
          // 1. Close WebSockets first
          for (const ws of wssClients) {
            ws.close();
          }
          // 2. Cleanup agent event subscriptions if any
          // (agent events forwarded via wsBroadcast, no direct subscription to clean)
          wss.close();
          await new Promise<void>((res) => server.close(() => res()));
        },
      });
    });
  });
}