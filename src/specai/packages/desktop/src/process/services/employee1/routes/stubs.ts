/**
 * Stub route handlers for extensions, hub, channels.
 * These return empty/default responses since the full implementation
 * requires the original aioncore backend which has been replaced.
 */
import type http from 'http';

function json(res: http.ServerResponse, data: unknown, status = 200): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: true, data }));
}

// ---------------------------------------------------------------------------
// Extensions
// ---------------------------------------------------------------------------

export function handleExtensionsRoute(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): boolean {
  // GET /api/extensions — List installed extensions
  if (req.method === 'GET' && pathname === '/api/extensions') { json(res, []); return true; }
  if (req.method === 'GET' && pathname === '/api/extensions/themes') { json(res, []); return true; }
  if (req.method === 'GET' && pathname === '/api/extensions/settings-tabs') { json(res, []); return true; }
  if (req.method === 'POST' && pathname === '/api/extensions/webui') { json(res, null); return true; }
  if (req.method === 'POST' && pathname === '/api/extensions/agent-activity') { json(res, null); return true; }
  if (req.method === 'POST' && pathname === '/api/extensions/enable') { json(res, null); return true; }
  if (req.method === 'POST' && pathname === '/api/extensions/disable') { json(res, null); return true; }
  // For GET requests to unknown extension sub-paths, return empty array
  if (req.method === 'GET' && pathname.startsWith('/api/extensions/')) { json(res, []); return true; }
  if (pathname.startsWith('/api/extensions/')) { json(res, null); return true; }
  return false;
}

// ---------------------------------------------------------------------------
// Hub
// ---------------------------------------------------------------------------

export function handleHubRoute(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): boolean {
  if (req.method === 'GET' && pathname === '/api/hub') { json(res, []); return true; }
  if (req.method === 'GET' && pathname === '/api/hub/plugins') { json(res, []); return true; }
  if (req.method === 'POST' && pathname === '/api/hub/install') { json(res, null); return true; }
  if (req.method === 'POST' && pathname === '/api/hub/uninstall') { json(res, null); return true; }
  if (pathname.startsWith('/api/hub/')) {
    if (req.method === 'GET') json(res, []);
    else json(res, null);
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Channels
// ---------------------------------------------------------------------------

export function handleChannelRoute(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): boolean {
  if (!pathname.startsWith('/api/channel/')) return false;

  if (req.method === 'GET' && pathname === '/api/channel/plugins') { json(res, []); return true; }
  if (req.method === 'GET' && pathname === '/api/channel/pairings') { json(res, []); return true; }
  if (req.method === 'GET' && pathname === '/api/channel/users') { json(res, []); return true; }
  if (req.method === 'GET' && pathname === '/api/channel/sessions') { json(res, []); return true; }
  if (req.method === 'GET' && pathname === '/api/channel/settings') { json(res, {}); return true; }
  if (req.method === 'POST' && pathname === '/api/channel/pair') { json(res, null); return true; }
  if (req.method === 'POST' && pathname === '/api/channel/approve') { json(res, null); return true; }
  if (req.method === 'POST' && pathname === '/api/channel/reject') { json(res, null); return true; }
  if (req.method === 'POST' && pathname === '/api/channel/sync') { json(res, null); return true; }
  json(res, null);
  return true;
}

// ---------------------------------------------------------------------------
// Skills stubs
// ---------------------------------------------------------------------------

export function handleSkillsRoute(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): boolean {
  if (!pathname.startsWith('/api/skills/')) return false;
  if (pathname === '/api/skills/paths' || pathname === '/api/skills/external-paths') { json(res, []); return true; }
  if (req.method === 'GET') json(res, []);
  else json(res, null);
  return true;
}

// ---------------------------------------------------------------------------
// Star Office + STT stubs
// ---------------------------------------------------------------------------

export function handleMiscStubs(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): boolean {
  if (pathname === '/api/star-office/detect') { json(res, { installed: false }); return true; }
  if (pathname === '/api/stt') { json(res, ''); return true; }
  return false;
}

// ---------------------------------------------------------------------------
// WebUI routes
// ---------------------------------------------------------------------------

function webuiBody(req: http.IncomingMessage, cb: (body: string) => void): void {
  let body = '';
  req.on('data', (chunk: Buffer) => { body += chunk; if (body.length > 65536) req.destroy(); });
  req.on('end', () => cb(body));
}

function requireBodyAuth(req: http.IncomingMessage, res: http.ServerResponse, userStore: any): { id: string; username: string } | null {
  const token = extractBearerToken(req);
  if (!token) { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Unauthorized' })); return null; }
  try { return userStore.authenticateAccessToken(token); }
  catch { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Invalid token' })); return null; }
}

function extractBearerToken(req: http.IncomingMessage): string | null {
  const auth = req.headers['authorization'] || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1] : null;
}

// ---------------------------------------------------------------------------
// Teams stub
// ---------------------------------------------------------------------------

export function handleTeamsRoute(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): boolean {
  if (!pathname.startsWith('/api/teams')) return false;
  if (req.method === 'GET') { json(res, []); return true; }
  if (req.method === 'POST') { json(res, { id: 'stub-team', name: 'Stub Team' }); return true; }
  if (req.method === 'DELETE') { json(res, null); return true; }
  json(res, null);
  return true;
}

export function handleWebuiRoutes(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): boolean {
  if (req.method === 'POST' && pathname === '/api/webui/reset-password') {
    const crypto = require('crypto');
    const pwd = crypto.randomBytes(8).toString('hex');
    (globalThis as any).__webuiPassword = pwd;
    json(res, { password: pwd });
    return true;
  }
  return false;
}
