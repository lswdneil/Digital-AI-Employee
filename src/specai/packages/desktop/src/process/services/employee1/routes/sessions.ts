/**
 * Session listing and management API.
 *
 * Uses Pi SDK's SessionManager.listAll() with in-memory caching for
 * fast queries. Supports pagination, search, and CRUD operations.
 *
 * @see docs/plans/2026-06-02-001-hybrid-memory-strategy-v2.md
 */
import { SessionManager, type SessionInfo } from '@earendil-works/pi-coding-agent';
import { collectBody, generateId } from '../utils';
import type http from 'http';
import type { RouteCtx, ConversationStub } from './registry';
import { registerHandler } from './registry';
import * as fs from 'fs';
import * as path from 'path';
import { getDataPath } from '@process/utils/utils';

// In-memory session cache
let sessionCache: SessionInfo[] | null = null;
let lastCacheTime = 0;
const CACHE_TTL_MS = 60_000; // 1 minute

async function getSessions(forceRefresh = false): Promise<SessionInfo[]> {
  const now = Date.now();
  if (sessionCache && !forceRefresh && (now - lastCacheTime) < CACHE_TTL_MS) {
    return sessionCache;
  }
  // Use the app's data directory for session storage
  const sessionDir = path.join(getDataPath(), 'sessions');
  const sessions = await SessionManager.listAll(sessionDir);
  sessions.sort((a, b) => b.modified.getTime() - a.modified.getTime());
  sessionCache = sessions;
  lastCacheTime = now;
  return sessions;
}

function json(res: http.ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

registerHandler((ctx: RouteCtx, req: http.IncomingMessage, res: http.ServerResponse, pathname: string, url: string): boolean => {
  // GET /api/sessions — list all sessions
  if (req.method === 'GET' && pathname === '/api/sessions') {
    getSessions(req.url?.includes('refresh=true')).then((sessions) => {
      const parsed = new URL(req.url || '/', 'http://localhost');
      const page = parseInt(parsed.searchParams.get('page') || '1', 10);
      const limit = parseInt(parsed.searchParams.get('limit') || '50', 10);
      const search = parsed.searchParams.get('search')?.toLowerCase();

      let filtered = sessions;
      if (search) {
        filtered = sessions.filter((s) =>
          s.name?.toLowerCase().includes(search) ||
          s.firstMessage?.toLowerCase().includes(search) ||
          s.id.toLowerCase().includes(search)
        );
      }

      const start = (page - 1) * limit;
      const paged = filtered.slice(start, start + limit);

      json(res, 200, {
        success: true,
        data: paged.map(formatSession),
        total: filtered.length,
        page,
        limit,
      });
    }).catch((err) => {
      console.error('[Sessions] list failed:', err);
      json(res, 500, { success: false, error: 'Failed to list sessions' });
    });
    return true;
  }

  // GET /api/sessions/:id — get single session
  const getMatch = pathname.match(/^\/api\/sessions\/([^/]+)$/);
  if (req.method === 'GET' && getMatch) {
    const sessionId = getMatch[1];
    getSessions().then((sessions) => {
      const session = sessions.find((s) => s.id === sessionId);
      if (!session) {
        json(res, 404, { success: false, error: 'Session not found' });
        return;
      }
      json(res, 200, { success: true, data: formatSession(session) });
    }).catch((err) => {
      console.error('[Sessions] get failed:', err);
      json(res, 500, { success: false, error: 'Failed to get session' });
    });
    return true;
  }

  // DELETE /api/sessions/:id — delete session file
  if (req.method === 'DELETE' && getMatch) {
    const sessionId = getMatch[1];
    getSessions().then(async (sessions) => {
      const session = sessions.find((s) => s.id === sessionId);
      if (!session) {
        json(res, 404, { success: false, error: 'Session not found' });
        return;
      }
      try {
        fs.unlinkSync(session.path);
        sessionCache = null; // invalidate cache
        json(res, 200, { success: true, data: null });
      } catch (err) {
        console.error('[Sessions] delete failed:', err);
        json(res, 500, { success: false, error: 'Failed to delete session' });
      }
    });
    return true;
  }

  // POST /api/sessions/:id/resume — resume a saved session
  // Creates a new conversation linked to the resumed session so the frontend
  // can navigate to a valid conversation page (Pi SDK sessionId differs from
  // specai conversation ID).
  const resumeMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/resume$/);
  if (req.method === 'POST' && resumeMatch) {
    const sessionId = resumeMatch[1];
    ctx.agentService.loadSession(sessionId).then((success) => {
      if (!success) {
        json(res, 404, { success: false, error: 'Session not found or failed to load' });
        return;
      }
      const state = ctx.agentService.getState();
      // Create a conversation so the frontend has a valid page to navigate to
      const convId = generateId();
      const conv: Record<string, any> = {
        id: convId,
        name: state.sessionName || 'Resumed Session',
        type: 'employee1',
        created_at: Date.now(),
        modified_at: Date.now(),
        messages: [],
        extra: { workspace: '', resumed_session_id: sessionId },
      };
      ctx.conversations.set(convId, conv as unknown as ConversationStub);
      ctx.latestConversationId = convId;
      ctx.saveConversations();
      json(res, 200, {
        success: true,
        data: {
          conversationId: convId,
          sessionId,
          model: state.model,
          messageCount: state.messageCount,
        },
      });
    }).catch((err: Error) => {
      console.error('[Sessions] resume failed:', err);
      json(res, 500, { success: false, error: 'Failed to resume session' });
    });
    return true;
  }

  // PUT /api/sessions/:id/name — rename session
  const nameMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/name$/);
  if (req.method === 'PUT' && nameMatch) {
    const sessionId = nameMatch[1];
    collectBody(req, res, async (body: string) => {
      try {
        const { name } = JSON.parse(body);
        if (!name || typeof name !== 'string') {
          json(res, 400, { success: false, error: 'Name is required' });
          return;
        }
        // Find and open the session file, update name, persist
        const sessions = await getSessions();
        const session = sessions.find((s) => s.id === sessionId);
        if (!session) {
          json(res, 404, { success: false, error: 'Session not found' });
          return;
        }
        const sm = SessionManager.open(session.path);
        sm.appendSessionInfo(name);
        sessionCache = null;
        json(res, 200, { success: true, data: null });
      } catch (e) {
        json(res, 400, { success: false, error: 'Invalid JSON' });
      }
    });
    return true;
  }

  return false;
});

function formatSession(s: SessionInfo): Record<string, unknown> {
  return {
    id: s.id,
    name: s.name || s.firstMessage || 'Untitled',
    cwd: s.cwd,
    created: s.created.toISOString(),
    modified: s.modified.toISOString(),
    messageCount: s.messageCount,
    firstMessage: s.firstMessage,
  };
}
