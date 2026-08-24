/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * spec-ai.cn usage stats API (APP-API.md §3). Read-only display data.
 */

import { SPEC_AI_STATS } from './constants';
import { specAiFetch } from './client';
import type { SpecAiStats } from './types';

export async function fetchStats(token: string, signal?: AbortSignal): Promise<SpecAiStats> {
  const body = await specAiFetch<{ stats: SpecAiStats }>(SPEC_AI_STATS, { method: 'GET', signal }, { token });
  return body.stats;
}
