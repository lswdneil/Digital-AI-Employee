/**
 * Employee #1 Test Harness
 *
 * Wraps Pi SDK's AgentSession in a controllable test environment.
 * Replaces manual `vi.mock()` with deterministic faux LLM responses.
 *
 * Usage:
 * ```ts
 * import { createEmployee1Harness } from '@process/test-util/create-employee1-harness';
 *
 * const h = await createEmployee1Harness();
 * h.setResponses([{ type: 'text', text: 'Hello!' }]);
 * await h.session.prompt('Hi');
 * expect(h.getAssistantText()).toContain('Hello!');
 * h.cleanup();
 * ```
 *
 * Design: standalone — does NOT depend on Pi SDK's test-only exports.
 */

import { vi } from 'vitest';
import type { Mock } from 'vitest';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface HarnessResponse {
  type: 'text' | 'tool_use' | 'error';
  text?: string;
  name?: string;
  input?: Record<string, unknown>;
  error?: string;
}

export interface Employee1Harness {
  /** The mock createAgentSession function — pass to vi.mock factories */
  mockCreateAgentSession: Mock;
  /** The mock session object with controllable prompt/events */
  session: MockAgentSession;
  /** Set what the faux LLM returns on the next prompt call */
  setResponses: (responses: HarnessResponse[]) => void;
  /** Append responses to the queue */
  appendResponses: (responses: HarnessResponse[]) => void;
  /** Get the assistant's last response text */
  getAssistantText: () => string;
  /** Get all assistant response texts */
  getAllAssistantTexts: () => string[];
  /** Get events fired during the test */
  events: Record<string, unknown>[];
  /** Cleanup temp dirs and reset state */
  cleanup: () => void;
}

interface MockAgentSession {
  model: { id: string; provider: string; name: string };
  messages: { role: string; content: string }[];
  sessionId: string;
  sessionName: string;
  isStreaming: boolean;
  prompt: Mock;
  abort: Mock;
  dispose: Mock;
  subscribe: Mock;
  getActiveToolNames: () => string[];
  getLastAssistantText: () => string;
}

// ---------------------------------------------------------------------------
// Harness factory
// ---------------------------------------------------------------------------

export function createEmployee1Harness(): Employee1Harness {
  const responseQueue: HarnessResponse[] = [];
  const events: Record<string, unknown>[] = [];
  const messages: { role: string; content: string }[] = [];

  // Create the mock session
  const session: MockAgentSession = {
    model: { id: 'test-model', provider: 'faux', name: 'Test Model' },
    messages,
    sessionId: `test-sess-${Date.now()}`,
    sessionName: 'Test Session',
    isStreaming: false,
    prompt: vi.fn(async (text: string) => {
      // Record user message
      messages.push({ role: 'user', content: text });

      // Fire events as real session would
      events.push({ type: 'agent_start', sessionId: session.sessionId });
      events.push({ type: 'content_block_delta', delta: { text: '(mock)' } });

      // Pick from response queue
      const resp = responseQueue.shift();
      if (!resp) {
        messages.push({ role: 'assistant', content: `Mock response for: ${text.slice(0, 50)}...` });
      } else if (resp.type === 'text') {
        messages.push({ role: 'assistant', content: resp.text ?? '' });
      } else if (resp.type === 'error') {
        throw new Error(resp.error ?? 'mock error');
      }
      // tool_use type fires tool call event
      if (resp?.type === 'tool_use') {
        events.push({
          type: 'tool_call',
          tool: resp.name,
          input: resp.input,
        });
      }

      events.push({ type: 'agent_end', sessionId: session.sessionId });
    }),
    abort: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    subscribe: vi.fn((cb: (event: Record<string, unknown>) => void) => {
      // Immediately subscribe — store cb for future events
      return vi.fn(); // unsubscribe
    }),
    getActiveToolNames: () => ['read', 'bash', 'edit', 'write'],
    getLastAssistantText: () => {
      const last = [...messages].reverse().find((m) => m.role === 'assistant');
      return last?.content ?? '';
    },
  };

  const mockCreateAgentSession = vi.fn(async (_opts?: unknown) => {
    // Simulate what real createAgentSession returns:
    // Some tests expect { session } wrapper, some expect direct AgentSession
    return { session };
  });

  return {
    mockCreateAgentSession,
    session,
    setResponses(responses: HarnessResponse[]) {
      responseQueue.length = 0;
      responseQueue.push(...responses);
    },
    appendResponses(responses: HarnessResponse[]) {
      responseQueue.push(...responses);
    },
    getAssistantText: () => session.getLastAssistantText(),
    getAllAssistantTexts: () =>
      messages.filter((m) => m.role === 'assistant').map((m) => m.content),
    events,
    cleanup: () => {
      vi.clearAllMocks();
      responseQueue.length = 0;
      messages.length = 0;
      events.length = 0;
    },
  };
}

/**
 * Create a vi.mock factory for @earendil-works/pi-coding-agent
 * that uses the passed harness's mock.
 *
 * Usage in test files:
 * ```ts
 * const h = createEmployee1Harness();
 * vi.mock('@earendil-works/pi-coding-agent', () => harnessMockFactory(h));
 * ```
 */
export function harnessMockFactory(h: Employee1Harness) {
  return {
    createAgentSession: h.mockCreateAgentSession,
    AgentSession: vi.fn(),
  };
}
