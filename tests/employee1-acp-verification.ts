/**
 * Employee #1 — ACP Communication Verification (Step 1)
 *
 * Validates that Employee #1 can communicate with external CLI agents
 * (OpenCode, OpenClaw, Hermes) via the ACP protocol.
 *
 * Usage:
 *   cd src/AionUi
 *   npx tsx tests/employee1-acp-verification.ts
 *
 * Environment:
 *   Tests all agents detected on PATH automatically.
 *   Set SKIP_AGENT=opencode to skip a specific agent.
 */

import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import { WebSocket } from 'ws';

// ── Configuration ──────────────────────────────────────────

let BASE_URL = 'http://127.0.0.1:13400';
let WS_URL = 'ws://127.0.0.1:13400/ws';

const DEFAULT_PORTS = [13400, 5173, 4879];

async function detectEmployee1Port(): Promise<number> {
  if (process.env.PORT) return parseInt(process.env.PORT, 10);
  for (const port of DEFAULT_PORTS) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
      if (res.ok) {
        const json = await res.json();
        if (json?.data?.type === 'employee1') return port;
      }
    } catch {}
  }
  console.warn('⚠️  Could not detect employee1 server port. Use PORT=<port>');
  return DEFAULT_PORTS[0];
}
const TIMEOUT_MS = 60_000;
const POLL_INTERVAL_MS = 500;

const TEST_TASK = 'Create a simple Express.js "Hello World" server. Return ONLY the code, no explanation.';

// Agents to test — probed on PATH
const AGENTS_TO_TEST = [
  { id: 'opencode', cmd: 'opencode', name: 'OpenCode' },
  { id: 'openclaw', cmd: 'openclaw', name: 'OpenClaw' },
  { id: 'hermes', cmd: 'hermes', name: 'Hermes' },
  { id: 'claude', cmd: 'claude', name: 'Claude Code' },
  { id: 'codex', cmd: 'codex', name: 'Codex CLI' },
  { id: 'oh-my-pi', cmd: 'oh-my-pi', name: 'Oh My Pi' },
];

// ── Helpers ────────────────────────────────────────────────

function probeOnPath(cmd: string): boolean {
  const isWin = process.platform === 'win32';
  try {
    require('child_process').execSync(isWin ? `where ${cmd}` : `which ${cmd}`, {
      stdio: 'ignore',
      timeout: 3000,
    });
    return true;
  } catch {
    return false;
  }
}

function httpRequest(method: string, url: string, body?: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const options: http.RequestOptions = {
      method,
      hostname: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer mock-token' },
      timeout: 10_000,
    };
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (res.statusCode && res.statusCode >= 400) {
            reject(new Error(`HTTP ${res.statusCode}: ${json.error || data}`));
          } else {
            resolve(json);
          }
        } catch {
          reject(new Error(`Invalid JSON response: ${data.substring(0, 200)}`));
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Request timeout')); });
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function wsPromise(timeoutMs: number): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`WebSocket connection timeout after ${timeoutMs}ms`));
    }, timeoutMs);
    ws.on('open', () => { clearTimeout(timer); resolve(ws); });
    ws.on('error', (err) => { clearTimeout(timer); reject(err); });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ── ACP Verification ───────────────────────────────────────

interface VerifyResult {
  agentId: string;
  agentName: string;
  available: boolean;
  passed: boolean;
  conversationId?: string;
  msgId?: string;
  wsEvents: number;
  resultPreview?: string;
  error?: string;
  durationMs: number;
}

async function verifyAgent(agentId: string, agentName: string): Promise<VerifyResult> {
  const start = Date.now();
  const result: VerifyResult = { agentId, agentName, available: false, passed: false, wsEvents: 0, durationMs: 0 };

  // 1. Check if agent is on PATH
  if (!probeOnPath(agentId)) {
    result.error = `Agent '${agentId}' not found on PATH`;
    result.durationMs = Date.now() - start;
    return result;
  }
  result.available = true;

  console.log(`\n🔍 Testing ${agentName} (${agentId})...`);

  try {
    // 2. Create ACP conversation
    console.log(`  → Creating ACP conversation...`);
    const convBody = {
      type: 'acp',
      name: `ACP Verification - ${agentName}`,
      extra: { backend: agentId },
    };
    const convRes = await httpRequest('POST', `${BASE_URL}/api/conversations`, convBody);
    if (!convRes?.success || !convRes?.data?.id) {
      throw new Error(`Failed to create conversation: ${JSON.stringify(convRes)}`);
    }
    result.conversationId = convRes.data.id;
    console.log(`  ✅ Conversation created: ${result.conversationId}`);

    // 3. Connect WebSocket for response streaming
    console.log(`  → Connecting WebSocket...`);
    const ws = await wsPromise(10_000);
    const eventTypes = new Set<string>();
    let lastContent = '';

    ws.on('message', (raw: Buffer) => {
      try {
        const msg = JSON.parse(raw.toString());
        const eventName = msg.name || msg.event || msg.type;
        if (eventName) {
          eventTypes.add(eventName);
          if (msg.data?.content || msg.payload?.content) {
            lastContent = (msg.data?.content || msg.payload?.content) as string;
          }
        }
      } catch { /* ignore parse errors */ }
    });

    // 4. Send task message
    console.log(`  → Sending task: "${TEST_TASK.substring(0, 60)}..."`);
    const msgBody = {
      conversation_id: result.conversationId,
      input: TEST_TASK,
    };
    const msgRes = await httpRequest('POST', `${BASE_URL}/api/conversations/${result.conversationId}/messages`, msgBody);
    if (!msgRes?.success) {
      ws.close();
      throw new Error(`Failed to send message: ${JSON.stringify(msgRes)}`);
    }
    result.msgId = msgRes.data?.msg_id;
    console.log(`  ✅ Message sent, msg_id: ${result.msgId}`);

    // 5. Wait for response via WS
    const deadline = Date.now() + TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (eventTypes.has('turn.completed') || eventTypes.has('finish')) break;
      if (lastContent && lastContent.length > 50) break; // got meaningful content
      await sleep(POLL_INTERVAL_MS);
    }

    result.wsEvents = eventTypes.size;
    result.resultPreview = lastContent.substring(0, 200);

    ws.close();

    // 6. Evaluate
    result.passed = result.wsEvents > 0 || (result.resultPreview?.length ?? 0) > 20;
    if (!result.passed) {
      result.error = `No WS response received within ${TIMEOUT_MS}ms. Event types: ${[...eventTypes].join(', ')}`;
    } else {
      console.log(`  ✅ Response received (${lastContent.length} chars) - ${result.resultPreview?.substring(0, 80)}...`);
    }

  } catch (err: any) {
    result.error = err.message || String(err);
    console.log(`  ❌ Failed: ${result.error}`);
  }

  result.durationMs = Date.now() - start;
  return result;
}

// ── Main ───────────────────────────────────────────────────

async function main() {
  // Detect employee1 server port
  const port = await detectEmployee1Port();
  BASE_URL = `http://127.0.0.1:${port}`;
  WS_URL = `ws://127.0.0.1:${port}/ws`;

  console.log('='.repeat(60));
  console.log('  Employee #1 — ACP Communication Verification (Step 1)');
  console.log('='.repeat(60));
  console.log(`\nBase URL: ${BASE_URL}`);
  console.log(`WS URL:   ${WS_URL}`);
  console.log(`Timeout:  ${TIMEOUT_MS}ms`);
  console.log(`Task:     "${TEST_TASK.substring(0, 60)}..."`);

  // Probe agents
  console.log('\n📡 Probing CLI agents on PATH...');
  const availableAgents = AGENTS_TO_TEST.filter((a) => probeOnPath(a.cmd));
  const unavailableAgents = AGENTS_TO_TEST.filter((a) => !probeOnPath(a.cmd));

  console.log(`  Available: ${availableAgents.map((a) => a.name).join(', ') || '(none)'}`);
  if (unavailableAgents.length > 0) {
    console.log(`  Skipped:   ${unavailableAgents.map((a) => a.name).join(', ')}`);
  }

  if (availableAgents.length === 0) {
    console.log('\n❌ No CLI agents detected. Install at least one and try again.');
    console.log('   brew install opencode  # or npm i -g @openai/codex');
    process.exit(1);
  }

  // Verify each available agent
  const skipAgent = process.env.SKIP_AGENT || '';
  const results: VerifyResult[] = [];

  for (const agent of availableAgents) {
    if (skipAgent && agent.id === skipAgent) {
      console.log(`\n⏭️  Skipping ${agent.name} (SKIP_AGENT=${skipAgent})`);
      continue;
    }
    const r = await verifyAgent(agent.id, agent.name);
    results.push(r);
  }

  // Report
  console.log('\n' + '='.repeat(60));
  console.log('  VERIFICATION RESULTS');
  console.log('='.repeat(60));

  let passed = 0;
  let failed = 0;

  for (const r of results) {
    const icon = r.passed ? '✅' : r.available ? '❌' : '⏭️';
    console.log(`  ${icon} ${r.agentName} (${r.agentId})`);
    console.log(`     Available: ${r.available}`);
    console.log(`     Duration:  ${r.durationMs}ms`);
    if (r.passed) {
      console.log(`     WS Events: ${r.wsEvents}`);
      console.log(`     Preview:   ${r.resultPreview?.substring(0, 100)}...`);
      passed++;
    } else if (r.error) {
      console.log(`     Error:     ${r.error}`);
      failed++;
    }
    console.log('');
  }

  console.log('='.repeat(60));
  console.log(`  Result: ${passed} passed, ${failed} failed, ${results.length - passed - failed} skipped`);
  console.log('='.repeat(60));

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
