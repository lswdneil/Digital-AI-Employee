/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Employee #1 auth module — JWT-based authentication with password hashing.
 *
 * Architecture:
 *   - jwt.ts           Pure HMAC-SHA256 JWT operations
 *   - password.ts      Pure scrypt password hashing
 *   - master-secret.ts Master secret persistence
 *   - user.repository.ts  SQLite data access for users table
 *   - token.repository.ts SQLite data access for refresh_tokens table
 *   - auth.service.ts  Business logic (login, refresh, register)
 *   - user-store.ts    Backward-compatible facade (preferred for legacy callers)
 *
 * New code should depend on AuthService, UserRepository, or TokenRepository
 * directly. UserStore is kept for backward compatibility.
 */

export { UserStore } from './user-store';
export { hashPassword, verifyPassword } from './password';
export {
  signAccessToken,
  signRefreshToken,
  verifyToken,
  decodeUnsafe,
  deriveUserSecret,
  generateMasterSecret,
} from './jwt';
export type { JwtAccessPayload, JwtRefreshPayload, JwtPayload } from './jwt';

// New refactored exports
export { AuthService } from './auth.service';
export type {
  AuthServiceOptions,
  LoginResult,
  LoginOk,
  LoginFail,
  LoginErrorCode,
  RefreshResult,
  RefreshOk,
  RefreshFail,
  JwtTokens,
} from './auth.service';
export { UserRepository } from './user.repository';
export type { UserRow, UserPublic } from './user.repository';
export { TokenRepository } from './token.repository';
export type { RefreshTokenRow } from './token.repository';
export { loadOrCreateMasterSecret } from './master-secret';
