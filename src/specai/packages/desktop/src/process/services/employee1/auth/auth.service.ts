/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Auth service — business logic for authentication.
 *
 * Orchestrates repositories (UserRepository, TokenRepository) and pure
 * functions (jwt, password) to provide login, registration, token refresh,
 * and access token verification.
 */

import * as crypto from 'crypto';
import { loadOrCreateMasterSecret } from './master-secret';
import type { UserRepository } from './user.repository';
import type { UserPublic } from './user.repository';
import type { TokenRepository } from './token.repository';
import { hashPassword, verifyPassword } from './password';
import {
  deriveUserSecret,
  signAccessToken,
  signRefreshToken,
  verifyToken,
  decodeUnsafe,
} from './jwt';
import type { JwtPayload } from './jwt';

// ── Constants ─────────────────────────────────────────────────────────

const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;   // 15 minutes
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

// ── Types ─────────────────────────────────────────────────────────────

export interface JwtTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
}

export interface LoginOk {
  success: true;
  tokens: JwtTokens;
  user: UserPublic;
}

export type LoginErrorCode = 'invalidCredentials' | 'serverError' | 'unknown';

export interface LoginFail {
  success: false;
  message: string;
  code: LoginErrorCode;
}

export type LoginResult = LoginOk | LoginFail;

export interface RefreshOk {
  success: true;
  tokens: JwtTokens;
}

export interface RefreshFail {
  success: false;
  message?: string;
}

export type RefreshResult = RefreshOk | RefreshFail;

// ── Service ───────────────────────────────────────────────────────────

export interface AuthServiceOptions {
  dbPath?: string;
}

export class AuthService {
  private userRepo: UserRepository;
  private tokenRepo: TokenRepository;
  private masterSecret: string;
  private dataDir: string;

  constructor(
    userRepo: UserRepository,
    tokenRepo: TokenRepository,
    dataDir: string,
    masterSecret?: string,
  ) {
    this.userRepo = userRepo;
    this.tokenRepo = tokenRepo;
    this.dataDir = dataDir;
    this.masterSecret = masterSecret ?? loadOrCreateMasterSecret(dataDir);
  }

  // ── Initialisation ────────────────────────────────────────────────

  /** Ensure required tables exist. Safe to call multiple times. */
  ensureTables(): void {
    this.userRepo.ensureTable();
    this.tokenRepo.ensureTable();
  }

  // ── Queries ────────────────────────────────────────────────────────

  getUserCount(): number {
    return this.userRepo.count();
  }

  needsSetup(): boolean {
    return this.userRepo.count() === 0;
  }

  // ── Registration ──────────────────────────────────────────────────

  createUser(username: string, password: string): UserPublic | null {
    if (this.userRepo.existsByUsername(username)) return null;

    const id = crypto.randomUUID();
    const now = Date.now();
    const pwHash = hashPassword(password);

    this.userRepo.insert({ id, username, passwordHash: pwHash, createdAt: now, updatedAt: now });
    return { id, username };
  }

  setupFirstUser(username: string, password: string): LoginResult {
    if (this.userRepo.count() > 0) {
      return { success: false, message: 'Setup already completed', code: 'unknown' };
    }
    const user = this.createUser(username, password);
    if (!user) {
      return { success: false, message: 'Failed to create user', code: 'serverError' };
    }
    return this.login(username, password);
  }

  // ── Login ─────────────────────────────────────────────────────────

  login(username: string, password: string): LoginResult {
    const user = this.userRepo.findByUsername(username);
    if (!user) {
      return { success: false, message: 'Invalid username or password', code: 'invalidCredentials' };
    }

    if (!verifyPassword(password, user.password_hash)) {
      return { success: false, message: 'Invalid username or password', code: 'invalidCredentials' };
    }

    const secret = this.getUserSecret(user.id);
    const jti = crypto.randomUUID();
    const accessToken = signAccessToken(user.id, user.username, secret, ACCESS_TOKEN_TTL_MS);
    const refreshToken = signRefreshToken(user.id, jti, secret, REFRESH_TOKEN_TTL_MS);

    this.tokenRepo.purgeExpired();
    this.tokenRepo.insert({
      id: crypto.randomUUID(),
      userId: user.id,
      jti,
      expiresAt: Date.now() + REFRESH_TOKEN_TTL_MS,
      createdAt: Date.now(),
    });

    this.userRepo.updateLastLogin(user.id, Date.now());

    return {
      success: true,
      tokens: {
        accessToken,
        refreshToken,
        tokenType: 'Bearer',
        expiresIn: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
      },
      user: { id: user.id, username: user.username },
    };
  }

  // ── Token verification ────────────────────────────────────────────

  authenticateAccessToken(token: string): UserPublic | null {
    const unsafe = decodeUnsafe(token);
    if (!unsafe || unsafe.type !== 'access') return null;

    const user = this.userRepo.findByIdPublic(unsafe.sub);
    if (!user) return null;

    const secret = this.getUserSecret(user.id);
    const payload = verifyToken(token, secret);
    if (!payload || payload.type !== 'access') return null;

    return user;
  }

  // ── Token refresh ─────────────────────────────────────────────────

  refreshTokens(refreshToken: string): RefreshResult {
    const unsafe = decodeUnsafe(refreshToken);
    if (!unsafe || unsafe.type !== 'refresh') {
      return { success: false };
    }

    const user = this.userRepo.findByIdPublic(unsafe.sub);
    if (!user) return { success: false };

    const secret = this.getUserSecret(user.id);
    const payload = verifyToken(refreshToken, secret);
    if (!payload || payload.type !== 'refresh') {
      return { success: false };
    }

    if (this.tokenRepo.isRevoked(payload.jti)) {
      return { success: false, message: 'Refresh token revoked' };
    }

    // Rotate: revoke old, issue new
    this.tokenRepo.revoke(payload.jti);

    const newJti = crypto.randomUUID();
    const newAT = signAccessToken(user.id, user.username, secret, ACCESS_TOKEN_TTL_MS);
    const newRT = signRefreshToken(user.id, newJti, secret, REFRESH_TOKEN_TTL_MS);

    this.tokenRepo.insert({
      id: crypto.randomUUID(),
      userId: user.id,
      jti: newJti,
      expiresAt: Date.now() + REFRESH_TOKEN_TTL_MS,
      createdAt: Date.now(),
    });

    return {
      success: true,
      tokens: {
        accessToken: newAT,
        refreshToken: newRT,
        tokenType: 'Bearer',
        expiresIn: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
      },
    };
  }

  // ── Account management ─────────────────────────────────────────────

  changePassword(
    userId: string,
    oldPassword: string,
    newPassword: string,
  ): { success: true } | { success: false; message: string } {
    const user = this.userRepo.findById(userId);
    if (!user) {
      return { success: false, message: 'User not found' };
    }
    if (!verifyPassword(oldPassword, user.password_hash)) {
      return { success: false, message: 'Current password is incorrect' };
    }
    const newHash = hashPassword(newPassword);
    this.userRepo.updatePasswordHash(userId, newHash);
    return { success: true };
  }

  changeUsername(
    userId: string,
    newUsername: string,
  ): { success: true } | { success: false; message: string } {
    if (this.userRepo.existsByUsername(newUsername)) {
      return { success: false, message: 'Username already taken' };
    }
    this.userRepo.updateUsername(userId, newUsername);
    return { success: true };
  }

  /** In-memory QR tokens keyed by user ID. */
  private qrTokens = new Map<string, { token: string; expiresAt: number }>();
  private readonly QR_TOKEN_TTL_MS = 5 * 60 * 1000; // 5 minutes

  generateQrToken(userId: string): { token: string; expiresIn: number } {
    const token = crypto.randomBytes(32).toString('hex');
    this.qrTokens.set(userId, { token, expiresAt: Date.now() + this.QR_TOKEN_TTL_MS });
    return { token, expiresIn: Math.floor(this.QR_TOKEN_TTL_MS / 1000) };
  }

  // ── Logout ────────────────────────────────────────────────────────

  /**
   * Log out a user by revoking ALL their active refresh tokens.
   * Silent no-op if the user has no tokens or doesn't exist.
   */
  logout(userId: string): void {
    this.tokenRepo.revokeAllForUser(userId);
  }

  private getUserSecret(userId: string): string {
    return deriveUserSecret(this.masterSecret, userId);
  }
}
