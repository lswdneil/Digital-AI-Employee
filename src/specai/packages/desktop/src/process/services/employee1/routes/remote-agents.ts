/**
 * Remote agents CRUD routes.
 */
import type http from 'http';
import { collectBody } from '../utils';

export interface RemoteAgentCtx {
  remoteAgents: Map<string, any>;
  requireAuth: (req: http.IncomingMessage, res: http.ServerResponse) => any;
  generateId: () => string;
  saveRemoteAgents: () => void;
}

export function handleRemoteAgentRoutes(
  req: http.IncomingMessage, res: http.ServerResponse,
  pathname: string, ctx: RemoteAgentCtx
): boolean {
  const { remoteAgents, requireAuth, generateId, saveRemoteAgents } = ctx;

  // GET /api/remote-agents
  if (req.method === 'GET' && pathname === '/api/remote-agents') {
    const user = requireAuth(req, res);
    if (!user) return true;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: Array.from(remoteAgents.values()) }));
    return true;
  }

  // POST /api/remote-agents
  if (req.method === 'POST' && pathname === '/api/remote-agents') {
    const user = requireAuth(req, res);
    if (!user) return true;
    collectBody(req, res, (body: string) => {
      try {
        const data = JSON.parse(body);
        const agent = { id: generateId(), name: data.name || '', url: data.url || '', token: data.token, enabled: true, agent_type: 'remote', agent_source: 'custom', ...data };
        remoteAgents.set(agent.id, agent);
        saveRemoteAgents();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: agent }));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
      }
    });
    return true;
  }

  // GET /api/remote-agents/:id
  const getMatch = pathname.match(/^\/api\/remote-agents\/([^/]+)$/);
  if (req.method === 'GET' && getMatch) {
    const agent = remoteAgents.get(getMatch[1]);
    if (!agent) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: agent }));
    return true;
  }

  // PUT /api/remote-agents/:id
  if (req.method === 'PUT' && getMatch) {
    const user = requireAuth(req, res);
    if (!user) return true;
    const existing = remoteAgents.get(getMatch[1]);
    if (!existing) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    collectBody(req, res, (body: string) => {
      try {
        const updates = JSON.parse(body);
        const updated = { ...existing, ...updates, updated_at: new Date().toISOString() };
        remoteAgents.set(getMatch[1], updated);
        saveRemoteAgents();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: updated }));
      } catch { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Invalid JSON' })); }
    });
    return true;
  }

  // DELETE /api/remote-agents/:id
  if (req.method === 'DELETE' && getMatch) {
    if (!remoteAgents.has(getMatch[1])) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    remoteAgents.delete(getMatch[1]);
    saveRemoteAgents();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: { deleted: true } }));
    return true;
  }

  // POST /api/remote-agents/:id/handshake
  const handshakeMatch = pathname.match(/^\/api\/remote-agents\/([^/]+)\/handshake$/);
  if (req.method === 'POST' && handshakeMatch) {
    if (!remoteAgents.has(handshakeMatch[1])) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: { handshake: true } }));
    return true;
  }

  return false;
}
