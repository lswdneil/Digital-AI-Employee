/**
 * /api/employee1/* routes — orchestration, clarify, quality-check, tracing,
 * guardrails and stats. Extracted from server.ts into the route-handler
 * pattern used by the rest of routes/.
 */
import * as http from 'http';
import * as path from 'path';
import type { RouteCtx, ConversationStub } from './registry';
import { MAX_BODY_SIZE } from '../utils';
import { createAgentWorktree, saveAgentMeta, commitWorktreeChanges, mergeWorktreeBranch } from './git-worktree';
import { e1Global, errMsg } from '../server-utils';

/**
 * Handle /api/employee1/* routes. Returns true when a route was handled.
 */
export function handleEmployee1Routes(
  ctx: RouteCtx,
  req: http.IncomingMessage, res: http.ServerResponse,
  pathname: string
): boolean {
  const { agentService, conversations, saveConversations, generateId } = ctx;

      // POST /api/employee1/orchestrate/commit — Commit worktree changes
      if (req.method === 'POST' && pathname === '/api/employee1/orchestrate/commit') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => {
          try {
            const { branch, worktree_path, message } = JSON.parse(body);
            const result = commitWorktreeChanges({ path: worktree_path, branch, agentId: '', agentName: '', createdAt: 0 }, message || '');
            res.writeHead(result.success ? 200 : 500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: result.success, data: result }));
          } catch (err: unknown) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: errMsg(err) }));
          }
        });
        return true;
      }

      // POST /api/employee1/orchestrate/merge — Merge worktree branch
      if (req.method === 'POST' && pathname === '/api/employee1/orchestrate/merge') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => {
          try {
            const { branch, worktree_path, target_branch } = JSON.parse(body);
            const repoRoot = path.resolve(worktree_path, '..', '..');
            const result = mergeWorktreeBranch(repoRoot, { path: worktree_path, branch, agentId: '', agentName: '', createdAt: 0 }, target_branch || 'main');
            res.writeHead(result.success ? 200 : 500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: result.success, data: result }));
          } catch (err: unknown) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: errMsg(err) }));
          }
        });
        return true;
      }

      // POST /api/employee1/clarify — Ask clarifying questions about a task
      if (req.method === 'POST' && pathname === '/api/employee1/clarify') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', async () => {
          try {
            const { task, context } = JSON.parse(body);
            if (!task) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Missing task' })); return; }

            // Build a clarify prompt
            const clarifyPrompt = context && context.length > 0
              ? `Original request: ${task}\n\nClarifications so far:\n${context.join('\n')}\n\nBased on what we know, what ONE thing do you still need to clarify? Ask a specific, concise question. If all is clear, respond with only: CLARITY_ACHIEVED`
              : `Original request: ${task}\n\nWhat ONE thing do you need to clarify about this request before proceeding? Ask a specific, concise question. If the request is already clear enough, respond with only: CLARITY_ACHIEVED`;

            try {
              const state = agentService.getState();
              if (!state.model) {
                const { ProviderPool } = await import('../provider-pool');
                const pool = new ProviderPool({ autoDetect: true });
                await pool.initialize();
                const model = pool.getCurrentModel();
                await agentService.initialize({ model });
              }
              // Must await abort before calling prompt — Pi SDK throws if
              // prompt() is called while session is still streaming.
              try { await agentService.abort(); } catch { /* ignore */ }
              try {
                await agentService.prompt(clarifyPrompt);
                const reply = agentService.getLastAssistantResponse() || '';
                const isClear = /^CLARITY_ACHIEVED/i.test(reply.trim());
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                  success: true,
                  data: {
                    clarity_achieved: isClear,
                    question: isClear ? '' : reply,
                  },
                }));
              } catch (err: unknown) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: errMsg(err) }));
              }
            } catch (err: unknown) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: errMsg(err) }));
            }
          } catch (err: unknown) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON: ' + errMsg(err) }));
          }
        });
        return true;
      }

      // POST /api/employee1/quality-check — Review agent output quality
      if (req.method === 'POST' && pathname === '/api/employee1/quality-check') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', async () => {
          try {
            const { conversation_id, task, result } = JSON.parse(body);
            if (!task || !result) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Missing task or result' }));
              return;
            }

            const reviewPrompt = `You are a strict code reviewer. Review the following result against the original task requirements.

TASK:\n${task}\n\nRESULT:\n${result.substring(0, 3000)}\n\nAnalyze for:\n1. Completeness — does it fully satisfy the requirements?\n2. Correctness — are there bugs or errors?\n3. Code quality — is the code well-structured and maintainable?\n4. Security — are there obvious security issues?\n\nRespond with a JSON object:\n{"approved": true/false, "score": 0-100, "issues": ["issue1", "issue2"], "feedback": "summary of what needs improvement"}`;

            try {
              const state = agentService.getState();
              if (!state.model) {
                const { ProviderPool } = await import('../provider-pool');
                const pool = new ProviderPool({ autoDetect: true });
                await pool.initialize();
                const model = pool.getCurrentModel();
                await agentService.initialize({ model });
              }
              // Must await abort before calling prompt
              try { await agentService.abort(); } catch { /* ignore */ }
              try {
                await agentService.prompt(reviewPrompt);
                const reply = agentService.getLastAssistantResponse() || '';
                let parsed;
                try {
                  const jsonMatch = reply.match(/\{[\s\S]*\}/);
                  parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
                } catch { parsed = null; }
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                  success: true,
                  data: parsed || {
                    approved: false,
                    score: 0,
                    issues: ['Failed to parse review'],
                    feedback: reply.substring(0, 500),
                  },
                }));
              } catch (err: unknown) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: errMsg(err) }));
              }
            } catch (err: unknown) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: errMsg(err) }));
            }
          } catch (err: unknown) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON: ' + errMsg(err) }));
          }
        });
        return true;
      }

      // POST /api/employee1/orchestrate — Multi-agent ACP orchestration
      if (req.method === 'POST' && pathname === '/api/employee1/orchestrate') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', async () => {
          try {
            const parsed = JSON.parse(body);
            if (!parsed.task || !Array.isArray(parsed.agents) || parsed.agents.length === 0) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Missing task or agents[]' }));
              return;
            }
            const repoRoot = parsed.repo_root || process.cwd();
            const results: Array<{
              agentId: string;
              agentName: string;
              conversationId: string;
              status: string;
              worktreePath?: string;
              worktreeBranch?: string;
              error?: string;
            }> = [];
            for (const agent of parsed.agents) {
              try {
                const convId = generateId();

                // Create git worktree for this agent if git repo
                let worktreePath = '';
                let worktreeBranch = '';
                try {
                  const wt = createAgentWorktree(repoRoot, agent.id, agent.name, parsed.task);
                  if (wt.success && wt.worktree) {
                    worktreePath = wt.worktree.path;
                    worktreeBranch = wt.worktree.branch;
                    saveAgentMeta(wt.worktree);
                  }
                } catch { /* not a git repo or git unavailable — continue without worktree */ }

                // Include worktree path in the task message so the CLI agent
                // knows which directory to work in
                const taskWithContext = worktreePath
                  ? `[WORKTREE: ${worktreePath}]\n[BRANCH: ${worktreeBranch}]\n\n${parsed.task}`
                  : parsed.task;

                const conv: ConversationStub = {
                  id: convId,
                  name: `Orch: ${agent.name} - ${parsed.task.substring(0, 40)}`,
                  type: 'acp', created_at: Date.now(), modified_at: Date.now(),
                  messages: [], // dispatch will send the message
                  extra: {
                    backend: agent.id,
                    team_orchestration: true,
                    worktree_path: worktreePath || undefined,
                    worktree_branch: worktreeBranch || undefined,
                  },
                };
                conversations.set(convId, conv);

                // Dispatch task to the agent by sending message through proper channel.
                // This triggers WebSocket broadcast which external CLI agents listen on.
                try {
                  const dispatchReq = http.request({
                    hostname: '127.0.0.1',
                    port: e1Global().__e1Port || 0,
                    method: 'POST',
                    path: `/api/conversations/${convId}/messages`,
                    headers: { 'Content-Type': 'application/json' },
                  }, (dispatchRes) => {
                    // Dispatch sent — agent should pick it up
                  });
                  dispatchReq.write(JSON.stringify({
                    content: parsed.task,
                    files: parsed.files || [],
                    extra: {
                      worktree_path: worktreePath || undefined,
                      worktree_branch: worktreeBranch || undefined,
                    },
                  }));
                  dispatchReq.end();
                } catch { /* dispatch best-effort */ }

                results.push({
                  agentId: agent.id,
                  agentName: agent.name,
                  conversationId: convId,
                  worktreePath: worktreePath || undefined,
                  worktreeBranch: worktreeBranch || undefined,
                  status: 'dispatched',
                });
              } catch (err: unknown) {
                results.push({ agentId: agent.id, agentName: agent.name, conversationId: '', status: 'failed', error: errMsg(err) });
              }
            }
            saveConversations();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: { strategy: parsed.strategy || 'parallel', repoRoot, results } }));
          } catch (err: unknown) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON: ' + errMsg(err) }));
          }
        });
        return true;
      }

      // Team execution
      if (req.method === 'POST' && pathname === '/api/employee1/team/execute') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (Buffer.byteLength(body, 'utf-8') > MAX_BODY_SIZE) {
            req.destroy();
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Request body too large' }));
            return;
          }
        });
        req.on('end', async () => {
          try {
            const parsed = JSON.parse(body);
            if (!parsed.task || typeof parsed.task !== 'string') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Missing required field: task' }));
              return;
            }
            const result = await agentService.executeTeamTask(parsed.task);
            res.end(JSON.stringify({ success: true, result }));
          } catch (err: unknown) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: errMsg(err) }));
          }
        });
        return true;
      }

      // GET /api/employee1/traces — v3.0 Tracing summary
      if (req.method === 'GET' && pathname === '/api/employee1/traces') {
        const summary = agentService.tracer.getSummary();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: summary }));
        return true;
      }

      // GET /api/employee1/traces/:id — Get call chain for a specific span
      const traceChainMatch = pathname.match(/^\/api\/employee1\/traces\/([^/]+)$/);
      if (req.method === 'GET' && traceChainMatch) {
        const chain = agentService.tracer.getCallChain(traceChainMatch[1]);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: chain }));
        return true;
      }

      // GET /api/employee1/guardrails — v3.0 Guardrail status
      if (req.method === 'GET' && pathname === '/api/employee1/guardrails') {
        const guards = agentService.guardrails.getGuardrails();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: guards }));
        return true;
      }

      // PUT /api/employee1/guardrails/:name — Enable/disable a guardrail
      const guardrailToggleMatch = pathname.match(/^\/api\/employee1\/guardrails\/([a-zA-Z0-9_-]+)$/);
      if (req.method === 'PUT' && guardrailToggleMatch) {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => {
          try {
            const { enabled } = JSON.parse(body);
            const success = agentService.guardrails.setEnabled(guardrailToggleMatch[1], enabled);
            res.writeHead(success ? 200 : 404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success, data: { name: guardrailToggleMatch[1], enabled } }));
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
          }
        });
        return true;
      }

      // GET /api/employee1/stats — Performance stats + trace summary
      if (req.method === 'GET' && pathname === '/api/employee1/stats') {
        const state = agentService.getState();
        const promptCount = agentService.promptCount ?? 0;
        const totalLatencyMs = agentService.totalLatencyMs ?? 0;
        const totalTokens = agentService.totalTokens ?? 0;
        const errorCount = agentService.errorCount ?? 0;
        const traceSummary = agentService.tracer?.getSummary?.() ?? null;
        const guardrailList = agentService.guardrails?.getGuardrails?.() ?? [];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          data: {
            promptCount,
            totalLatencyMs,
            totalTokens,
            errorCount,
            lastError: agentService.lastError ?? null,
            avgLatencyMs: promptCount > 0 ? Math.round(totalLatencyMs / promptCount) : 0,
            sessionCount: state.savedSessionsCount ?? 0,
            tracing: {
              totalSpans: traceSummary?.totalSpans ?? 0,
              traceErrors: traceSummary?.errorCount ?? 0,
              avgSpanDurationMs: traceSummary?.avgDurationMs ?? 0,
            },
            guardrails: {
              activeCount: guardrailList.filter((g: { enabled: boolean }) => g.enabled).length,
              totalCount: guardrailList.length,
            },
          },
        }));
        return true;
      }
  return false;
}
