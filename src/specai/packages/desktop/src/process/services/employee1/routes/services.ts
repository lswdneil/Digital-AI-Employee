/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Standalone service functions extracted from server.ts.
 */

import type * as http from 'http';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { exec } from 'child_process';
import { getDataPath } from '@process/utils/utils';
import { detectProviderFromUrl } from './detect-provider';

/**
 * Allowed root directories for file system operations.
 * Paths outside these roots are rejected to prevent directory traversal.
 */
function getAllowedFsRoots(): string[] {
  const roots: string[] = [
    process.cwd(),
    os.homedir(),
    os.tmpdir(),
  ];
  try { roots.push(getDataPath()); } catch { /* ignore */ }
  return roots.map((r) => path.resolve(r));
}

/** Check if a resolved file path is within allowed directories. */
function isSafeFsPath(filePath: string): boolean {
  const resolved = path.resolve(filePath);
  return getAllowedFsRoots().some((root) => resolved.startsWith(root));
}

// ---------------------------------------------------------------------------
// Logo service
// ---------------------------------------------------------------------------

function findLogosDir(): string {
  const resPath: string | undefined = (process as any).resourcesPath;
  // Logos are also bundled as extraResource by electron-builder (resources/logos/)
  // and copied to out/main/static/images/ by viteStaticCopy.
  const cwd = process.cwd();
  const candidates: string[] = [
    // Production: extraResource → outside ASAR at resources/logos/
    ...(resPath ? [path.resolve(resPath, 'logos')] : []),
    // Production: standalone — cwd/resources/logos/
    path.resolve(cwd, 'resources', 'logos'),
    // Production: ASAR — viteStaticCopy → out/main/static/images/
    path.resolve(__dirname, '..', '..', 'static', 'images'),
    path.resolve(__dirname, '..', '..', '..', 'static', 'images'),
    path.resolve(__dirname, '..', 'static', 'images'),
    ...(resPath ? [
      path.resolve(resPath, 'app.asar', 'static', 'images'),
      path.resolve(resPath, 'static', 'images'),
    ] : []),
    // Development
    path.resolve(cwd, 'packages/desktop/src/renderer/assets/logos'),
    path.resolve(__dirname, '../../src/renderer/assets/logos'),
    path.resolve(__dirname, '../../../src/renderer/assets/logos'),
    path.resolve(cwd, 'src/renderer/assets/logos'),
    path.resolve(cwd, 'resources'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  try {
    const dataPath = getDataPath();
    const dataLogoPath = path.join(dataPath, 'logos');
    if (!fs.existsSync(dataLogoPath)) fs.mkdirSync(dataLogoPath, { recursive: true });
    return dataLogoPath;
  } catch {
    return candidates[0];
  }
}

const LOGOS_DIR = findLogosDir();

const LOGO_CDN_SOURCES = [
  { name: 'simpleicons', url: (p: string) => `https://cdn.simpleicons.org/${encodeURIComponent(p)}` },
];

export async function serveLogo(
  req: http.IncomingMessage, res: http.ServerResponse,
  requestPath: string, providerName: string
): Promise<void> {
  const filePath = path.resolve(LOGOS_DIR, requestPath);
  const normalized = path.resolve(filePath);
  if (!normalized.startsWith(LOGOS_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Forbidden'); return;
  }
  if (fs.existsSync(normalized)) {
    const ext = path.extname(filePath).toLowerCase();
    const mime: Record<string, string> = {
      '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
    };
    res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream', 'Cache-Control': 'public, max-age=3600' });
    res.end(fs.readFileSync(filePath));
    return;
  }
  const ext = path.extname(requestPath).toLowerCase() || '.svg';
  for (const source of LOGO_CDN_SOURCES) {
    try {
      const cdnUrl = source.url(providerName);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(cdnUrl, { signal: controller.signal });
      clearTimeout(timeout);
      if (response.ok) {
        const buffer = Buffer.from(await response.arrayBuffer());
        try {
          const dir = path.dirname(normalized);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(normalized, buffer);
        } catch { /* cache best-effort */ }
        res.writeHead(200, { 'Content-Type': ext === '.svg' ? 'image/svg+xml' : 'image/png', 'Cache-Control': 'public, max-age=86400' });
        res.end(buffer);
        return;
      }
    } catch { /* CDN unavailable */ }
  }
  const firstChar = providerName ? providerName.charAt(0).toUpperCase() : '?';
  const safeChar = firstChar.replace(/[<>&'"]/g, '');
  const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#6b7280"><rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="#6b7280" stroke-width="1.5"/><text x="12" y="16" text-anchor="middle" font-size="10" fill="#6b7280">${safeChar}</text></svg>`;
  res.writeHead(200, { 'Content-Type': ext === '.svg' ? 'image/svg+xml' : 'image/png', 'Cache-Control': 'public, max-age=3600' });
  res.end(Buffer.from(fallbackSvg));
}

// ---------------------------------------------------------------------------
// File system endpoint handler
// ---------------------------------------------------------------------------

export function handleFsEndpoint(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): void {
  const send = (data: unknown) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data })); };
  const sendErr = (code: number, msg: string) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: msg })); };
  const bodyReader = (cb: (body: string) => void) => {
    let body = ''; req.on('data', (chunk: Buffer) => { body += chunk; if (body.length > 1048576) req.destroy(); }); req.on('end', () => cb(body));
  };

  if (pathname === '/api/fs/dir' && req.method === 'POST') {
    return bodyReader((raw) => {
      try {
        const { dir, root } = JSON.parse(raw);
        const targetDir = dir || root;
        if (!targetDir || !fs.existsSync(targetDir)) return sendErr(404, 'Directory not found');
        if (!isSafeFsPath(targetDir)) return sendErr(403, 'Forbidden: path outside allowed directories');
        const entries = fs.readdirSync(targetDir, { withFileTypes: true }).map((e) => ({
          name: e.name, fullPath: path.join(targetDir, e.name), relativePath: e.name, isDir: e.isDirectory(), isFile: e.isFile(),
        }));
        send(entries);
      } catch { sendErr(400, 'Invalid request'); }
    });
  }

  function safeReadFile(filePath: string): string | null {
    if (!filePath || !fs.existsSync(filePath)) return null;
    if (!isSafeFsPath(filePath)) return null;
    try { return fs.readFileSync(filePath, 'utf-8'); } catch { return null; }
  }

  function safeReadBuffer(filePath: string): Buffer | null {
    if (!filePath || !fs.existsSync(filePath)) return null;
    if (!isSafeFsPath(filePath)) return null;
    try { return fs.readFileSync(filePath); } catch { return null; }
  }

  if (pathname === '/api/fs/read' && req.method === 'POST') {
    return bodyReader((raw) => { try { const { path: filePath } = JSON.parse(raw); const content = safeReadFile(filePath); send(content); } catch { send(null); } });
  }

  if (pathname === '/api/fs/read-buffer' && req.method === 'POST') {
    return bodyReader((raw) => { try { const { path: filePath } = JSON.parse(raw); const buf = safeReadBuffer(filePath); send(buf ? buf.toString('base64') : null); } catch { send(null); } });
  }

  if (pathname === '/api/fs/image-base64' && req.method === 'POST') {
    return bodyReader((raw) => {
      try {
        const { path: filePath } = JSON.parse(raw);
        const buf = safeReadBuffer(filePath);
        if (!buf) return send(null);
        const ext = path.extname(filePath || '').slice(1).toLowerCase();
        const mime: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' };
        send(`data:${mime[ext] || 'application/octet-stream'};base64,${buf.toString('base64')}`);
      } catch { send(null); }
    });
  }

  if (pathname === '/api/fs/fetch-remote-image' && req.method === 'POST') {
    return bodyReader(async (raw) => {
      try {
        const { url } = JSON.parse(raw);
        if (!url) return send('');
        const resp = await fetch(url);
        const buf = Buffer.from(await resp.arrayBuffer());
        send(buf.toString('base64'));
      } catch { send(''); }
    });
  }

  if (pathname === '/api/fs/write' && req.method === 'POST') {
    return bodyReader((raw) => { try { const { path: filePath, data } = JSON.parse(raw); if (!filePath || !isSafeFsPath(filePath)) return send(false); fs.mkdirSync(path.dirname(filePath), { recursive: true }); fs.writeFileSync(filePath, data, 'utf-8'); send(true); } catch { send(false); } });
  }

  if (pathname === '/api/fs/metadata' && req.method === 'POST') {
    return bodyReader((raw) => {
      try { const { path: filePath } = JSON.parse(raw); if (!filePath || !isSafeFsPath(filePath)) return send(null); if (!fs.existsSync(filePath)) return send(null); const stat = fs.statSync(filePath); send({ name: path.basename(filePath), path: filePath, size: stat.size, type: stat.isDirectory() ? 'directory' : 'file', lastModified: stat.mtimeMs, isDirectory: stat.isDirectory() }); } catch { send(null); }
    });
  }

  if (pathname === '/api/fs/temp' && req.method === 'POST') {
    return bodyReader((raw) => { try { const { file_name } = JSON.parse(raw); const tmpFileName = file_name ? file_name.replace(/[^a-zA-Z0-9._-]/g, '') : `tmp-${Date.now()}`; const tmpPath = path.join(os.tmpdir(), tmpFileName); fs.writeFileSync(tmpPath, ''); send(tmpPath); } catch { send(''); } });
  }

  if (pathname === '/api/fs/copy' && req.method === 'POST') {
    return bodyReader((raw) => {
      try {
        const { file_paths, workspace } = JSON.parse(raw);
        const copied: string[] = []; const failed: Array<{ path: string; error: string }> = [];
        for (const fp of file_paths || []) {
          try {
            const dest = workspace ? path.join(workspace, path.basename(fp)) : fp;
            if (!isSafeFsPath(fp) || (workspace && !isSafeFsPath(workspace))) {
              failed.push({ path: fp, error: 'Forbidden: path outside allowed directories' });
              continue;
            }
            fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(fp, dest); copied.push(dest);
          } catch (e) { failed.push({ path: fp, error: (e as Error).message }); }
        }
        send({ copied_files: copied, failed_files: failed.length > 0 ? failed : undefined });
      } catch { send({ copied_files: [], failed_files: [{ path: '', error: 'Invalid request' }] }); }
    });
  }

  if (pathname === '/api/fs/remove' && req.method === 'POST') {
    return bodyReader((raw) => { try { const { path: filePath } = JSON.parse(raw); if (!filePath || !isSafeFsPath(filePath)) return; if (!fs.existsSync(filePath)) return; const stat = fs.statSync(filePath); if (stat.isDirectory()) fs.rmSync(filePath, { recursive: true, force: true }); else fs.unlinkSync(filePath); send(undefined); } catch { send(undefined); } });
  }

  if (pathname === '/api/fs/rename' && req.method === 'POST') {
    return bodyReader((raw) => { try { const { path: filePath, new_name } = JSON.parse(raw); if (!filePath || !new_name || !isSafeFsPath(filePath)) return send({ new_path: '' }); const newPath = path.join(path.dirname(filePath), new_name); if (!isSafeFsPath(newPath)) return send({ new_path: '' }); if (!fs.existsSync(filePath)) return send({ new_path: '' }); fs.renameSync(filePath, newPath); send({ new_path: newPath }); } catch { send({ new_path: '' }); } });
  }

  if (pathname === '/api/fs/zip' && req.method === 'POST') {
    return bodyReader((raw) => { try { send({ ok: true }); } catch { send({ ok: false, error: 'Zip failed' }); } });
  }

  send(null);
}

// ---------------------------------------------------------------------------
// Shell endpoint handler
// ---------------------------------------------------------------------------

export function handleShellEndpoint(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): void {
  const send = (data: unknown) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: true, data })); };
  const bodyReader = (cb: (body: string) => void) => {
    let body = ''; let oversized = false;
    req.on('data', (chunk: Buffer) => { body += chunk; if (body.length > 65536) { oversized = true; req.destroy(); } });
    req.on('end', () => { if (!oversized) cb(body); });
    // req.destroy() (oversized body) or client abort must not leave the handler hanging.
    req.on('error', () => { if (oversized) cb(''); });
    req.on('close', () => { if (oversized) cb(''); });
  };

  if (pathname === '/api/shell/open-file' && req.method === 'POST') {
    return bodyReader((raw) => {
      try { const { file_path } = JSON.parse(raw); if (file_path) execShellCmd(`${process.platform === 'win32' ? 'start ""' : 'open'} "${sanitizePath(file_path)}"`); } catch (e) { console.error('[Shell] open-file error:', e); }
      send(null);
    });
  }

  if (pathname === '/api/shell/show-item-in-folder' && req.method === 'POST') {
    return bodyReader((raw) => {
      try {
        const { file_path } = JSON.parse(raw); if (!file_path) return send(null);
        const safePath = sanitizePath(file_path);
        if (process.platform === 'win32') execShellCmd(`explorer /select,"${safePath}"`);
        else if (process.platform === 'darwin') { const { execFile } = require('child_process'); execFile('open', ['-R', safePath]); }
      } catch (e) { console.error('[Shell] show-item-in-folder error:', e); }
      send(null);
    });
  }

  if (pathname === '/api/shell/open-external' && req.method === 'POST') {
    return bodyReader((raw) => {
      try {
        const { url } = JSON.parse(raw);
        // Windows: `start "" "url"` — the empty quoted title is required, otherwise
        // `start "url"` treats the URL as the new window TITLE and pops a bare cmd
        // window instead of opening the URL in the default browser.
        if (url) { const safeUrl = sanitizeUrl(url); if (safeUrl) execShellCmd(`${process.platform === 'win32' ? 'start ""' : 'open'} "${safeUrl}"`); }
      } catch (e) { console.error('[Shell] open-external error:', e); }
      send(null);
    });
  }

  if (pathname === '/api/shell/check-tool-installed' && req.method === 'POST') {
    return bodyReader((raw) => {
      try { const { tool } = JSON.parse(raw); if (!tool) return send(false); if (!/^[\w.\-/]+$/.test(tool)) return send(false); execShellCmd(`${process.platform === 'win32' ? 'where' : 'which'} "${tool}"`); send(true); } catch { send(false); }
    });
  }

  if (pathname === '/api/shell/open-folder-with' && req.method === 'POST') {
    return bodyReader((raw) => {
      try {
        const { folder_path, app } = JSON.parse(raw);
        if (folder_path && app) { const { spawn } = require('child_process'); spawn(sanitizePath(app), [sanitizePath(folder_path)], { stdio: 'ignore', detached: true }).unref(); }
      } catch (e) { console.error('[Shell] open-folder-with error:', e); }
      send(null);
    });
  }

  send(null);
}

// ---------------------------------------------------------------------------
// Provider env injection
// ---------------------------------------------------------------------------

const PROVIDER_ENV_MAP: Record<string, string[]> = {
  openai: ['OPENAI_API_KEY'], anthropic: ['ANTHROPIC_API_KEY', 'ANTHROPIC_OAUTH_TOKEN'],
  deepseek: ['DEEPSEEK_API_KEY'], google: ['GEMINI_API_KEY'], groq: ['GROQ_API_KEY'],
  cerebras: ['CEREBRAS_API_KEY'], xai: ['XAI_API_KEY'], openrouter: ['OPENROUTER_API_KEY'],
  mistral: ['MISTRAL_API_KEY'], minimax: ['MINIMAX_API_KEY'], huggingface: ['HF_TOKEN'],
  fireworks: ['FIREWORKS_API_KEY'], together: ['TOGETHER_API_KEY'], opencode: ['OPENCODE_API_KEY'],
  'kimi-coding': ['KIMI_API_KEY'], bedrock: ['BEDROCK_AWS_ACCESS_KEY_ID', 'BEDROCK_AWS_SECRET_ACCESS_KEY'],
  'azure-openai': ['AZURE_OPENAI_API_KEY'],
  perplexity: ['PERPLEXITY_API_KEY'],
  zai: ['ZAI_API_KEY'], moonshotai: ['MOONSHOT_API_KEY'],
  'moonshot-ai': ['MOONSHOT_AI_API_KEY'],
  'minimax-cn': ['MINIMAX_CN_API_KEY'],
  'moonshotai-cn': ['MOONSHOT_CN_API_KEY'], xiaomi: ['XIAOMI_API_KEY'],
};

/** Providers that need no API key injection (local/self-hosted). */
const PROVIDERS_WITHOUT_API_KEYS = new Set(['custom', 'lmstudio', 'ollama', 'vllm', 'llamacpp']);

/**
 * Inject a provider API key into the environment so the Pi SDK can resolve it
 * via its standard env var (e.g. DEEPSEEK_API_KEY).
 *
 * When the platform is 'custom' / unknown (user saved e.g. DeepSeek under the
 * Custom option), the real provider is inferred from the base URL first, so
 * the correct env var still gets set — otherwise the Pi SDK reports
 * "No API key found for <provider>" on fresh machines that have no shell env.
 */
export function injectProviderEnv(platform: string, apiKey: string, baseUrl?: string): void {
  if (!platform || !platform.trim()) return;
  const normalized = platform.toLowerCase().trim();
  // Skip no-key providers (Ollama, LM Studio)
  if (PROVIDERS_WITHOUT_API_KEYS.has(normalized)) return;
  let envVars = PROVIDER_ENV_MAP[normalized];
  if (!envVars && baseUrl) {
    const detected = detectProviderFromUrl(baseUrl);
    if (detected && PROVIDER_ENV_MAP[detected]) {
      envVars = PROVIDER_ENV_MAP[detected];
    }
  }
  if (envVars) {
    for (const envVar of envVars) { if (!process.env[envVar]) { process.env[envVar] = apiKey; } }
    return;
  }
  for (const [key, vars] of Object.entries(PROVIDER_ENV_MAP)) {
    if (normalized.startsWith(key)) {
      for (const envVar of vars) { if (!process.env[envVar]) { process.env[envVar] = apiKey; } }
      return;
    }
  }
  const fallbackVar = `${normalized.toUpperCase()}_API_KEY`;
  if (!process.env[fallbackVar]) process.env[fallbackVar] = apiKey;
}

// ---------------------------------------------------------------------------
// Security helpers
// ---------------------------------------------------------------------------

export function sanitizePath(input: string): string {
  // eslint-disable-next-line no-control-regex -- intentionally strips control chars
  return input.replace(/[\x00-\x1f"'|;&$`(){}]/g, '').trim();
}

export function sanitizeUrl(input: string): string | null {
  // eslint-disable-next-line no-control-regex -- intentionally strips control chars
  const sanitized = input.replace(/[\x00-\x1f"'|;&$`(){}<>]/g, '').trim();
  if (sanitized.startsWith('http://') || sanitized.startsWith('https://')) return sanitized;
  return null;
}

export function execShellCmd(cmd: string): void {
  try { exec(cmd, { windowsHide: true, timeout: 10000 }, () => {}); } catch (e) { console.warn('[Shell] exec failed:', e); }
}

// ---------------------------------------------------------------------------
// CLI detection
// ---------------------------------------------------------------------------

/**
 * Probe whether a CLI is on PATH — async so a slow `where`/`which` cannot
 * block the main-process event loop. Previously execSync ran synchronously
 * per CLI; with several CLIs probed per request (and a 3s timeout each) the
 * whole app could freeze for seconds on slow PATH entries (network drives).
 */
export async function probeCliOnPath(cmd: string): Promise<boolean> {
  try {
    const { execFile } = await import('child_process');
    const probeCmd = process.platform === 'win32' ? 'where' : 'which';
    return await new Promise<boolean>((resolve) => {
      execFile(probeCmd, [cmd], { timeout: 3000 }, (error) => {
        resolve(!error);
      });
    });
  } catch { return false; }
}

/**
 * Smoke-test that a CLI is not only on PATH but actually launches and exits.
 * Some broken installs (e.g. a Python zipapp with an incompatible typer) are
 * found by `where` yet crash on any invocation — reporting them as available
 * sends users into a guaranteed failure. Runs `cmd --version` with a short
 * timeout; any nonzero exit / timeout / spawn error marks it unavailable.
 *
 * Uses spawn (not execFile): on Windows npm-installed CLIs are `.cmd` shims
 * that execFile cannot execute directly, while spawn resolves them via PATH.
 */
export async function smokeTestCli(cmd: string): Promise<boolean> {
  try {
    const { spawn } = await import('child_process');
    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };
      let proc: ReturnType<typeof spawn>;
      try {
        proc = spawn(cmd, ['--version'], {
          stdio: 'ignore',
          // npm-installed CLIs are `.cmd` shims on Windows that a bare spawn
          // cannot resolve (ENOENT); shell:true lets cmd.exe resolve them.
          // `cmd` here is always a fixed agent name from the CLI_AGENTS
          // allowlist, never user input, so there is no injection surface.
          shell: process.platform === 'win32',
          windowsHide: true,
        });
      } catch {
        done(false);
        return;
      }
      const timer = setTimeout(() => {
        try { proc.kill('SIGKILL'); } catch { /* already dead */ }
        done(false);
      }, 4000);
      proc.on('error', () => done(false));
      proc.on('close', (code) => done(code === 0));
    });
  } catch { return false; }
}
