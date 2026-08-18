import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import type http from 'http';
import type { RouteCtx } from './registry';
import { registerHandler } from './registry';
import type { IMcpServer } from './types';
import { MAX_BODY_SIZE } from '../utils';

/** Scan common MCP config locations for auto-discovery. */
function scanMcpConfigs(): Array<{ name: string; command: string; args: string[]; env?: Record<string, string> }> {
  const results: Array<{ name: string; command: string; args: string[]; env?: Record<string, string> }> = [];
  const homeDir = os.homedir();
  const configPaths = [
    path.join(homeDir, '.config', 'claude', 'mcp_settings.json'),
    path.join(homeDir, '.config', 'Code', 'User', 'globalStorage', 'rooveterinaryinc.roo-cline', 'settings', 'mcp_settings.json'),
    path.join(homeDir, '.vscode', 'mcp.json'),
    path.join(process.cwd(), '.mcp.json'),
  ];
  for (const configPath of configPaths) {
    try {
      if (!fs.existsSync(configPath)) continue;
      const raw = fs.readFileSync(configPath, 'utf-8');
      const config = JSON.parse(raw);
      // Claude Desktop format: { mcpServers: { name: { command, args, env } } }
      const servers = config.mcpServers || config;
      for (const [name, srv] of Object.entries(servers)) {
        const server = srv as any;
        if (server && server.command) {
          results.push({
            name,
            command: server.command,
            args: server.args || [],
            env: server.env || undefined,
          });
        }
      }
      console.log(`[MCP] Scanned ${configPath}: found ${Object.keys(servers).length} servers`);
    } catch (e) {
      console.warn(`[MCP] Failed to scan ${configPath}:`, e);
    }
  }
  return results;
}

registerHandler((ctx: RouteCtx, req, res, pathname, url): boolean => {
  const { mcpServers, requireAuth, generateId, saveMcpServers } = ctx;
// GET /api/mcp/servers
      if (req.method === 'GET' && pathname === '/api/mcp/servers') {
        const servers = Array.from(mcpServers.values());
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: servers }));
        return true;
      }

      // POST /api/mcp/servers/import — Batch import servers (backend migration
      // bootstrap imports default + builtin image-gen MCP servers).
      if (req.method === 'POST' && pathname === '/api/mcp/servers/import') {
        let body = '';
        req.on('data', (chunk: Buffer) => {
          body += chunk;
          if (Buffer.byteLength(body, 'utf-8') > MAX_BODY_SIZE) {
            req.destroy();
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Request body too large' }));
          }
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body) as { servers?: Array<Partial<IMcpServer> & { name: string }> };
            const servers = Array.isArray(parsed?.servers) ? parsed.servers : [];
            const imported: IMcpServer[] = [];
            for (const srv of servers) {
              if (!srv.name || !srv.transport) continue;
              const exists = [...mcpServers.values()].some((s) => s.name === srv.name);
              if (exists) continue;
              const id = generateId();
              const server: IMcpServer = {
                id,
                name: srv.name,
                description: srv.description ?? '',
                transport: srv.transport as IMcpServer['transport'],
                original_json: srv.original_json ?? undefined,
                builtin: srv.builtin ?? false,
                enabled: srv.enabled ?? true,
                created_at: Date.now(),
                updated_at: Date.now(),
              };
              mcpServers.set(id, server);
              imported.push(server);
            }
            if (imported.length > 0) saveMcpServers();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: imported }));
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid request body' }));
          }
        });
        return true;
      }

      // POST /api/mcp/scan — Auto-discover MCP servers from config files
      if (req.method === 'POST' && pathname === '/api/mcp/scan') {        const discovered = scanMcpConfigs();
        let added = 0;
        for (const srv of discovered) {
          if (![...mcpServers.values()].some((s: any) => s.name === srv.name)) {
            const id = generateId();
            mcpServers.set(id, { id, name: srv.name, transport: { type: 'stdio', command: srv.command, args: srv.args, env: srv.env }, enabled: true, created_at: Date.now(), updated_at: Date.now() });
            added++;
          }
        }
        if (added > 0) saveMcpServers();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { discovered: discovered.length, added, total: mcpServers.size } }));
        return true;
      }

      // POST /api/mcp/sync-to-agents — Sync MCP to Agents
      if (req.method === 'POST' && pathname === '/api/mcp/sync-to-agents') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (Buffer.byteLength(body, 'utf-8') > MAX_BODY_SIZE) {
            req.destroy();
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Request body too large' }));
            return true;
          }
        });
        req.on('end', () => {
          try {
            JSON.parse(body);
          } catch {
            /* ignore body parse errors */
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: null }));
        });
        return true;
      }

      // POST /api/mcp/remove-from-agents — Remove MCP from Agents
      if (req.method === 'POST' && pathname === '/api/mcp/remove-from-agents') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (Buffer.byteLength(body, 'utf-8') > MAX_BODY_SIZE) {
            req.destroy();
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Request body too large' }));
            return true;
          }
        });
        req.on('end', () => {
          try {
            JSON.parse(body);
          } catch {
            /* ignore body parse errors */
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, data: null }));
        });
        return true;
      }

// POST /api/webui/reset-password — Generate Initial Password
      if (req.method === 'POST' && pathname === '/api/webui/reset-password') {
        const user = requireAuth(req, res);
        if (!user) return true;
        const pwd = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
        (globalThis as { __webuiPassword?: string }).__webuiPassword = pwd;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { new_password: pwd }, new_password: pwd }));
        return true;
      }

        return false;
});
