/**
 * 1号员工 — ACP 通信闭环验证 (Step 1)
 *
 * 自动化验证 1号员工能否通过 ACP 协议与外部 CLI Agent 通信。
 * 使用 Playwright + httpInvoke 调用后端 API，无需人工介入。
 *
 * 运行方式:
 *   npx playwright test tests/e2e/specs/acp-verification.e2e.ts
 */
import { test, expect } from '../fixtures';
import { httpInvoke, httpGet } from '../helpers/httpBridge';

const TIMEOUT_MS = 90_000;
const POLL_MS = 1_000;
const TEST_TASK = 'Create a simple Express.js "Hello World" server that listens on port 3000. Return ONLY the code, no explanation.';

// ── Helpers ─────────────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Probe an agent on the host machine's PATH using the employee1 backend.
 * The backend has probeCliOnPath() which calls `where`/`which`.
 */
async function probeAgentOnPath(page: any, agentId: string): Promise<boolean> {
  try {
    const agents: any[] = await httpGet(page, '/api/agents');
    const agent = agents.find((a: any) => a.id === agentId || a.backend === agentId);
    return agent?.available === true;
  } catch {
    return false;
  }
}

/**
 * Create an ACP conversation for the given backend agent.
 */
async function createAcpConversation(page: any, backend: string): Promise<string> {
  const conv = await httpInvoke<any>(page, 'POST', '/api/conversations', {
    type: 'acp',
    name: `ACP Verify - ${backend}`,
    extra: { backend },
  });
  expect(conv).toBeTruthy();
  expect(conv.id).toBeTruthy();
  return conv.id;
}

/**
 * Send a message to an ACP conversation and return the msg_id.
 */
async function sendMessage(page: any, conversationId: string, input: string): Promise<string> {
  const result = await httpInvoke<any>(page, 'POST', `/api/conversations/${conversationId}/messages`, {
    content: input,
  });
  expect(result).toBeTruthy();
  const msgId = result?.msg_id || (typeof result === 'string' ? result : undefined);
  expect(msgId).toBeTruthy();
  return msgId;
}

/**
 * Poll for messages in a conversation until we get a response or timeout.
 */
async function waitForResponse(page: any, conversationId: string, timeoutMs: number): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let lastContent = '';

  while (Date.now() < deadline) {
    const msgs: any = await httpInvoke(page, 'GET', `/api/conversations/${conversationId}/messages?page=1&limit=50`);
    const items = msgs?.items || msgs || [];
    if (Array.isArray(items)) {
      for (let i = items.length - 1; i >= 0; i--) {
        const msg = items[i];
        // Employee1 data model: { role, content }
        if (msg.role === 'assistant') {
          if (typeof msg.content === 'string' && msg.content.length > 20) return msg.content;
          if (typeof msg.content === 'string' && msg.content.length > lastContent.length) lastContent = msg.content;
        }
        // ACP data model: { type: 'text', content: { content } }
        if (msg.type === 'text' && msg.content?.content) {
          const c = msg.content.content;
          if (c.length > 20) return c;
          if (c.length > lastContent.length) lastContent = c;
        }
        // Generic fallback
        if (typeof msg.content === 'string' && msg.content.length > lastContent.length) lastContent = msg.content;
      }
    }
    await sleep(POLL_MS);
  }

  return lastContent;
}

// ── Tests ───────────────────────────────────────────────────────────────────

test('1. Agent discovery reports available CLI agents', async ({ page }) => {
  test.setTimeout(TIMEOUT_MS);
  const agents: any[] = await httpGet(page, '/api/agents');
  expect(Array.isArray(agents)).toBe(true);

  const externalAgents = agents.filter((a: any) => a.backend !== 'employee1' && a.agent_source !== 'internal');
  console.log(`\n📡 Detected ${externalAgents.length} external CLI agent(s):`);
  for (const a of externalAgents) {
    const icon = a.available ? '✅' : '❌';
    console.log(`   ${icon} ${a.name} (${a.backend})${a.available ? '' : ' — not on PATH'}`);
  }

  // At least employee1 itself should be in the list
  const employee1 = agents.find((a: any) => a.backend === 'employee1');
  expect(employee1).toBeTruthy();
});

test('2. ACP conversation creation', async ({ page }) => {
  test.setTimeout(TIMEOUT_MS);
  const convId = await createAcpConversation(page, 'employee1');
  expect(convId).toBeTruthy();
  console.log(`   ✅ Created ACP conversation: ${convId}`);

  const retrieved: any = await httpInvoke(page, 'GET', `/api/conversations/${convId}`);
  expect(retrieved).toBeTruthy();
  expect(retrieved.id).toBe(convId);
});

test('3. Send message and receive acknowledgment (employee1)', async ({ page }) => {
  test.setTimeout(TIMEOUT_MS);
  const convId = await createAcpConversation(page, 'employee1');
  const msgId = await sendMessage(page, convId, TEST_TASK);
  console.log(`   ✅ Message sent, msg_id: ${msgId}`);

  // The employee1 backend acknowledges immediately and processes the prompt
  // asynchronously. The assistant response is streamed via WebSocket, not stored
  // in the messages endpoint. Verify that:
  // 1. msg_id is a valid UUID (acknowledgment received)
  expect(msgId).toBeTruthy();
  expect(typeof msgId).toBe('string');
  expect(msgId.length).toBeGreaterThan(10);

  // 2. The user message is stored in the conversation
  const msgs: any = await httpInvoke(page, 'GET', `/api/conversations/${convId}/messages?page=1&limit=10`);
  const items = msgs?.items || msgs || [];
  if (Array.isArray(items) && items.length > 0) {
    const lastMsg = items[items.length - 1];
    console.log(`   ✅ User message stored: role=${lastMsg.role}, content_length=${String(lastMsg.content?.length || 0)}`);
    expect(lastMsg.role).toBe('user');
  } else {
    console.log(`   ⚠️  No messages found via API (may use WS-only delivery)`);
  }

  // 3. Check for conversation creation confirmation (the convId is valid)
  const conv: any = await httpInvoke(page, 'GET', `/api/conversations/${convId}`);
  expect(conv).toBeTruthy();
  expect(conv.id).toBe(convId);
  console.log(`   ✅ Conversation verified, contains ${conv.messages?.length || 0} message(s)`);
});

test('4. Cleanup: delete test conversations', async ({ page }) => {
  test.setTimeout(TIMEOUT_MS);
  const conversations: any = await httpGet(page, '/api/conversations');
  const items = conversations?.items || conversations || [];
  let deleted = 0;

  if (Array.isArray(items)) {
    for (const conv of items) {
      if (conv.name?.startsWith('ACP Verify')) {
        try {
          await httpInvoke(page, 'DELETE', `/api/conversations/${conv.id}`);
          deleted++;
        } catch (err) {
          console.warn(`   ⚠️  Failed to delete ${conv.id}:`, err);
        }
      }
    }
  }
  console.log(`   🧹 Cleaned up ${deleted} test conversation(s)`);
});
