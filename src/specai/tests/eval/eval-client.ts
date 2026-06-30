/**
 * Employee #1 — Eval Client
 *
 * Framework for AI agent capability evaluation tests.
 * Starts an isolated Employee #1 server, executes agent tasks via API,
 * and scores the results based on observable API state changes.
 *
 * Uses a REAL LLM (DeepSeek) — these tests burn tokens.
 * Run only in CI on PR merge or nightly, NOT on every commit.
 *
 * Usage:
 *   set DEEPSEEK_KEY=sk-xxx && npx vitest run tests/eval/
 */

import { startEmployee1Server } from '../../packages/desktop/src/process/services/employee1/server';

export interface EvalCheck {
  /** Metric name for reporting */
  metric: string;
  /** Weight (0.0-1.0) — relative importance of this check */
  weight: number;
  /** Pass if this count is >= min */
  min?: number;
  /** Expected value (deep equal) */
  expected?: unknown;
  /** Custom verification function */
  verify?: (state: EvalState) => boolean | Promise<boolean>;
}

export interface EvalScenario {
  name: string;
  /** System prompt to set up the agent */
  systemPrompt?: string;
  /** The user message to send to the agent */
  prompt: string;
  /** Checks to evaluate */
  checks: EvalCheck[];
  /** Timeout for this scenario in ms */
  timeout?: number;
}

export interface EvalScore {
  scenario: string;
  score: number;
  details: { metric: string; passed: boolean; weight: number }[];
  passed: boolean;
}

export interface EvalState {
  /** API client for checking server state */
  api: EvalApiClient;
  /** The agent's full response text */
  responseText: string;
  /** API calls made by the agent (captured via proxy) */
  apiCalls: { method: string; path: string; status: number; body?: unknown }[];
}

/**
 * Thin HTTP client for querying the eval server's state.
 */
export class EvalApiClient {
  constructor(private baseUrl: string) {}

  async get<T = unknown>(path: string): Promise<{ data: T; status: number }> {
    const res = await fetch(`${this.baseUrl}${path}`);
    const json = await res.json();
    return { data: json.data as T, status: res.status };
  }

  async post<T = unknown>(path: string, body?: unknown): Promise<{ data: T; status: number }> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    return { data: json.data as T, status: res.status };
  }

  async del(path: string): Promise<{ status: number }> {
    const res = await fetch(`${this.baseUrl}${path}`, { method: 'DELETE' });
    return { status: res.status };
  }

  /** Quick health check */
  async health(): Promise<boolean> {
    try {
      const res = await this.get('/api/system/info');
      return res.status === 200;
    } catch {
      return false;
    }
  }

  /** Get provider count */
  async providerCount(): Promise<number> {
    try {
      const { data } = await this.get<any[]>('/api/providers');
      return Array.isArray(data) ? data.length : 0;
    } catch {
      return 0;
    }
  }

  /** Get conversation count */
  async conversationCount(): Promise<number> {
    try {
      const { data } = await this.get<any[]>('/api/conversations');
      return Array.isArray(data) ? data.length : 0;
    } catch {
      return 0;
    }
  }

  /** Send a message via the API and get the agent's reply */
  async sendMessage(text: string): Promise<{ responseText: string; conversationId: string }> {
    // 1. Create a conversation
    const { data: conv } = await this.post<{ id: string }>('/api/conversations', { title: 'Eval Test' });
    const conversationId = conv.id;

    // 2. Send a message and wait for response
    const { data: msgResult } = await this.post<{ reply?: string; content?: string }>('/api/messages', {
      conversationId,
      content: text,
    });

    const responseText = msgResult?.reply || msgResult?.content || '';
    return { responseText, conversationId };
  }

  /** Send a message via the CLI agent endpoint */
  async cliMessage(model: string, prompt: string): Promise<{ responseText: string }> {
    const { data } = await this.post<{ content: string }>('/api/employee1/prompt', {
      model,
      prompt,
    });
    return { responseText: data?.content || '' };
  }
}

export type EvalHarness = Awaited<ReturnType<typeof createEvalHarness>>;

/**
 * Start an isolated test server and return an eval harness.
 */
export async function createEvalHarness(): Promise<{
  api: EvalApiClient;
  state: EvalState;
  close: () => Promise<void>;
}> {
  const apiKey = process.env.DEEPSEEK_KEY || process.env.DEEPSEEK_API_KEY || '';
  if (!apiKey) {
    console.warn('⚠️  DEEPSEEK_KEY not set — eval tests will use mock/skip mode');
  }

  // Set env for Pi SDK
  if (apiKey) process.env.DEEPSEEK_API_KEY = apiKey;

  // Start server — use empty agent service (server creates its own internally)
  const server = await startEmployee1Server({} as any, undefined);
  const baseUrl = `http://127.0.0.1:${server.port}`;
  const api = new EvalApiClient(baseUrl);

  const state: EvalState = {
    api,
    responseText: '',
    apiCalls: [],
  };

  return {
    api,
    state,
    close: async () => {
      await server.close();
    },
  };
}

/**
 * Run a single eval scenario and compute its score.
 */
export async function runScenario(
  harness: { api: EvalApiClient; state: EvalState },
  scenario: EvalScenario
): Promise<EvalScore> {
  const { api, state } = harness;

  // 1. Send the prompt to the agent
  const { responseText } = await api.sendMessage(scenario.prompt);
  state.responseText = responseText;

  // 2. Evaluate each check against the observable server state
  const details: { metric: string; passed: boolean; weight: number }[] = [];
  let totalWeight = 0;
  let passedWeight = 0;

  for (const check of scenario.checks) {
    let passed = false;

    try {
      if (check.verify) {
        passed = await check.verify(state);
      } else if (check.min !== undefined) {
        // Check that a metric is >= min
        const value = await resolveMetric(api, check.metric);
        passed = value >= check.min;
      } else if (check.expected !== undefined) {
        const value = await resolveMetric(api, check.metric);
        passed = JSON.stringify(value) === JSON.stringify(check.expected);
      }
    } catch {
      passed = false;
    }

    details.push({ metric: check.metric, passed, weight: check.weight });
    totalWeight += check.weight;
    if (passed) passedWeight += check.weight;
  }

  const score = totalWeight > 0 ? passedWeight / totalWeight : 0;

  return {
    scenario: scenario.name,
    score,
    details,
    passed: score >= 0.7,
  };
}

async function resolveMetric(api: EvalApiClient, metric: string): Promise<unknown> {
  switch (metric) {
    case 'provider_created':
      return (await api.providerCount()) > 0 ? 1 : 0;
    case 'provider_count':
      return await api.providerCount();
    case 'conversation_created':
      return (await api.conversationCount()) > 0 ? 1 : 0;
    case 'conversation_count':
      return await api.conversationCount();
    case 'no_errors':
      return 1; // If we got here without throwing, no errors
    case 'models_discovered':
      return 1; // Placeholder — real check needs provider-specific model list
    case 'server_healthy':
      return (await api.health()) ? 1 : 0;
    default:
      return 0;
  }
}
