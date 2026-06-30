/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Platform-to-AuthType inference.
 *
 * Uses ordered substring matching against the platform name (lowercased).
 * More specific prefixes MUST be checked before generic ones (e.g.
 * "gemini-with-google-auth" before "gemini") to avoid false matches.
 */

import { AuthType } from '@office-ai/aioncli-core';
import { isNewApiPlatform } from '@/common/utils/platformConstants';

/**
 * Derive the auth type for a given platform name.
 *
 * @param platform - The platform name (case-insensitive).
 * @returns The corresponding AuthType. Defaults to USE_OPENAI for unknown platforms.
 */
export function getAuthTypeFromPlatform(platform: string): AuthType {
  const platformLower = platform?.toLowerCase() || '';

  // Order matters: check most specific prefixes first.
  // "gemini-with-google-auth" must precede plain "gemini".
  if (platformLower.includes('gemini-with-google-auth')) {
    return AuthType.LOGIN_WITH_GOOGLE;
  }

  if (platformLower.includes('gemini-vertex-ai')) {
    return AuthType.USE_VERTEX_AI;
  }

  if (platformLower.includes('gemini')) {
    return AuthType.USE_GEMINI;
  }

  if (platformLower.includes('anthropic') || platformLower.includes('claude')) {
    return AuthType.USE_ANTHROPIC;
  }

  if (platformLower.includes('bedrock')) {
    return AuthType.USE_BEDROCK;
  }

  // Fallback: OpenAI-compatible protocol (OpenRouter, DeepSeek, new-api, etc.)
  return AuthType.USE_OPENAI;
}

/**
 * Resolve the auth type for a provider configuration.
 *
 * Priority:
 *   1. Explicit `auth_type` field (if present).
 *   2. Per-model protocol override (new-api platform only, via `model_protocols`).
 *   3. Platform name inference (via `getAuthTypeFromPlatform`).
 *
 * @param provider - Provider config with platform, optional auth_type, and
 *                   optional per-model protocol overrides.
 * @returns The resolved AuthType.
 */
export function getProviderAuthType(provider: {
  platform: string;
  auth_type?: AuthType;
  model_protocols?: Record<string, string>;
  use_model?: string;
}): AuthType {
  // Prefer explicitly specified auth_type
  if (provider.auth_type) {
    return provider.auth_type;
  }

  // new-api platform: check per-model protocol override
  if (isNewApiPlatform(provider.platform) && provider.use_model && provider.model_protocols) {
    const protocol = provider.model_protocols[provider.use_model];
    if (protocol) {
      return getAuthTypeFromPlatform(protocol);
    }
  }

  // Fall back to platform name inference
  return getAuthTypeFromPlatform(provider.platform);
}
