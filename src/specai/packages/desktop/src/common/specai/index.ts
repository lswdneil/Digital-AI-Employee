/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * spec-ai.cn online API client — public barrel.
 * Mirrors APP-API.md (API v0.5.0).
 */

export { SPEC_AI_BASE_URL } from './constants';
export { SpecAiError, specAiFetch, setSpecAiBaseUrl, getSpecAiBaseUrl } from './client';
export { resolveEntitlements, canUseFeature, featureLimit } from './gates';
export type { SpecAiGateFeature, Entitlements, ResolveEntitlementsInput } from './gates';
export * from './auth';
export * from './license';
export * from './subscription';
export * from './stats';
export * from './types';
export { getStoredOnlineToken, storeOnlineToken, clearStoredOnlineToken, getStoredOnlineUser, storeOnlineUser } from './storage';
