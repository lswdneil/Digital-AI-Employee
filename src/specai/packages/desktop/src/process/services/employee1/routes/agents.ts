import { collectBody } from '../utils';
import type http from 'http';
import type { RouteCtx } from './registry';
import { registerHandler } from './registry';
import type { ICustomAgent } from './types';
import { probeCliOnPath, smokeTestCli } from './services';

registerHandler((ctx: RouteCtx, req, res, pathname, url): boolean => {
  const { agentService, customAgents, providers, requireAuth, generateId, saveCustomAgents } = ctx;
// POST /api/agents/refresh — Re-scan PATH for newly installed CLI agents
      if (req.method === 'POST' && pathname === '/api/agents/refresh') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { refreshed: true } }));
        return true;
      }

      // GET /api/agents — Detect locally installed CLI agents + Employee #1 + custom agents
      if (req.method === 'GET' && pathname === '/api/agents') {
        // Check if any provider has an API key configured — determines availability
        const hasApiKeys = Array.from(providers.values()).some(p => p.api_key && p.api_key.length > 0);
        const agents: Array<{
          id: string; name: string; name_i18n?: Record<string, string>;
          backend: string; agent_type: string; agent_source: string;
          enabled: boolean; available: boolean; description: string; team_capable: boolean;
          command?: string; args?: string[];
        }> = [{
          id: 'employee1',
          name: 'Employee #1',
          name_i18n: { 'zh-CN': '员工一号' },
          backend: 'employee1',
          agent_type: 'employee1',
          agent_source: 'internal',
          enabled: true,
          available: hasApiKeys,  // true only if at least one API key is configured
          description: hasApiKeys
            ? '1号员工 — In-process AI Agent with Pi SDK'
            : '请先在 设置 → 模型 中配置 API Key',
          team_capable: true,
        }];
        // Detect locally installed CLI agents by probing PATH (async + parallel
        // so a slow `where`/`which` cannot block the main-process event loop —
        // the old per-CLI execSync could freeze the app for seconds on slow
        // PATH entries, same hang class as the secure-storage sendSync fix).
        const cliAgents = [
          { id: 'claude', name: 'Claude', backend: 'claude', agent_type: 'acp', cmd: 'claude', args: [] as string[], desc: 'Anthropic Claude Code CLI' },
          { id: 'codex', name: 'Codex CLI', backend: 'codex', agent_type: 'acp', cmd: 'codex', args: [] as string[], desc: 'OpenAI Codex CLI' },
          { id: 'openclaw', name: 'OpenClaw', backend: 'openclaw-gateway', agent_type: 'openclaw-gateway', cmd: 'openclaw', args: [] as string[], desc: 'OpenClaw Gateway' },
          { id: 'nanobot', name: 'Nanobot', backend: 'nanobot', agent_type: 'nanobot', cmd: 'nanobot', args: [] as string[], desc: 'Nanobot' },
          { id: 'hermes', name: 'Hermes', backend: 'hermes', agent_type: 'acp', cmd: 'hermes', args: [] as string[], desc: 'Hermes Agent CLI' },
          { id: 'opencode', name: 'OpenCode', backend: 'opencode', agent_type: 'acp', cmd: 'opencode', args: [] as string[], desc: 'OpenCode CLI' },
          { id: 'deepseek', name: 'DeepSeek', backend: 'deepseek', agent_type: 'acp', cmd: 'deepseek', args: [] as string[], desc: 'DeepSeek TUI' },
          { id: 'oh-my-pi', name: 'Oh My Pi', backend: 'oh-my-pi', agent_type: 'acp', cmd: 'omp', args: [] as string[], desc: 'Oh My Pi CLI' },
          { id: 'pi', name: 'Pi', backend: 'pi', agent_type: 'acp', cmd: 'pi', args: [], desc: 'Pi Coding Agent' },
        ];
        void (async () => {
          const availableMap = new Map<string, boolean>();
          await Promise.all(cliAgents.map(async (cli) => {
            // Existence on PATH AND actually launches (smoke `--version`).
            // A broken install that `where` finds but that crashes on launch
            // (e.g. nanobot's typer/zipapp failure) must not be offered.
            const onPath = await probeCliOnPath(cli.cmd);
            const launches = onPath ? await smokeTestCli(cli.cmd) : false;
            availableMap.set(cli.id, launches);
          }));
          const customList = Array.from(customAgents.values());
          const full = [
            ...agents,
            ...cliAgents.map((cli) => {
              const available = availableMap.get(cli.id) ?? false;
              return {
                id: cli.id,
                name: cli.name,
                backend: cli.backend,
                agent_type: cli.agent_type,
                agent_source: 'builtin',
                enabled: true,
                available,
                description: cli.desc,
                command: cli.cmd,
                args: cli.args,
                // Available CLI agents with MCP support can participate in teams
                team_capable: available,
              };
            }),
            ...customList,
          ];
          if (!res.headersSent) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: full }));
          }
        })();
        return true;
      }

      // POST /api/agents/custom/try-connect — Test Connection
      if (req.method === 'POST' && pathname === '/api/agents/custom/try-connect') {
        const user = requireAuth(req, res);
        if (!user) return true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { step: 'success' } }));
        return true;
      }

      // POST /api/agents/custom — Create Custom Agent
      if (req.method === 'POST' && pathname === '/api/agents/custom') {
        const user = requireAuth(req, res);
        if (!user) return true;
        collectBody(req, res, (body) => {
        try {
        const data = JSON.parse(body);
            const agent: ICustomAgent = {
              id: generateId(),
              name: data.name || '',
              command: data.command || '',
              icon: data.icon,
              args: data.args,
              env: data.env,
              advanced: data.advanced,
              enabled: true,
              available: false,
              agent_type: 'acp',
              agent_source: 'custom',
              backend: '',
              team_capable: data.team_capable,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            customAgents.set(agent.id, agent);
            saveCustomAgents();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: agent }));
          } catch (e) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
          }
        });
        return true;
      }

      // PUT /api/agents/custom/:id — Update Custom Agent
      const customAgentPutMatch = pathname.match(/^\/api\/agents\/custom\/([^/]+)$/);
      if (req.method === 'PUT' && customAgentPutMatch) {
        const agentId = customAgentPutMatch[1];
        const existing = customAgents.get(agentId);
        if (!existing) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Not found' }));
          return true;
        }
        collectBody(req, res, (body) => {
        try {
        const updates = JSON.parse(body);
            const updated = { ...existing, ...updates, updated_at: new Date().toISOString() };
            customAgents.set(agentId, updated);
            saveCustomAgents();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: updated }));
          } catch (e) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
          }
        });
        return true;
      }

      // DELETE /api/agents/custom/:id — Delete Custom Agent
      const customAgentDeleteMatch = pathname.match(/^\/api\/agents\/custom\/([^/]+)$/);
      if (req.method === 'DELETE' && customAgentDeleteMatch) {
        const agentId = customAgentDeleteMatch[1];
        if (!customAgents.has(agentId)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Not found' }));
          return true;
        }
        customAgents.delete(agentId);
        saveCustomAgents();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { deleted: true } }));
        return true;
      }

      // POST /api/agents/refresh — Refresh Custom Agents
      if (req.method === 'POST' && pathname === '/api/agents/refresh') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: null }));
        return true;
      }

      // PATCH /api/agents/:id/enabled — Set Agent Enabled
      const agentEnabledMatch = pathname.match(/^\/api\/agents\/([^/]+)\/enabled$/);
      if (req.method === 'PATCH' && agentEnabledMatch) {
        const agentId = agentEnabledMatch[1];
        const existing = customAgents.get(agentId);
        if (!existing) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Not found' }));
          return true;
        }
        collectBody(req, res, (body) => {
        try {
        const { enabled } = JSON.parse(body);
            const updated = { ...existing, enabled, updated_at: new Date().toISOString() };
            customAgents.set(agentId, updated);
            saveCustomAgents();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: updated }));
          } catch (e) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
          }
        });
        return true;
      }

      // POST /api/agents/health-check — Health Check
      if (req.method === 'POST' && pathname === '/api/agents/health-check') {
        const hasApiKeys = Array.from(providers.values()).some(p => p.api_key && p.api_key.length > 0);
        const status = hasApiKeys ? 'healthy' : 'unhealthy';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          data: {
            available: hasApiKeys,
            latency: 0,
            status,
            message: hasApiKeys ? 'Agent ready' : 'No API keys configured',
          },
        }));
        return true;
      }

        return false;
});
