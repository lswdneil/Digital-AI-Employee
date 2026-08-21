/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 *
 * Multi-Agent 路由 — 使用 Pi-Multi-Agent SDK 执行编排任务
 */

import type * as http from 'http';
import { PiMultiAgentOrchestrator } from '../PiMultiAgentAdapter';

export function handleMultiAgentRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
): boolean {
  if (!pathname.startsWith('/api/multi-agent/')) return false;

  // POST /api/multi-agent/execute — 执行一次 Multi-Agent 编排
  if (req.method === 'POST' && pathname === '/api/multi-agent/execute') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      try {
        const { goal, maxAgents, targetWordCount } = JSON.parse(body) as {
          goal?: string;
          maxAgents?: number;
          targetWordCount?: number;
        };
        if (!goal?.trim()) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Missing required field: goal' }));
          return;
        }

        const orchestrator = new PiMultiAgentOrchestrator();
        try {
          const result = await orchestrator.execute(goal, { maxAgents, targetWordCount });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(result));
        } finally {
          await orchestrator.dispose();
        }
      } catch (err: any) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message || 'Unknown error' }));
      }
    });
    return true;
  }

  // POST /api/multi-agent/plan — 仅规划（不执行）
  if (req.method === 'POST' && pathname === '/api/multi-agent/plan') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      try {
        const { goal, maxAgents } = JSON.parse(body) as { goal?: string; maxAgents?: number };
        if (!goal?.trim()) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'Missing goal' }));
          return;
        }
        const planner = new PiMultiAgentOrchestrator();
        const plan = await planner['planner'].createDeepPlan(goal, { maxAgents });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, plan }));
      } catch (err: any) {
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return true;
  }

  return false;
}
