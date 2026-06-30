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
import { WebSocketServer, WebSocket } from 'ws';
import { Employee1AgentService } from './agent-service';
import { UserStore } from './auth';
import type { AgentSessionEvent } from '@earendil-works/pi-coding-agent';
import { getDataPath } from '@process/utils/utils';
import { generateId, collectBody, MAX_BODY_SIZE } from './utils';
import { serveLogo, handleFsEndpoint, handleShellEndpoint, injectProviderEnv, sanitizePath, sanitizeUrl, execShellCmd, probeCliOnPath } from './routes/services';
import { discoverModels } from './routes/model-discovery';
import { handleExtensionsRoute, handleHubRoute, handleSkillsRoute, handleMiscStubs, handleWebuiRoutes } from './routes/stubs';
import { handleChannelRoute } from './routes/channels';
import { ensureWeixinBridge, setWechatMessageHandler, stopWeixinBridge } from './channels/weixin-bridge';
import { handleRemoteAgentRoutes } from './routes/remote-agents';
import { handleCronRoutes } from './routes/cron';
import { handleSystemRoutes } from './routes/system';
import { handleMultiAgentRoutes } from './routes/multi-agent';
import { dispatchHandlers } from './routes/registry';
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

/** WebSocket close code: authentication failure. */
const WS_CLOSE_AUTH_FAILED = 4001;

// Server entry point
// ---------------------------------------------------------------------------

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
        if (p.api_key) injectProviderEnv(p.platform || p.type || '', p.api_key);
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
  // Seed dev account — exists on every startup so password reset is one restart away
  try { _userStore.createUser('dev', '123'); } catch { /* best-effort */ }

  /** Extract Bearer token. */
  function extractBearerToken(req: http.IncomingMessage): string | null {
    const auth = req.headers['authorization'] || '';
    const m = auth.match(/^Bearer\s+(.+)$/i);
    return m ? m[1] : null;
  }

  /** Authenticate via Bearer token. */
  function getUserFromRequest(req: http.IncomingMessage): { id: string; username: string } | null {
    const token = extractBearerToken(req);
    if (!token) return null;
    try { return _userStore.authenticateAccessToken(token); }
    catch { return null; }
  }

  function requireAuth(req: http.IncomingMessage, res: http.ServerResponse): { id: string; username: string } | null {
    // Try JWT auth first
    const user = getUserFromRequest(req);
    if (user) return user;

    // Desktop mode (running inside Electron): no token needed.
    // Check if Electron runtime is available.
    const isElectron = typeof process.versions?.electron === 'string';
    if (isElectron) {
      return { id: 'desktop-user', username: 'user' };
    }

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
      const resPath = (process as any).resourcesPath;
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
            const skillCtx = a.enabled_skills.map(s => officecliSkills.get(s)?.context).filter(Boolean).join('\n\n');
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
        if (c.modified_at === undefined || typeof c.modified_at === 'string') {
          c.modified_at = typeof c.created_at === 'number' ? c.created_at : Date.now();
        }
        conversations.set(c.id, c);
      }
    }
  } catch { /* No saved conversations */ }

  function loadProviders(): void {
    try {
      const filePath = path.join(getDataPath(), PROVIDERS_FILE);
      if (fs.existsSync(filePath)) {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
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
      injectProviderEnv(p.platform || p.type, p.api_key);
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
  const wsStates = new Map<WebSocket, { activePromptIds: string[]; subscribedConversations: Set<string> }>();

  // Note: Pi SDK events are forwarded to WebSocket clients via
  // Employee1AgentService.wsBroadcast (set below), not via this subscribe.
  // The frontend listens for 'message.stream' events (wsBroadcast).

  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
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
            const content = fs.readFileSync(resolved);
            const ext = path.extname(resolved).toLowerCase();
            const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };
            res.writeHead(200, { 'Content-Type': mime[ext as keyof typeof mime] || 'application/octet-stream' });
            res.end(content);
            return;
          } catch {
            // fall through to API handler
          }
        }
      }

        // Build route context for extracted handlers
  const routeCtx = {
    agentService, userStore: _userStore, options,
    providers, assistants, customAgents, remoteAgents, mcpServers, cronJobs,
    conversations, latestConversationId, settingsStore,
    requireAuth, getUserFromRequest, generateId, isPathSafe, getDataPath, officecliSkills,
    saveConversations, saveProviders, saveAssistants, saveCustomAgents, saveRemoteAgents, saveCronJobs, saveMcpServers,
    injectProviderEnv, reloadProviderPool,
  };
  if (dispatchHandlers(routeCtx, req, res, pathname, url)) return;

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
        } catch (e: any) {
          clearTimeout(timer);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: e.message || 'Request failed' }));
        }
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: e.message }));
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
            uptime: Date.now() - (globalThis as any).__e1StartTime || 0,
          },
        }));
        return;
      }

// GET / — Control Panel
      if (req.method === 'GET' && (pathname === '/' || pathname === '/control-panel')) {
        try {
          const panelPath = path.resolve(__dirname, '../../renderer/assets/control-panel.html');
          if (fs.existsSync(panelPath)) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(fs.readFileSync(panelPath, 'utf-8'));
            return;
          }
        } catch {
          // Fall through to 404 if file not found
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

      // POST /api/employee1/orchestrate/commit — Commit worktree changes
      if (req.method === 'POST' && pathname === '/api/employee1/orchestrate/commit') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => {
          try {
            const { branch, worktree_path, message } = JSON.parse(body);
            const result = commitWorktreeChanges({ path: worktree_path, branch, agentId: '', agentName: '', createdAt: 0 }, message || '');
            res.writeHead(result.success ? 200 : 500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: result.success, data: result }));
          } catch (err: any) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
          }
        });
        return;
      }

      // POST /api/employee1/orchestrate/merge — Merge worktree branch
      if (req.method === 'POST' && pathname === '/api/employee1/orchestrate/merge') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => {
          try {
            const { branch, worktree_path, target_branch } = JSON.parse(body);
            const repoRoot = path.resolve(worktree_path, '..', '..');
            const result = mergeWorktreeBranch(repoRoot, { path: worktree_path, branch, agentId: '', agentName: '', createdAt: 0 }, target_branch || 'main');
            res.writeHead(result.success ? 200 : 500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: result.success, data: result }));
          } catch (err: any) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
          }
        });
        return;
      }

      // POST /api/employee1/clarify — Ask clarifying questions about a task
      if (req.method === 'POST' && pathname === '/api/employee1/clarify') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', async () => {
          try {
            const { task, context } = JSON.parse(body);
            if (!task) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Missing task' })); return; }

            // Build a clarify prompt
            const clarifyPrompt = context && context.length > 0
              ? `Original request: ${task}\n\nClarifications so far:\n${context.join('\n')}\n\nBased on what we know, what ONE thing do you still need to clarify? Ask a specific, concise question. If all is clear, respond with only: CLARITY_ACHIEVED`
              : `Original request: ${task}\n\nWhat ONE thing do you need to clarify about this request before proceeding? Ask a specific, concise question. If the request is already clear enough, respond with only: CLARITY_ACHIEVED`;

            try {
              const state = agentService.getState();
              if (!state.model) {
                const { ProviderPool } = await import('./provider-pool');
                const pool = new ProviderPool({ autoDetect: true });
                await pool.initialize();
                const model = pool.getCurrentModel();
                await agentService.initialize({ model });
              }
              // Must await abort before calling prompt — Pi SDK throws if
              // prompt() is called while session is still streaming.
              try { await agentService.abort(); } catch { /* ignore */ }
              try {
                await agentService.prompt(clarifyPrompt);
                const msgs = (agentService as any).session?.messages || [];
                let reply = '';
                for (let i = msgs.length - 1; i >= 0; i--) {
                  const m = msgs[i];
                  if (m.role === 'assistant' && m.content) {
                    reply = typeof m.content === 'string' ? m.content :
                      Array.isArray(m.content) ? m.content.filter((c: any) => c?.type === 'text').map((c: any) => c.text).join('').trim() :
                      String(m.content);
                    break;
                  }
                }
                const isClear = /^CLARITY_ACHIEVED/i.test(reply.trim());
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                  success: true,
                  data: {
                    clarity_achieved: isClear,
                    question: isClear ? '' : reply,
                  },
                }));
              } catch (err: any) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
              }
            } catch (err: any) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: err.message }));
            }
          } catch (err: any) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON: ' + err.message }));
          }
        });
        return;
      }

      // POST /api/employee1/quality-check — Review agent output quality
      if (req.method === 'POST' && pathname === '/api/employee1/quality-check') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', async () => {
          try {
            const { conversation_id, task, result } = JSON.parse(body);
            if (!task || !result) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Missing task or result' }));
              return;
            }

            const reviewPrompt = `You are a strict code reviewer. Review the following result against the original task requirements.

TASK:\n${task}\n\nRESULT:\n${result.substring(0, 3000)}\n\nAnalyze for:\n1. Completeness — does it fully satisfy the requirements?\n2. Correctness — are there bugs or errors?\n3. Code quality — is the code well-structured and maintainable?\n4. Security — are there obvious security issues?\n\nRespond with a JSON object:\n{"approved": true/false, "score": 0-100, "issues": ["issue1", "issue2"], "feedback": "summary of what needs improvement"}`;

            try {
              const state = agentService.getState();
              if (!state.model) {
                const { ProviderPool } = await import('./provider-pool');
                const pool = new ProviderPool({ autoDetect: true });
                await pool.initialize();
                const model = pool.getCurrentModel();
                await agentService.initialize({ model });
              }
              // Must await abort before calling prompt
              try { await agentService.abort(); } catch { /* ignore */ }
              try {
                await agentService.prompt(reviewPrompt);
                const msgs = (agentService as any).session?.messages || [];
                let reply = '';
                for (let i = msgs.length - 1; i >= 0; i--) {
                  const m = msgs[i];
                  if (m.role === 'assistant' && m.content) {
                    // content can be string or array of content blocks
                    reply = typeof m.content === 'string' ? m.content :
                      Array.isArray(m.content) ? m.content.filter((c: any) => c?.type === 'text').map((c: any) => c.text).join('').trim() :
                      String(m.content);
                    break;
                  }
                }
                let parsed;
                try {
                  const jsonMatch = reply.match(/\{[\s\S]*\}/);
                  parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
                } catch { parsed = null; }
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                  success: true,
                  data: parsed || {
                    approved: false,
                    score: 0,
                    issues: ['Failed to parse review'],
                    feedback: reply.substring(0, 500),
                  },
                }));
              } catch (err: any) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
              }
            } catch (err: any) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: err.message }));
            }
          } catch (err: any) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON: ' + err.message }));
          }
        });
        return;
      }

      // POST /api/employee1/orchestrate — Multi-agent ACP orchestration
      if (req.method === 'POST' && pathname === '/api/employee1/orchestrate') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', async () => {
          try {
            const parsed = JSON.parse(body);
            if (!parsed.task || !Array.isArray(parsed.agents) || parsed.agents.length === 0) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Missing task or agents[]' }));
              return;
            }
            const repoRoot = parsed.repo_root || process.cwd();
            const results: Array<any> = [];
            for (const agent of parsed.agents) {
              try {
                const convId = generateId();

                // Create git worktree for this agent if git repo
                let worktreePath = '';
                let worktreeBranch = '';
                try {
                  const wt = createAgentWorktree(repoRoot, agent.id, agent.name, parsed.task);
                  if (wt.success && wt.worktree) {
                    worktreePath = wt.worktree.path;
                    worktreeBranch = wt.worktree.branch;
                    saveAgentMeta(wt.worktree);
                  }
                } catch { /* not a git repo or git unavailable — continue without worktree */ }

                // Include worktree path in the task message so the CLI agent
                // knows which directory to work in
                const taskWithContext = worktreePath
                  ? `[WORKTREE: ${worktreePath}]\n[BRANCH: ${worktreeBranch}]\n\n${parsed.task}`
                  : parsed.task;

                const conv: Record<string, any> = {
                  id: convId,
                  name: `Orch: ${agent.name} - ${parsed.task.substring(0, 40)}`,
                  type: 'acp', created_at: Date.now(), modified_at: Date.now(),
                  messages: [], // dispatch will send the message
                  extra: {
                    backend: agent.id,
                    team_orchestration: true,
                    worktree_path: worktreePath || undefined,
                    worktree_branch: worktreeBranch || undefined,
                  },
                };
                conversations.set(convId, conv);

                // Dispatch task to the agent by sending message through proper channel.
                // This triggers WebSocket broadcast which external CLI agents listen on.
                try {
                  const dispatchReq = http.request({
                    hostname: '127.0.0.1',
                    port: (globalThis as any).__e1Port || 0,
                    method: 'POST',
                    path: `/api/conversations/${convId}/messages`,
                    headers: { 'Content-Type': 'application/json' },
                  }, (dispatchRes) => {
                    // Dispatch sent — agent should pick it up
                  });
                  dispatchReq.write(JSON.stringify({
                    content: parsed.task,
                    files: parsed.files || [],
                    extra: {
                      worktree_path: worktreePath || undefined,
                      worktree_branch: worktreeBranch || undefined,
                    },
                  }));
                  dispatchReq.end();
                } catch { /* dispatch best-effort */ }

                results.push({
                  agentId: agent.id,
                  agentName: agent.name,
                  conversationId: convId,
                  worktreePath: worktreePath || undefined,
                  worktreeBranch: worktreeBranch || undefined,
                  status: 'dispatched',
                });
              } catch (err: any) {
                results.push({ agentId: agent.id, agentName: agent.name, conversationId: '', status: 'failed', error: err.message });
              }
            }
            saveConversations();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: { strategy: parsed.strategy || 'parallel', repoRoot, results } }));
          } catch (err: any) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON: ' + err.message }));
          }
        });
        return;
      }

      // Team execution
      if (req.method === 'POST' && pathname === '/api/employee1/team/execute') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (Buffer.byteLength(body, 'utf-8') > MAX_BODY_SIZE) {
            req.destroy();
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Request body too large' }));
            return;
          }
        });
        req.on('end', async () => {
          try {
            const parsed = JSON.parse(body);
            if (!parsed.task || typeof parsed.task !== 'string') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Missing required field: task' }));
              return;
            }
            const result = await agentService.executeTeamTask(parsed.task);
            res.end(JSON.stringify({ success: true, result }));
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: err.message }));
          }
        });
        return;
      }

      // GET /api/employee1/traces — v3.0 Tracing summary
      if (req.method === 'GET' && pathname === '/api/employee1/traces') {
        const summary = agentService.tracer.getSummary();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: summary }));
        return;
      }

      // GET /api/employee1/traces/:id — Get call chain for a specific span
      const traceChainMatch = pathname.match(/^\/api\/employee1\/traces\/([^/]+)$/);
      if (req.method === 'GET' && traceChainMatch) {
        const chain = agentService.tracer.getCallChain(traceChainMatch[1]);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: chain }));
        return;
      }

      // GET /api/employee1/guardrails — v3.0 Guardrail status
      if (req.method === 'GET' && pathname === '/api/employee1/guardrails') {
        const guards = agentService.guardrails.getGuardrails();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: guards }));
        return;
      }

      // PUT /api/employee1/guardrails/:name — Enable/disable a guardrail
      const guardrailToggleMatch = pathname.match(/^\/api\/employee1\/guardrails\/([a-zA-Z0-9_-]+)$/);
      if (req.method === 'PUT' && guardrailToggleMatch) {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => {
          try {
            const { enabled } = JSON.parse(body);
            const success = agentService.guardrails.setEnabled(guardrailToggleMatch[1], enabled);
            res.writeHead(success ? 200 : 404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success, data: { name: guardrailToggleMatch[1], enabled } }));
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
          }
        });
        return;
      }

      // GET /api/employee1/stats — Performance stats + trace summary
      if (req.method === 'GET' && pathname === '/api/employee1/stats') {
        const state = agentService.getState();
        const promptCount = agentService.promptCount ?? 0;
        const totalLatencyMs = agentService.totalLatencyMs ?? 0;
        const totalTokens = agentService.totalTokens ?? 0;
        const errorCount = agentService.errorCount ?? 0;
        const traceSummary = agentService.tracer?.getSummary?.() ?? null;
        const guardrailList = agentService.guardrails?.getGuardrails?.() ?? [];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          data: {
            promptCount,
            totalLatencyMs,
            totalTokens,
            errorCount,
            lastError: agentService.lastError ?? null,
            avgLatencyMs: promptCount > 0 ? Math.round(totalLatencyMs / promptCount) : 0,
            sessionCount: state.savedSessionsCount ?? 0,
            tracing: {
              totalSpans: traceSummary?.totalSpans ?? 0,
              traceErrors: traceSummary?.errorCount ?? 0,
              avgSpanDurationMs: traceSummary?.avgDurationMs ?? 0,
            },
            guardrails: {
              activeCount: guardrailList.filter((g: { enabled: boolean }) => g.enabled).length,
              totalCount: guardrailList.length,
            },
          },
        }));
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
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
          }
        });
        return;
      }

      // Real: /api/fs/list — Flat list of workspace files
      if (pathname === '/api/fs/list' && req.method === 'POST') {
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
            function walk(dir: string, relative: string) {
              let entries: fs.Dirent[];
              try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
              for (const e of entries) {
                if (e.name.startsWith('.')) continue;
                const full = path.join(dir, e.name);
                const rel = relative ? `${relative}/${e.name}` : e.name;
                results.push({ name: e.name, path: full, is_directory: e.isDirectory() });
                if (e.isDirectory()) walk(full, rel);
              }
            }
            if (resolvedRoot && fs.existsSync(resolvedRoot)) walk(resolvedRoot, '');
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: results }));
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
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
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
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
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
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
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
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
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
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
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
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
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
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
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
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
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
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

  // WebSocket server -- validates JWT token from query param or auth message
  const wss = new WebSocketServer({ server, path: '/ws' });

  // Bridge Pi SDK events to WebSocket clients as message.stream
  // so the frontend conversation page can receive LLM responses.
  // Routes by conversation_id: only clients subscribed to that conversation
  // receive the event. If no conversation_id is set, broadcasts to all.
  Employee1AgentService.wsBroadcast = (type: string, payload: unknown) => {
    const msg = JSON.stringify({ name: type, data: payload });
    const convId = (payload as Record<string, unknown>)?.conversation_id as string | undefined;
    for (const client of wssClients) {
      if (client.readyState === WebSocket.OPEN) {
        if (convId) {
          const state = wsStates.get(client);
          if (state && state.subscribedConversations.size > 0 && !state.subscribedConversations.has(convId)) continue;
        }
        try { client.send(msg); } catch { /* ignore */ }
      }
    }
  };
  wss.on('connection', (ws, req) => {
    // Extract JWT token from URL query parameter (sent by browser.ts)
    const parsedUrl = req.url ? new URL(req.url, 'http://localhost') : null;
    const queryToken = parsedUrl?.searchParams.get('token') || '';
    let wsAuthenticated = false;

    if (queryToken) {
      wsAuthenticated = _userStore.authenticateAccessToken(queryToken) !== null;
    }

    // Attach auth info to the WebSocket instance
    const wsExt = ws;
    (wsExt).authenticated = wsAuthenticated;
    (wsExt).authChecked = !!queryToken;

    if (queryToken && !wsAuthenticated) {
      // Token provided but invalid/expired -- send auth-expired and close
      console.log('[Employee1Server] WebSocket rejected: invalid token');
      try {
        ws.send(JSON.stringify({ name: 'auth-expired', data: { reason: 'Invalid or expired token' } }));
      } catch { /* WS closed — ignore send failure */ }
      ws.close(WS_CLOSE_AUTH_FAILED, 'Invalid token');
      return;
    }

    console.log('[Employee1Server] WebSocket client connected' + (wsAuthenticated ? ' (authenticated)' : ' (unauthenticated)'));
    wssClients.add(ws);
    // Per-connection state for prompt response correlation
    wsStates.set(ws, { activePromptIds: [], subscribedConversations: new Set() });
    ws.on('close', () => {
      wssClients.delete(ws);
      wsStates.delete(ws);
      console.log('[Employee1Server] WebSocket client disconnected');
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        // Handle auth message -- client sends JWT after connecting
        if (msg.type === 'auth' && msg.token) {
          const user = _userStore.authenticateAccessToken(msg.token);
          (wsExt).authenticated = user !== null;
          (wsExt).authChecked = true;
          if (user) {
            ws.send(JSON.stringify({ type: 'auth_ok', payload: { user: { id: user.id, username: user.username } } }));
          } else {
            ws.send(JSON.stringify({ name: 'auth-expired', data: { reason: 'Invalid token' } }));
            ws.close(WS_CLOSE_AUTH_FAILED, 'Invalid token');
          }
          return;
        }

        if (msg.type === 'prompt' && msg.payload?.message) {
          // Track prompt ID for response correlation
          const promptId = msg.id || '0';
          const conversationId = msg.payload.conversation_id || msg.payload.conversationId || promptId;
          if (wsStates.has(ws)) {
            const state = wsStates.get(ws)!;
            state.activePromptIds.push(promptId);
            state.subscribedConversations.add(conversationId);
          }
          // Auto-init session if needed, then process prompt
          (async () => {
            try {
              const state = agentService.getState();
              if (!state.model) {
                // Guard: prevent concurrent initialization
                if ((globalThis as any).__e1Initializing) {
                  // Wait for the ongoing initialization to complete
                  // Wrap in try-catch to handle rejection (don't hang forever)
                  try { await (globalThis as any).__e1InitPromise; }
                  catch { /* Previous init failed — fall through to retry */ }
                }
                // Re-check: if not initialized yet (or previous init failed),
                // start a new initialization
                const stateAfterWait = agentService.getState();
                if (!stateAfterWait.model) {
                  (globalThis as any).__e1Initializing = true;
                  try {
                    const initPromise = (async () => {
                      const pool = await ProviderPool.getInstance();
                      const model = pool.getCurrentModel();
                      await agentService.initialize({ model });
                    })();
                    (globalThis as any).__e1InitPromise = initPromise;
                    await initPromise;
                  } finally {
                    (globalThis as any).__e1Initializing = false;
                    (globalThis as any).__e1InitPromise = undefined;
                  }
                }
              }
              // Send ack BEFORE processing
              try { ws.send(JSON.stringify({ type: 'ack', id: promptId, payload: { status: 'processing' } })); } catch { /* WS closed */ }
              // Process prompt
              await agentService.prompt(msg.payload.message);
            } catch (err) {
              console.error('[Employee1Server] Prompt failed:', err);
              try { ws.send(JSON.stringify({ type: 'error', id: promptId, payload: { error: (err as Error).message || 'Unknown error' } })); } catch { /* WS closed */ }
            }
          })()
        } else if (msg.type === 'team' && msg.payload?.task) {
          // Team task via WS
          (async () => {
            try {
              const result = await agentService.executeTeamTask(msg.payload.task);
              try { ws.send(JSON.stringify({ type: 'team_result', id: msg.id || '0', payload: { result } })); } catch { /* WS closed */ }
            } catch (err: any) {
              try { ws.send(JSON.stringify({ type: 'error', id: msg.id || '0', payload: { error: err.message } })); } catch { /* WS closed */ }
            }
          })()
        } else if (msg.type === 'subscribe' && msg.payload?.conversation_id) {
          if (wsStates.has(ws)) {
            wsStates.get(ws)!.subscribedConversations.add(msg.payload.conversation_id);
          }
        } else if (msg.type === 'unsubscribe' && msg.payload?.conversation_id) {
          if (wsStates.has(ws)) {
            wsStates.get(ws)!.subscribedConversations.delete(msg.payload.conversation_id);
          }
        } else if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', id: msg.id || '0', payload: {} }))
        }
      } catch (err) {
        console.warn('[Employee1Server] WS message parse error:', err instanceof SyntaxError ? 'Invalid JSON' : err);
      }
    })
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      (globalThis as any).__e1StartTime = Date.now();
      (globalThis as any).__e1Port = port;
      console.log(`[Employee1Server] HTTP+WebSocket server listening on port ${port}`);
      // Start built-in WeChat bridge (same design as DeepSeek-GUI)
      ensureWeixinBridge().catch((err: Error) =>
        console.warn('[Employee1Server] WeChat bridge start failed:', err.message)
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
          await agentService.prompt(`[来自微信用户 ${fromUserId}] ${text}`);
          const reply = agentService.getLastAssistantResponse();
          console.log('[WeChat] Pi SDK reply:', reply ? reply.slice(0, 50) + '...' : '(empty)');
          return reply || '已收到，处理中...';
        } catch (err) {
          console.error('[WeChat] Pi SDK error:', err);
          return '已收到，处理中...';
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