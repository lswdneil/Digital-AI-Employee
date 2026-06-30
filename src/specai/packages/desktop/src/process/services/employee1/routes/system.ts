/**
 * System info + stats routes.
 */
import type http from 'http';
import type { Employee1AgentService } from '../agent-service';
import { collectBody } from '../utils';

export function handleSystemRoutes(
  req: http.IncomingMessage, res: http.ServerResponse,
  pathname: string, agentService: Employee1AgentService
): boolean {
  // GET /api/system/info
  if (req.method === 'GET' && pathname === '/api/system/info') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: { version: '1.0.0', platform: process.platform } }));
    return true;
  }

  // POST /api/employee1/team/execute
  if (req.method === 'POST' && pathname === '/api/employee1/team/execute') {
    collectBody(req, res, async (body: string) => {
      try {
        const parsed = JSON.parse(body);
        if (!parsed.task || typeof parsed.task !== 'string') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing required field: task' }));
          return;
        }
        const result = await agentService.executeTeamTask(parsed.task);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, result }));
      } catch (err: any) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return true;
  }

  // GET /api/employee1/stats
  if (req.method === 'GET' && pathname === '/api/employee1/stats') {
    const state = agentService.getState();
    const agent = agentService as unknown as {
      promptCount: number; totalLatencyMs: number; totalTokens: number;
      errorCount: number; lastError?: string | null;
    };
    const promptCount = agent.promptCount ?? 0;
    const totalLatencyMs = agent.totalLatencyMs ?? 0;
    const totalTokens = agent.totalTokens ?? 0;
    const errorCount = agent.errorCount ?? 0;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      success: true,
      data: {
        promptCount, totalLatencyMs, totalTokens, errorCount,
        lastError: agent.lastError ?? null,
        avgLatencyMs: promptCount > 0 ? Math.round(totalLatencyMs / promptCount) : 0,
        avgTokensPerPrompt: promptCount > 0 ? Math.round(totalTokens / promptCount) : 0,
        model: state.model,
        isStreaming: state.isStreaming,
        messageCount: state.messageCount,
      },
    }));
    return true;
  }

  return false;
}
