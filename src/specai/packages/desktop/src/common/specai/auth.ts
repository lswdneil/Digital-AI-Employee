/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * spec-ai.cn online account auth API (APP-API.md §2).
 */

import {
  SPEC_AI_AUTH_BIND,
  SPEC_AI_AUTH_CHANGE_PASSWORD,
  SPEC_AI_AUTH_DEACTIVATE,
  SPEC_AI_AUTH_LOGIN,
  SPEC_AI_AUTH_ME,
  SPEC_AI_AUTH_REGISTER,
  SPEC_AI_AUTH_RESET_PASSWORD,
  SPEC_AI_AUTH_REVOKE_ALL,
  SPEC_AI_AUTH_SEND_CODE,
} from './constants';
import { specAiFetch } from './client';
import type { SpecAiAuthMethod, SpecAiLoginResult, SpecAiSendCodePurpose, SpecAiUser } from './types';

// ── Verification code ─────────────────────────────────────────────────

export interface SpecAiSendCodeResult {
  delivered: boolean;
}

/**
 * Request a 6-digit verification code (10 min validity, one-time use).
 * Rate limit: 5 sends/hour/target.
 */
export async function sendCode(
  target: string,
  purpose: SpecAiSendCodePurpose,
  signal?: AbortSignal,
): Promise<SpecAiSendCodeResult> {
  return specAiFetch<SpecAiSendCodeResult>(
    SPEC_AI_AUTH_SEND_CODE,
    { method: 'POST', body: JSON.stringify({ target, purpose }) },
    { signal },
  );
}

// ── Register ──────────────────────────────────────────────────────────

export type SpecAiRegisterParams =
  | { method: 'email'; email: string; password: string; code: string }
  | { method: 'phone'; phone: string; code: string };

/** Register a new online account (code must come from send-code purpose=register). */
export async function register(params: SpecAiRegisterParams, signal?: AbortSignal): Promise<SpecAiLoginResult> {
  return specAiFetch<SpecAiLoginResult>(SPEC_AI_AUTH_REGISTER, { method: 'POST', body: JSON.stringify(params) }, { signal });
}

// ── Login ─────────────────────────────────────────────────────────────

export type SpecAiLoginParams =
  | { method: 'email'; email: string; password: string }
  | { method: 'phone'; phone: string; code: string };

/** Login; JWT valid for 30 days. Rate limit: 5 failures/10 min. */
export async function login(params: SpecAiLoginParams, signal?: AbortSignal): Promise<SpecAiLoginResult> {
  return specAiFetch<SpecAiLoginResult>(SPEC_AI_AUTH_LOGIN, { method: 'POST', body: JSON.stringify(params) }, { signal });
}

// ── Current user ──────────────────────────────────────────────────────

/** Validate the stored token on startup; 401 means it expired. */
export async function fetchMe(token: string, signal?: AbortSignal): Promise<SpecAiUser> {
  const body = await specAiFetch<{ user: SpecAiUser }>(SPEC_AI_AUTH_ME, { method: 'GET', signal }, { token });
  return body.user;
}

// ── Password & session management ─────────────────────────────────────

export interface SpecAiResetPasswordParams {
  email: string;
  code: string;
  newPassword: string;
}

/** Reset password (email accounts only); revokes all tokens afterwards. */
export async function resetPassword(params: SpecAiResetPasswordParams, signal?: AbortSignal): Promise<void> {
  await specAiFetch<void>(SPEC_AI_AUTH_RESET_PASSWORD, { method: 'POST', body: JSON.stringify(params) }, { signal });
}

/** Change password (email accounts only). */
export async function changePassword(
  oldPassword: string,
  newPassword: string,
  token: string,
  signal?: AbortSignal,
): Promise<void> {
  await specAiFetch<void>(
    SPEC_AI_AUTH_CHANGE_PASSWORD,
    { method: 'POST', body: JSON.stringify({ oldPassword, newPassword }) },
    { token, signal },
  );
}

/** Revoke all sessions (every issued token becomes invalid immediately). */
export async function revokeAllSessions(token: string, signal?: AbortSignal): Promise<void> {
  await specAiFetch<void>(SPEC_AI_AUTH_REVOKE_ALL, { method: 'POST', body: JSON.stringify({}) }, { token, signal });
}

export type SpecAiBindParams =
  | { method: 'email'; email: string; code: string }
  | { method: 'phone'; phone: string; code: string };

/** Bind/switch a second identity (code must come from send-code purpose=bind). */
export async function bindIdentity(params: SpecAiBindParams, token: string, signal?: AbortSignal): Promise<void> {
  await specAiFetch<void>(SPEC_AI_AUTH_BIND, { method: 'POST', body: JSON.stringify(params) }, { token, signal });
}

/**
 * Deactivate (soft delete) the account.
 * Email accounts pass their password; phone accounts pass a login-purpose code.
 */
export async function deactivateAccount(
  params: { password: string } | { code: string },
  token: string,
  signal?: AbortSignal,
): Promise<void> {
  await specAiFetch<void>(SPEC_AI_AUTH_DEACTIVATE, { method: 'POST', body: JSON.stringify(params) }, { token, signal });
}

export type { SpecAiAuthMethod };
