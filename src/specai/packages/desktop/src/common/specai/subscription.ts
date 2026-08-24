/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * spec-ai.cn plans & subscription API (APP-API.md §4).
 *
 * NOTE: payment channels are not integrated yet — creating an order returns
 * `payment.provider = null` with a "payment_channel_pending" message. The
 * client should show the order (amount/orderNo) plus an "payment channel
 * coming soon" notice; once paid, poll `getSubscription` until active.
 */

import {
  SPEC_AI_PLANS,
  SPEC_AI_SUBSCRIPTION,
  SPEC_AI_SUBSCRIPTION_ACTIVATE,
  SPEC_AI_SUBSCRIPTION_ORDERS,
} from './constants';
import { specAiFetch } from './client';
import type { SpecAiCreateOrderResult, SpecAiOrder, SpecAiOrderPeriod, SpecAiPlansResponse, SpecAiSubscription } from './types';

/** Public plan list (no auth required). */
export async function fetchPlans(signal?: AbortSignal): Promise<SpecAiPlansResponse> {
  const body = await specAiFetch<SpecAiPlansResponse>(SPEC_AI_PLANS, { method: 'GET', signal });
  return body;
}

/** Current subscription status. */
export async function fetchSubscription(token: string, signal?: AbortSignal): Promise<SpecAiSubscription> {
  const body = await specAiFetch<{ subscription: SpecAiSubscription }>(
    SPEC_AI_SUBSCRIPTION,
    { method: 'GET', signal },
    { token },
  );
  return body.subscription;
}

/** Create a subscription order (payment channel pending). */
export async function createOrder(
  plan: string,
  period: SpecAiOrderPeriod,
  token: string,
  signal?: AbortSignal,
): Promise<SpecAiCreateOrderResult> {
  return specAiFetch<SpecAiCreateOrderResult>(
    SPEC_AI_SUBSCRIPTION_ORDERS,
    { method: 'POST', body: JSON.stringify({ plan, period }) },
    { token, signal },
  );
}

/** Order history. */
export async function fetchOrders(token: string, signal?: AbortSignal): Promise<SpecAiOrder[]> {
  const body = await specAiFetch<{ orders: SpecAiOrder[] }>(SPEC_AI_SUBSCRIPTION_ORDERS, { method: 'GET', signal }, { token });
  return body.orders;
}

/** Development-mode only: simulate a successful payment. Production returns 403. */
export async function activateOrder(orderNo: string, token: string, signal?: AbortSignal): Promise<void> {
  await specAiFetch<void>(
    SPEC_AI_SUBSCRIPTION_ACTIVATE,
    { method: 'POST', body: JSON.stringify({ orderNo }) },
    { token, signal },
  );
}
