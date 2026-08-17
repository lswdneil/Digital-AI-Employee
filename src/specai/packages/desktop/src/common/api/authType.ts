/**
 * @license
 * Copyright 2025 SPEC 1# (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Provider authentication type enum.
 *
 * Local definition replacing the former `@office-ai/aioncli-core` import
 * (that SDK bundled Node-only wasm/native assets and has been removed).
 * String values are kept stable so persisted provider configs (e.g.
 * `provider.auth_type === 'openai'`) remain compatible.
 */

export type AuthType =
  | 'oauth-personal'
  | 'gemini-api-key'
  | 'vertex-ai'
  | 'cloud-shell'
  | 'compute-default-credentials'
  | 'openai'
  | 'anthropic'
  | 'bedrock';

export const AuthType = {
  LOGIN_WITH_GOOGLE: 'oauth-personal',
  USE_GEMINI: 'gemini-api-key',
  USE_VERTEX_AI: 'vertex-ai',
  LEGACY_CLOUD_SHELL: 'cloud-shell',
  COMPUTE_ADC: 'compute-default-credentials',
  USE_OPENAI: 'openai',
  USE_ANTHROPIC: 'anthropic',
  USE_BEDROCK: 'bedrock',
} as const;
