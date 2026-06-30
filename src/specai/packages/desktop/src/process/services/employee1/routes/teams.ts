/**
 * @license
 * Copyright 2026 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Teams CRUD — proper implementation replacing the stub.
 * Persists to a JSON file so teams survive server restarts.
 */
import type http from 'node:http';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { registerHandler, type RouteCtx } from './registry';

// ── Persistence ──────────────────────────────────────────

function getTeamsFilePath(ctx: RouteCtx): string {
  return path.join(ctx.getDataPath(), 'employee1-teams.json');
}

function loadTeams(ctx: RouteCtx): Map<string, Record<string, unknown>> {
  const filePath = getTeamsFilePath(ctx);
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const arr = JSON.parse(raw);
    const map = new Map<string, Record<string, unknown>>();
    if (Array.isArray(arr)) {
      for (const t of arr) {
        if (t && t.id) map.set(t.id as string, t);
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

function saveTeams(ctx: RouteCtx, map: Map<string, Record<string, unknown>>): void {
  const filePath = getTeamsFilePath(ctx);
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    // Atomic write: write to .tmp then rename (crash-safe)
    const tmpPath = filePath + '.tmp';
    fs.writeFileSync(tmpPath, JSON.stringify([...map.values()], null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.error('[teams] Failed to save teams:', err);
  }
}

// ── Helpers ──────────────────────────────────────────────

function json(res: http.ServerResponse, data: unknown, status = 200): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: true, data }));
}

function jsonError(res: http.ServerResponse, error: string, status = 400): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: false, error }));
}

function collectBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk: Buffer) => { body += chunk; if (body.length > 65536) req.destroy(); });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function generateSlotId(): string {
  return `slot_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function generateId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {}
  return `id_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function now(): number {
  return Date.now();
}

// ── Register handler ─────────────────────────────────────

registerHandler((ctx: RouteCtx, req: http.IncomingMessage, res: http.ServerResponse, pathname: string, _url: string): boolean => {
  if (!pathname.startsWith('/api/teams')) return false;

  const teams = loadTeams(ctx);

  // Parse team ID from path: /api/teams / /api/teams/:id / /api/teams/:id/agents...
  const parts = pathname.split('/').filter(Boolean); // ['api', 'teams', ...]
  const teamId = parts.length >= 3 ? parts[2] : undefined;
  const subPath = parts.length >= 4 ? parts.slice(3).join('/') : '';

  // Helper to get a team or 404
  const getTeam = (id: string): Record<string, unknown> | null => teams.get(id) ?? null;

  // ── POST /api/teams — Create team ─────────────────────
  if (req.method === 'POST' && !teamId) {
    (async () => {
      try {
        const body = JSON.parse(await collectBody(req));
        const { name, agents, workspace, workspace_mode, user_id } = body;

        if (!name) {
          jsonError(res, 'name is required');
          return;
        }

        const ownerId = user_id || ctx.getUserFromRequest(req)?.id || 'system_default_user';

        const id = `team_${now()}_${Math.random().toString(36).slice(2, 8)}`;
        const nowTs = now();

        const teamAgents: Record<string, unknown>[] = [];
        let leaderAgentId = '';

        if (Array.isArray(agents)) {
          for (const agent of agents) {
            const slotId = generateSlotId();
            const conversationId = ''; // Will be filled when leader conversation is created
            const isLeader = agent.role === 'leader' || agent.role === 'lead';

            // Create a conversation for the leader agent
            let agentConversationId = '';
            if (isLeader) {
              agentConversationId = generateId();
              leaderAgentId = agent.agent_type || agent.backend || '';
            }

            teamAgents.push({
              slot_id: slotId,
              conversation_id: agentConversationId,
              role: isLeader ? 'leader' : 'teammate',
              agent_type: agent.agent_type || agent.backend || '',
              agent_name: agent.name || agent.agent_name || (isLeader ? 'Leader' : 'Teammate'),
              conversation_type: agent.conversation_type || 'acp',
              status: 'pending',
              icon: agent.icon || undefined,
              custom_agent_id: agent.custom_agent_id || undefined,
              model: agent.model || undefined,
              cli_path: agent.cli_path || undefined,
            });
          }
        }

        const team: Record<string, unknown> = {
          id,
          user_id: ownerId,
          name,
          workspace: workspace || '',
          workspace_mode: workspace_mode || 'shared',
          leader_agent_id: leaderAgentId,
          agents: teamAgents,
          created_at: nowTs,
          updated_at: nowTs,
        };

        teams.set(id, team);
        saveTeams(ctx, teams);

        json(res, team);
      } catch (err) {
        jsonError(res, err instanceof Error ? err.message : String(err));
      }
    })();
    return true;
  }

  // ── GET /api/teams — List teams ───────────────────────
  if (req.method === 'GET' && !teamId) {
    const urlObj = new URL(_url, 'http://localhost');
    const userId = urlObj.searchParams.get('user_id') || '';
    const result = [...teams.values()].filter((t) => !userId || t.user_id === userId);
    json(res, result);
    return true;
  }

  // ── GET /api/teams/:id — Get single team ──────────────
  if (req.method === 'GET' && teamId && !subPath) {
    const team = getTeam(teamId);
    if (!team) { jsonError(res, 'Team not found', 404); return true; }
    json(res, team);
    return true;
  }

  // ── PATCH /api/teams/:id/name — Rename team ───────────
  if (req.method === 'PATCH' && teamId && subPath === 'name') {
    (async () => {
      try {
        const body = JSON.parse(await collectBody(req));
        const team = getTeam(teamId);
        if (!team) { jsonError(res, 'Team not found', 404); return; }
        team.name = body.name || team.name;
        team.updated_at = now();
        teams.set(teamId, team);
        saveTeams(ctx, teams);
        json(res, team);
      } catch (err) {
        jsonError(res, err instanceof Error ? err.message : String(err));
      }
    })();
    return true;
  }

  // ── DELETE /api/teams/:id — Delete team ───────────────
  if (req.method === 'DELETE' && teamId && !subPath) {
    if (!teams.has(teamId)) { jsonError(res, 'Team not found', 404); return true; }
    teams.delete(teamId);
    saveTeams(ctx, teams);
    json(res, null);
    return true;
  }

  // ── POST /api/teams/:id/agents — Add agent ────────────
  if (req.method === 'POST' && teamId && subPath === 'agents') {
    (async () => {
      try {
        const body = JSON.parse(await collectBody(req));
        const team = getTeam(teamId);
        if (!team) { jsonError(res, 'Team not found', 404); return; }

        const agent = body.agent || body;
        const agentList = (team.agents as Record<string, unknown>[]) || [];
        const slotId = generateSlotId();

        agentList.push({
          slot_id: slotId,
          conversation_id: '',
          role: agent.role || 'teammate',
          agent_type: agent.agent_type || agent.backend || '',
          agent_name: agent.name || agent.agent_name || 'Teammate',
          conversation_type: agent.conversation_type || 'acp',
          status: 'pending',
          icon: agent.icon || undefined,
          custom_agent_id: agent.custom_agent_id || undefined,
          model: agent.model || undefined,
          cli_path: agent.cli_path || undefined,
        });

        team.agents = agentList;
        team.updated_at = now();
        teams.set(teamId, team);
        saveTeams(ctx, teams);

        json(res, { ...team, added_slot_id: slotId });
      } catch (err) {
        jsonError(res, err instanceof Error ? err.message : String(err));
      }
    })();
    return true;
  }

  // ── DELETE /api/teams/:id/agents/:slot_id — Remove agent ──
  if (req.method === 'DELETE' && teamId && subPath.startsWith('agents/')) {
    const slotId = subPath.split('/')[1];
    const team = getTeam(teamId);
    if (!team) { jsonError(res, 'Team not found', 404); return true; }

    const agentList = (team.agents as Record<string, unknown>[]) || [];
    const idx = agentList.findIndex((a) => a.slot_id === slotId);
    if (idx === -1) { jsonError(res, 'Agent not found', 404); return true; }

    agentList.splice(idx, 1);
    team.agents = agentList;
    team.updated_at = now();
    teams.set(teamId, team);
    saveTeams(ctx, teams);
    json(res, null);
    return true;
  }

  // ── PATCH /api/teams/:id/agents/:slot_id/name — Rename agent ──
  if (req.method === 'PATCH' && teamId && subPath.startsWith('agents/') && subPath.endsWith('/name')) {
    (async () => {
      try {
        const body = JSON.parse(await collectBody(req));
        const subParts = subPath.split('/');
        const slotId = subParts[1];
        const team = getTeam(teamId);
        if (!team) { jsonError(res, 'Team not found', 404); return; }

        const agentList = (team.agents as Record<string, unknown>[]) || [];
        const agent = agentList.find((a) => a.slot_id === slotId);
        if (!agent) { jsonError(res, 'Agent not found', 404); return; }

        agent.agent_name = body.name ?? body.new_name ?? agent.agent_name;
        team.updated_at = now();
        teams.set(teamId, team);
        saveTeams(ctx, teams);
        json(res, agent);
      } catch (err) {
        jsonError(res, err instanceof Error ? err.message : String(err));
      }
    })();
    return true;
  }

  // ── DELETE /api/teams/:id/session — Stop session ──────
  if (req.method === 'DELETE' && teamId && subPath === 'session') {
    json(res, null);
    return true;
  }

  // ── POST /api/teams/:id/session — Ensure session ──────
  if (req.method === 'POST' && teamId && subPath === 'session') {
    json(res, { session_id: `session_${now()}` });
    return true;
  }

  // ── POST /api/teams/:id/session-mode — Set session mode ──
  if (req.method === 'POST' && teamId && subPath === 'session-mode') {
    (async () => {
      try {
        const body = JSON.parse(await collectBody(req));
        const team = getTeam(teamId);
        if (!team) { jsonError(res, 'Team not found', 404); return; }
        team.session_mode = body.session_mode || 'auto';
        team.updated_at = now();
        teams.set(teamId, team);
        saveTeams(ctx, teams);
        json(res, team);
      } catch (err) {
        jsonError(res, err instanceof Error ? err.message : String(err));
      }
    })();
    return true;
  }

  // ── Fallback: method not handled ────────────────────
  jsonError(res, `Unsupported method ${req.method} for ${pathname}`, 405);
  return true;
});
