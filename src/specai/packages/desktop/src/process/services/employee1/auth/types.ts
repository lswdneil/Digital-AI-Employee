/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Auth-domain types specific to the Employee #1 backend (Node.js process).
 *
 * These represent server-internal wire formats and DB row types that
 * should not leak into the renderer. Shared types (JwtTokens, AuthUser)
 * live in @/common/auth/types.ts.
 */

// ── Backend auth status response ──────────────────────────────────────

/**
 * Raw response from the backend `/api/auth/status` endpoint.
 *
 * Uses snake_case fields to match the backend wire format (Node.js HTTP
 * server). The rest of the client codebase uses camelCase — this type
 * is consumed at the HTTP boundary and converted if needed.
 */
export type AuthStatusResponse = {
  success?: boolean;
  needs_setup?: boolean;
  user_count?: number;
  is_authenticated?: boolean;
};
