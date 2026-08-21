/**
 * Unit tests for small route modules: cron.ts, system.ts, remote-agents.ts.
 * Uses fake req/res objects so no HTTP server is needed.
 */
import { describe, it, expect, vi } from 'vitest';
import type http from 'http';
import type { CronCtx } from '@process/services/employee1/routes/cron';
import { handleCronRoutes } from '@process/services/employee1/routes/cron';
import { handleSystemRoutes } from '@process/services/employee1/routes/system';
import type { RemoteAgentCtx } from '@process/services/employee1/routes/remote-agents';
import { handleRemoteAgentRoutes } from '@process/services/employee1/routes/remote-agents';
import type { Employee1AgentService } from '@process/services/employee1/agent-service';

interface FakeRes {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  writeHead(code: number, h?: Record<string, string>): void;
  end(data?: string): void;
  write(data: string): void;
}

function makeRes(): FakeRes & http.ServerResponse {
  const r: any = {
    statusCode: 200,
    headers: {},
    body: '',
    writeHead(code: number, h?: Record<string, string>) { r.statusCode = code; if (h) r.headers = h; },
    end(data?: string) { if (data) r.body += data; },
    write(data: string) { r.body += data; },
  };
  return r as FakeRes & http.ServerResponse;
}

/** A minimal IncomingMessage with a body injected via collectBody simulation. */
function makeReq(method: string, body?: unknown): http.IncomingMessage {
  const r: any = { method, headers: {}, url: '' };
  if (body !== undefined) {
    r.emit = undefined;
    // collectBody reads from req.on('data'/'end')
    const listeners: Record<string, ((d?: unknown) => void)[]> = {};
    r.on = (ev: string, cb: (d?: unknown) => void) => {
      (listeners[ev] ||= []).push(cb);
      return r;
    };
    r.collect = () => {
      for (const cb of listeners['data'] || []) cb(typeof body === 'string' ? body : JSON.stringify(body));
      for (const cb of listeners['end'] || []) cb();
    };
  }
  return r as unknown as http.IncomingMessage;
}

function jsonParse(res: FakeRes): any {
  try { return JSON.parse(res.body); } catch { return res.body; }
}

describe('handleCronRoutes', () => {
  let cronJobs: Map<string, any>;
  let ctx: CronCtx;
  let saveCronJobs: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    cronJobs = new Map();
    saveCronJobs = vi.fn();
    ctx = { cronJobs, saveCronJobs };
  });

  it('GET /api/cron/jobs returns jobs', () => {
    cronJobs.set('j1', { id: 'j1', name: 'backup' });
    const res = makeRes();
    const handled = handleCronRoutes(makeReq('GET'), res, '/api/cron/jobs', ctx);
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(jsonParse(res).data).toEqual([{ id: 'j1', name: 'backup' }]);
  });

  it('POST /api/cron/jobs creates a job', () => {
    const res = makeRes();
    const req = makeReq('POST', { name: 'nightly', command: 'backup' });
    const handled = handleCronRoutes(req, res, '/api/cron/jobs', ctx);
    req.collect();
    expect(handled).toBe(true);
    expect(saveCronJobs).toHaveBeenCalled();
    const data = jsonParse(res).data;
    expect(data.name).toBe('nightly');
    expect(data.id).toBeTruthy();
  });

  it('POST rejects invalid JSON', () => {
    const res = makeRes();
    const req = makeReq('POST', '{invalid');
    const handled = handleCronRoutes(req, res, '/api/cron/jobs', ctx);
    req.collect();
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(400);
  });

  it('PUT updates an existing job', () => {
    cronJobs.set('j1', { id: 'j1', name: 'old' });
    const res = makeRes();
    const req = makeReq('PUT', { name: 'new' });
    const handled = handleCronRoutes(req, res, '/api/cron/jobs/j1', ctx);
    req.collect();
    expect(handled).toBe(true);
    expect(cronJobs.get('j1').name).toBe('new');
    expect(jsonParse(res).success).toBe(true);
  });

  it('PUT returns 404 for missing job', () => {
    const res = makeRes();
    const req = makeReq('PUT', { name: 'x' });
    const handled = handleCronRoutes(req, res, '/api/cron/jobs/missing', ctx);
    req.collect();
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(404);
  });

  it('DELETE removes a job', () => {
    cronJobs.set('j1', { id: 'j1' });
    const res = makeRes();
    const handled = handleCronRoutes(makeReq('DELETE'), res, '/api/cron/jobs/j1', ctx);
    expect(handled).toBe(true);
    expect(cronJobs.has('j1')).toBe(false);
    expect(jsonParse(res).data.deleted).toBe(true);
  });

  it('DELETE returns 404 for missing job', () => {
    const res = makeRes();
    const handled = handleCronRoutes(makeReq('DELETE'), res, '/api/cron/jobs/nope', ctx);
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(404);
  });

  it('handles other /api/cron/* paths as stub', () => {
    const res = makeRes();
    const handled = handleCronRoutes(makeReq('GET'), res, '/api/cron/whatever', ctx);
    expect(handled).toBe(true);
    expect(jsonParse(res).success).toBe(true);
  });

  it('returns false for non-cron paths', () => {
    const res = makeRes();
    expect(handleCronRoutes(makeReq('GET'), res, '/api/other', ctx)).toBe(false);
  });
});

describe('handleSystemRoutes', () => {
  it('GET /api/system/info returns version info', () => {
    const res = makeRes();
    const agent = {} as unknown as Employee1AgentService;
    const handled = handleSystemRoutes(makeReq('GET'), res, '/api/system/info', agent);
    expect(handled).toBe(true);
    const body = jsonParse(res);
    expect(body.success).toBe(true);
    expect(body.data.version).toBeTruthy();
  });

  it('POST /api/employee1/team/execute runs team task', async () => {
    const agent = { executeTeamTask: vi.fn(async () => ({ ok: true })) } as unknown as Employee1AgentService;
    const res = makeRes();
    const req = makeReq('POST', { task: 'deploy' });
    const handled = handleSystemRoutes(req, res, '/api/employee1/team/execute', agent);
    req.collect();
    expect(handled).toBe(true);
    // async completion
    await new Promise((r) => setTimeout(r, 10));
    expect(jsonParse(res).success).toBe(true);
  });

  it('GET /api/employee1/stats returns stats', () => {
    const agent = {
      getState: () => ({ model: 'm', isStreaming: false, messageCount: 1 }),
      promptCount: 5, totalLatencyMs: 100, totalTokens: 50, errorCount: 0,
    } as unknown as Employee1AgentService;
    const res = makeRes();
    const handled = handleSystemRoutes(makeReq('GET'), res, '/api/employee1/stats', agent);
    expect(handled).toBe(true);
    const body = jsonParse(res);
    expect(body.data.promptCount).toBe(5);
  });

  it('returns false for unmatched paths', () => {
    const res = makeRes();
    const agent = {} as unknown as Employee1AgentService;
    expect(handleSystemRoutes(makeReq('GET'), res, '/api/nope', agent)).toBe(false);
  });
});

describe('handleRemoteAgentRoutes', () => {
  let remoteAgents: Map<string, any>;
  let ctx: RemoteAgentCtx;
  let saveRemoteAgents: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    remoteAgents = new Map();
    saveRemoteAgents = vi.fn();
    ctx = {
      remoteAgents,
      requireAuth: () => ({ id: 'admin', username: 'admin' }),
      generateId: () => 'gen-1',
      saveRemoteAgents,
    };
  });

  it('GET /api/remote-agents returns agents', () => {
    remoteAgents.set('r1', { id: 'r1', name: 'node-a' });
    const res = makeRes();
    const handled = handleRemoteAgentRoutes(makeReq('GET'), res, '/api/remote-agents', ctx);
    expect(handled).toBe(true);
    expect(jsonParse(res).data).toEqual([{ id: 'r1', name: 'node-a' }]);
  });

  it('GET returns without agents when auth fails', () => {
    // requireAuth writes the 401 response and returns null; route bails
    ctx.requireAuth = (req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
      return null;
    };
    const res = makeRes();
    const handled = handleRemoteAgentRoutes(makeReq('GET'), res, '/api/remote-agents', ctx);
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(401);
  });

  it('POST creates a remote agent', () => {
    const res = makeRes();
    const req = makeReq('POST', { name: 'node-b', url: 'http://x' });
    const handled = handleRemoteAgentRoutes(req, res, '/api/remote-agents', ctx);
    req.collect();
    expect(handled).toBe(true);
    expect(saveRemoteAgents).toHaveBeenCalled();
    const data = jsonParse(res).data;
    expect(data.name).toBe('node-b');
    expect(data.enabled).toBe(true);
  });

  it('POST rejects invalid JSON', () => {
    const res = makeRes();
    const req = makeReq('POST', 'bad{');
    const handled = handleRemoteAgentRoutes(req, res, '/api/remote-agents', ctx);
    req.collect();
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(400);
  });

  it('GET /:id returns a single agent', () => {
    remoteAgents.set('r1', { id: 'r1', name: 'node-a' });
    const res = makeRes();
    const handled = handleRemoteAgentRoutes(makeReq('GET'), res, '/api/remote-agents/r1', ctx);
    expect(handled).toBe(true);
    expect(jsonParse(res).data.name).toBe('node-a');
  });

  it('GET /:id returns 404 for missing agent', () => {
    const res = makeRes();
    const handled = handleRemoteAgentRoutes(makeReq('GET'), res, '/api/remote-agents/nope', ctx);
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(404);
  });

  it('PUT updates an agent', () => {
    remoteAgents.set('r1', { id: 'r1', name: 'old' });
    const res = makeRes();
    const req = makeReq('PUT', { name: 'new' });
    const handled = handleRemoteAgentRoutes(req, res, '/api/remote-agents/r1', ctx);
    req.collect();
    expect(handled).toBe(true);
    expect(remoteAgents.get('r1').name).toBe('new');
  });

  it('DELETE removes an agent', () => {
    remoteAgents.set('r1', { id: 'r1' });
    const res = makeRes();
    const handled = handleRemoteAgentRoutes(makeReq('DELETE'), res, '/api/remote-agents/r1', ctx);
    expect(handled).toBe(true);
    expect(remoteAgents.has('r1')).toBe(false);
  });

  it('POST /:id/handshake confirms existence', () => {
    remoteAgents.set('r1', { id: 'r1' });
    const res = makeRes();
    const handled = handleRemoteAgentRoutes(makeReq('POST'), res, '/api/remote-agents/r1/handshake', ctx);
    expect(handled).toBe(true);
    expect(jsonParse(res).data.handshake).toBe(true);
  });

  it('POST /:id/handshake returns 404 for missing agent', () => {
    const res = makeRes();
    const handled = handleRemoteAgentRoutes(makeReq('POST'), res, '/api/remote-agents/nope/handshake', ctx);
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(404);
  });

  it('returns false for non-remote-agent paths', () => {
    const res = makeRes();
    expect(handleRemoteAgentRoutes(makeReq('GET'), res, '/api/other', ctx)).toBe(false);
  });
});
