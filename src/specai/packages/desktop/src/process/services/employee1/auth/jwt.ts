/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * JWT (RFC 7519) signing and verification using Node's native crypto module.
 *
 * No external library required — tokens are HMAC-SHA256 signed.
 * Payload is base64url-encoded JSON (not encrypted, only integrity-protected).
 *
 * @see https://datatracker.ietf.org/doc/html/rfc7519
 */

import * as crypto from 'crypto';

// ── Constants ─────────────────────────────────────────────────────────

/** Algorithm we use for JWT signing. */
const ALGORITHM = 'HS256';

/** Default access token TTL (15 minutes). */
const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;

/** Default refresh token TTL (7 days). */
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// ── Types ─────────────────────────────────────────────────────────────

export type JwtAlgorithm = 'HS256';

export interface JwtHeader {
  alg: JwtAlgorithm;
  typ: 'JWT';
}

export interface JwtAccessPayload {
  sub: string;        // user ID (for online sessions: `online:<email>`)
  username: string;
  type: 'access';
  iat: number;        // issued at (Unix seconds)
  exp: number;        // expires at (Unix seconds)
  /** Present on online (spec-ai.cn) sessions bridged into the local backend. */
  isOnline?: true;
  /** Present on admin credential sessions (embedded EXE credential). */
  isAdmin?: true;
  /** spec-ai.cn subscription plan for online sessions. */
  plan?: string;
  /** spec-ai.cn account email. */
  email?: string;
}

export interface JwtRefreshPayload {
  sub: string;        // user ID
  jti: string;        // token ID (unique, for revocation)
  type: 'refresh';
  iat: number;
  exp: number;
  isOnline?: true;
  isAdmin?: true;
  plan?: string;
  email?: string;
}

export type JwtPayload = JwtAccessPayload | JwtRefreshPayload;

// ── Helpers ───────────────────────────────────────────────────────────

/** Base64url-encode a buffer (no padding). */
function base64urlEncode(data: Buffer): string {
  return data
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

/** Base64url-decode a string back to a Buffer. */
function base64urlDecode(str: string): Buffer {
  const padded = str
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(str.length + ((4 - (str.length % 4)) % 4), '=');
  return Buffer.from(padded, 'base64');
}

/** Create a JWT HMAC-SHA256 signature. */
function sign(input: string, secret: string): string {
  return base64urlEncode(
    crypto.createHmac('sha256', secret).update(input).digest(),
  );
}

// ── Public API ────────────────────────────────────────────────────────

/**
 * Generate a deterministic JWT secret for a user.
 * Uses a master secret (app key) + user-specific salt.
 */
export function deriveUserSecret(masterSecret: string, userId: string): string {
  const hash = crypto.createHash('sha256').update(`${masterSecret}:${userId}`).digest('hex');
  return hash;
}

/**
 * Generate a random master secret for the application.
 * Called once on first startup; persisted in the database.
 */
export function generateMasterSecret(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Sign an access token (short-lived).
 *
 * @param userId   - The user's UUID.
 * @param username - The user's display name.
 * @param secret   - The user-specific derived secret.
 * @param ttlMs    - Optional TTL override (defaults to 15 min).
 */
export function signAccessToken(
  userId: string,
  username: string,
  secret: string,
  ttlMs: number = ACCESS_TOKEN_TTL_MS,
  extra?: Pick<JwtAccessPayload, 'isOnline' | 'isAdmin' | 'plan' | 'email'>,
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: JwtAccessPayload = {
    sub: userId,
    username,
    type: 'access',
    iat: now,
    exp: now + Math.floor(ttlMs / 1000),
    ...extra,
  };
  return encode(payload, secret);
}

/**
 * Sign a refresh token (long-lived, with unique JTI for revocation).
 *
 * @param userId   - The user's UUID.
 * @param jti      - Unique token ID (use crypto.randomUUID()).
 * @param secret   - The user-specific derived secret.
 * @param ttlMs    - Optional TTL override (defaults to 7 days).
 */
export function signRefreshToken(
  userId: string,
  jti: string,
  secret: string,
  ttlMs: number = REFRESH_TOKEN_TTL_MS,
  extra?: Pick<JwtRefreshPayload, 'isOnline' | 'isAdmin' | 'plan' | 'email'>,
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: JwtRefreshPayload = {
    sub: userId,
    jti,
    type: 'refresh',
    iat: now,
    exp: now + Math.floor(ttlMs / 1000),
    ...extra,
  };
  return encode(payload, secret);
}

/**
 * Verify and decode a JWT token.
 *
 * @returns The parsed payload if the signature is valid and the token is
 *          not expired, or `null` on failure.
 */
export function verifyToken(token: string, secret: string): JwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const headerRaw = base64urlDecode(parts[0]).toString('utf-8');
    const header: JwtHeader = JSON.parse(headerRaw);
    if (header.alg !== ALGORITHM || header.typ !== 'JWT') return null;

    const signatureInput = `${parts[0]}.${parts[1]}`;
    const expectedSig = sign(signatureInput, secret);
    // Timing-safe comparison
    if (!crypto.timingSafeEqual(Buffer.from(expectedSig), Buffer.from(parts[2]))) {
      return null;
    }

    const payloadRaw = base64urlDecode(parts[1]).toString('utf-8');
    const payload: JwtPayload = JSON.parse(payloadRaw);

    // Check expiration
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp < now) return null;

    return payload;
  } catch {
    return null;
  }
}

/**
 * Extract the payload without verifying (for read-only purposes, e.g. getting
 * the user ID from a known-good token to look up the user secret).
 *
 * ⚠ Do NOT use this for authorisation — always verify the signature first.
 */
export function decodeUnsafe(token: string): JwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const raw = base64urlDecode(parts[1]).toString('utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// ── Internal ──────────────────────────────────────────────────────────

/** Encode header + payload + signature into a JWT string. */
function encode(payload: JwtPayload, secret: string): string {
  const header: JwtHeader = { alg: ALGORITHM, typ: 'JWT' };
  const headerEncoded = base64urlEncode(Buffer.from(JSON.stringify(header)));
  const payloadEncoded = base64urlEncode(Buffer.from(JSON.stringify(payload)));
  const signatureInput = `${headerEncoded}.${payloadEncoded}`;
  const signature = sign(signatureInput, secret);
  return `${signatureInput}.${signature}`;
}
