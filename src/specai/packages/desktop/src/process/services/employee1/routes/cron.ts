/**
 * Cron job CRUD routes.
 */
import type http from 'http';
import { collectBody, generateId } from '../utils';

export interface CronCtx {
  cronJobs: Map<string, any>;
  saveCronJobs: () => void;
}

export function handleCronRoutes(
  req: http.IncomingMessage, res: http.ServerResponse,
  pathname: string, ctx: CronCtx
): boolean {
  const { cronJobs, saveCronJobs } = ctx;

  // GET /api/cron/jobs
  if (req.method === 'GET' && pathname === '/api/cron/jobs') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: Array.from(cronJobs.values()) }));
    return true;
  }

  // POST /api/cron/jobs
  if (req.method === 'POST' && pathname === '/api/cron/jobs') {
    collectBody(req, res, (body: string) => {
      try {
        const data = JSON.parse(body);
        const now = new Date().toISOString();
        const job = { id: generateId(), ...data, created_at: now, updated_at: now };
        cronJobs.set(job.id, job);
        saveCronJobs();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: job }));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
      }
    });
    return true;
  }

  // PUT /api/cron/jobs/:id
  const cronMatch = pathname.match(/^\/api\/cron\/jobs\/([^/]+)$/);
  if (req.method === 'PUT' && cronMatch) {
    const existing = cronJobs.get(cronMatch[1]);
    if (!existing) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    collectBody(req, res, (body: string) => {
      try {
        const updates = JSON.parse(body);
        const updated = { ...existing, ...updates, updated_at: new Date().toISOString() };
        cronJobs.set(cronMatch[1], updated);
        saveCronJobs();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: updated }));
      } catch { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Invalid JSON' })); }
    });
    return true;
  }

  // DELETE /api/cron/jobs/:id
  if (req.method === 'DELETE' && cronMatch) {
    if (!cronJobs.has(cronMatch[1])) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: false, error: 'Not found' })); return true; }
    cronJobs.delete(cronMatch[1]);
    saveCronJobs();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: { deleted: true } }));
    return true;
  }

  // Catch-all for other /api/cron/*
  if (pathname.startsWith('/api/cron/')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.method === 'GET') res.end(JSON.stringify({ success: true, data: [] }));
    else res.end(JSON.stringify({ success: true, data: null }));
    return true;
  }

  return false;
}
