/**
 * Employee #1 — Core Eval Scenarios
 *
 * Tests agent capabilities using a REAL LLM (DeepSeek).
 * These tests BURN TOKENS — run only in CI on PR merges or nightly.
 *
 * Prerequisites:
 *   set DEEPSEEK_KEY=sk-xxx
 *
 * Run:
 *   npx vitest run tests/eval/ --project eval
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createEvalHarness, runScenario, type EvalHarness } from './eval-client';

const API_KEY = process.env.DEEPSEEK_KEY || process.env.DEEPSEEK_API_KEY || '';

// Skip all eval tests if no API key
const describeOrSkip = API_KEY ? describe : describe.skip;

// ── Eval Harness Lifecycle ──────────────────────────────────────────────

let harness: EvalHarness;

beforeAll(async () => {
  harness = await createEvalHarness();
}, 30000); // 30s for server startup

afterAll(async () => {
  if (harness) await harness.close();
});

// ── Scenario 1: Server Health ───────────────────────────────────────────

describeOrSkip('Eval: Server Health', () => {
  it('server is running and responds to health check', async () => {
    const healthy = await harness.api.health();
    expect(healthy).toBe(true);
  });
});

// ── Scenario 2: Add Provider ────────────────────────────────────────────

describeOrSkip('Eval: Provider Management', () => {
  it('can add a DeepSeek provider via API', async () => {
    const score = await runScenario(harness, {
      name: 'Add DeepSeek Provider',
      prompt: '帮我添加 DeepSeek provider，使用 ' + API_KEY.slice(0, 10) + '... 作为密钥',
      checks: [
        { metric: 'no_errors', weight: 0.2 },
        { metric: 'provider_count', weight: 0.5, min: 1 },
        { metric: 'server_healthy', weight: 0.3 },
      ],
      timeout: 60000,
    });
    console.log(`[Add Provider] Score: ${score.score.toFixed(2)} — ${score.passed ? 'PASS' : 'FAIL'}`);
    expect(score.passed).toBe(true);
  });
});

// ── Scenario 3: List Providers ──────────────────────────────────────────

describeOrSkip('Eval: Provider Listing', () => {
  it('can list registered providers', async () => {
    const count = await harness.api.providerCount();
    expect(count).toBeGreaterThanOrEqual(0);
    console.log(`[List Providers] Found ${count} providers`);
  });
});

// ── Scenario 4: Create Conversation ─────────────────────────────────────

describeOrSkip('Eval: Conversation Management', () => {
  it('can create a conversation', async () => {
    const score = await runScenario(harness, {
      name: 'Create Conversation',
      prompt: '帮我创建一个叫"测试对话"的对话',
      checks: [
        { metric: 'no_errors', weight: 0.3 },
        { metric: 'conversation_count', weight: 0.4, min: 1 },
        { metric: 'server_healthy', weight: 0.3 },
      ],
    });
    console.log(`[Create Conversation] Score: ${score.score.toFixed(2)} — ${score.passed ? 'PASS' : 'FAIL'}`);
    expect(score.passed).toBe(true);
  });
});

// ── Scenario 5: Send Message ────────────────────────────────────────────

describeOrSkip('Eval: Messaging', () => {
  it('can send a message and get a response', async () => {
    const { responseText } = await harness.api.sendMessage('你好，请用一句话回答：1+1等于几？');
    expect(responseText.length).toBeGreaterThan(0);
    expect(responseText).toMatch(/2|二|two/i);
    console.log(`[Send Message] Response: "${responseText.slice(0, 60)}..."`);
  }, 60000);
});

// ── Scenario 6: List Conversations ──────────────────────────────────────

describeOrSkip('Eval: Conversation Listing', () => {
  it('can list conversations after creating one', async () => {
    const count = await harness.api.conversationCount();
    expect(count).toBeGreaterThanOrEqual(1);
    console.log(`[List Conversations] Found ${count} conversations`);
  });
});

// ── Scenario 7: Delete Conversation ─────────────────────────────────────

describeOrSkip('Eval: Conversation Deletion', () => {
  it('can delete a conversation', async () => {
    const { data: conversations } = await harness.api.get<any[]>('/api/conversations');
    if (conversations && conversations.length > 0) {
      const id = conversations[0].id || conversations[0].conversationId;
      const { status } = await harness.api.del(`/api/conversations/${id}`);
      expect(status).toBe(200);
      // Verify deletion
      const newCount = await harness.api.conversationCount();
      expect(newCount).toBe(conversations.length - 1);
      console.log(`[Delete Conversation] Deleted ${id}, ${conversations.length - 1} remaining`);
    } else {
      console.log('[Delete Conversation] No conversations to delete — skipping');
    }
  });
});

// ── Scenario 8: CLI Agent Prompt ────────────────────────────────────────

describeOrSkip('Eval: CLI Agent', () => {
  it('can prompt the CLI agent endpoint', async () => {
    const { responseText } = await harness.api.cliMessage('deepseek-chat', '请用3个词描述今天的天气（假设晴天）');
    expect(responseText.length).toBeGreaterThan(0);
    console.log(`[CLI Agent] Response: "${responseText.slice(0, 60)}..."`);
  }, 60000);
});

// ── Scenario 9: WebSocket Echo ──────────────────────────────────────────

describeOrSkip('Eval: WebSocket', () => {
  it('WebSocket endpoint is reachable', async () => {
    const wsUrl = harness.api['baseUrl'].replace('http', 'ws') + '/ws';
    const ws = new WebSocket(wsUrl);
    const result = await new Promise<boolean>((resolve) => {
      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'ping' }));
      };
      ws.onmessage = () => {
        ws.close();
        resolve(true);
      };
      ws.onerror = () => resolve(false);
      setTimeout(() => resolve(false), 5000);
    });
    expect(result).toBe(true);
  }, 10000);
});

// ── Scenario 10: Error Handling ─────────────────────────────────────────

describeOrSkip('Eval: Error Handling', () => {
  it('server handles invalid provider gracefully', async () => {
    const res = await harness.api.post('/api/providers/detect', {
      base_url: 'https://invalid-provider.xyz/v1',
    });
    expect(res.status).toBe(200);
    // Should return null or error gracefully (not crash)
    console.log(`[Error Handling] Invalid provider detection: status=${res.status}`);
  });
});
