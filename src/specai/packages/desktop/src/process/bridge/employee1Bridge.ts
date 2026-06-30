/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Employee #1 IPC Bridge
 *
 * Defines and registers IPC channels for the Employee1AgentService.
 * Channels defined here are also importable from the renderer process
 * via the same path (no separate ipcBridge section required).
 *
 * @see docs/03-platform-layer.md
 */

import { bridge } from '@office-ai/platform';
import type { AgentSessionEvent } from '@earendil-works/pi-coding-agent';
import type { ImageContent } from '@earendil-works/pi-ai';
import { Employee1AgentService } from '../services/employee1/agent-service';
import type { Employee1InitializeOptions, Employee1SessionState } from '../services/employee1/agent-service';

// ---------------------------------------------------------------------------
// Agent service singleton
// ---------------------------------------------------------------------------

const agentService = new Employee1AgentService();

/** Get the singleton AgentService instance. */
export function getAgentService(): Employee1AgentService {
  return agentService;
}

// ---------------------------------------------------------------------------
// IPC channel definitions
//
// These channels bridge renderer ↔ main process for Employee #1 operations.
//   - Provider channels: renderer invokes → main handles
//   - Emitter channels: main emits → renderer listens
//
// Consumer pattern (renderer):
//   import { e1 } from '@process/bridge/employee1Bridge';
//   const result = await e1.initialize.invoke({ cwd: '/my/project' });
//   e1.event.on((evt) => console.log(evt));
// ---------------------------------------------------------------------------

export const e1 = {
  initialize: bridge.buildProvider<{ ok: true }, Employee1InitializeOptions>('e1:initialize'),
  prompt: bridge.buildProvider<void, { message: string; images?: ImageContent[] }>('e1:prompt'),
  abort: bridge.buildProvider<void, void>('e1:abort'),
  getState: bridge.buildProvider<Employee1SessionState, void>('e1:getState'),
  getBackendStatus: bridge.buildProvider<{ running: boolean; agentType: string; model: string }, void>(
    'e1:getBackendStatus'
  ),
  dispose: bridge.buildProvider<void, void>('e1:dispose'),
  executeTeamTask: bridge.buildProvider<string, string>('e1:executeTeamTask'),
  orchestrate: bridge.buildProvider<string, string>('e1:orchestrate'),
  /** Forwarded AgentSession events from main → renderer */
  event: bridge.buildEmitter<AgentSessionEvent>('e1:event'),
  getChannels: bridge.buildProvider<Array<{ id: string; name: string; platform: string; running: boolean }>, void>('e1:getChannels'),
};

// ---------------------------------------------------------------------------
// Initialisation
// ---------------------------------------------------------------------------

/**
 * Register all Employee #1 IPC handlers in the main process.
 * Call from initAllBridges() in bridge/index.ts.
 */
export function initEmployee1Bridge(): void {
  e1.initialize.provider(async (opts) => {
    await agentService.initialize(opts);
    return { ok: true };
  });

  e1.prompt.provider(async ({ message, images }) => {
    await agentService.prompt(message, images);
  });

  e1.abort.provider(async () => {
    await agentService.abort();
  });

  e1.getState.provider(async () => {
    return agentService.getState();
  });

  e1.getBackendStatus.provider(async () => {
    return agentService.getBackendStatus();
  });

  e1.dispose.provider(async () => {
    await agentService.dispose();
  });

  e1.executeTeamTask.provider(async (task) => {
    return await agentService.executeTeamTask(task);
  });

  e1.getChannels.provider(async () => {
    return agentService.channelManager.getStatuses();
  });

  e1.orchestrate.provider(async (body) => {
    const { getBackendPort } = await import('@/common/adapter/httpBridge');
    const port = getBackendPort();
    if (!port) throw new Error('Backend not ready');
    const res = await fetch(`http://127.0.0.1:${port}/api/employee1/orchestrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    return res.json();
  });
}
