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
import * as fs from 'fs';
import * as path from 'path';
import { loadOrCreateMasterSecret } from './master-secret';
import type { UserRepository } from './user.repository';
import type { UserPublic } from './user.repository';
import type { TokenRepository } from './token.repository';
import { hashPassword, verifyPassword } from './password';
import { verifyAdminLogin } from './admin-credential';
import { fetchWithProxy } from '@process/utils/fetchWithProxy';
import { SPEC_AI_BASE_URL } from '@/common/specai/constants';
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

export type LoginErrorCode = 'invalidCredentials' | 'serverError' | 'unknown' | 'adminExpired';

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

  // ── Online (spec-ai.cn) session bridging ──────────────────────────

  /**
   * Verify an online token against spec-ai.cn (`/api/me`) without sharing the
   * cloud JWT secret, then issue a local JWT session carrying the cloud plan.
   * The local session is stateless (no users/token rows) and identified by
   * `sub = "online:<email>"`; the refresh token is verified by signature only.
   */
  async createOnlineSession(onlineToken: string): Promise<LoginResult> {
    const verified = await this.verifyOnlineToken(onlineToken);
    if (!verified) {
      return { success: false, message: 'Invalid or expired online session', code: 'invalidCredentials' };
    }
    const sub = `online:${verified.email}`;
    const secret = this.getUserSecret(sub);
    const jti = crypto.randomUUID();
    const extra = { isOnline: true as const, plan: verified.plan, email: verified.email };
    return {
      success: true,
      tokens: {
        accessToken: signAccessToken(sub, verified.email, secret, ACCESS_TOKEN_TTL_MS, extra),
        refreshToken: signRefreshToken(sub, jti, secret, REFRESH_TOKEN_TTL_MS, extra),
        tokenType: 'Bearer',
        expiresIn: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
      },
      user: { id: sub, username: verified.email, plan: verified.plan, isOnline: true, email: verified.email },
    };
  }

  private async verifyOnlineToken(onlineToken: string): Promise<{ email: string; plan: string } | null> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetchWithProxy(`${SPEC_AI_BASE_URL}/api/me`, {
          headers: { Authorization: `Bearer ${onlineToken}` },
          signal: controller.signal,
        });
        if (!res.ok) return null;
        const raw = await res.text();
        const json = JSON.parse(raw) as {
          ok: boolean;
          user?: { email?: string | null; phone?: string | null; plan?: string };
        };
        // 手机号账号 email 为 null（云 publicUser 原样返回），必须用 phone 兜底，
        // 否则手机号用户桥接永远 401（2026-08-28 实测定位）。
        const identity = json.user?.email ?? json.user?.phone ?? '';
        if (!json.ok || !identity) return null;
        return { email: identity, plan: json.user?.plan ?? 'free' };
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return null;
    }
  }

  // ── Admin credential login (embedded EXE credential) ──────────────

  /** 首次登录时间记录文件（dataDir 下）。 */
  private adminFirstLoginFile(): string {
    return path.join(this.dataDir, 'admin-first-login.json');
  }

  private readAdminFirstLogin(): number | null {
    try {
      const raw = fs.readFileSync(this.adminFirstLoginFile(), 'utf-8');
      const parsed = JSON.parse(raw) as { firstLoginAt?: number };
      return typeof parsed.firstLoginAt === 'number' ? parsed.firstLoginAt : null;
    } catch {
      return null;
    }
  }

  private writeAdminFirstLogin(at: number): void {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(this.adminFirstLoginFile(), JSON.stringify({ firstLoginAt: at }), 'utf-8');
    } catch {
      // best-effort: 若无法写入（只读磁盘等），仍允许本次登录
    }
  }

  /**
   * 管理员凭证登录（内嵌 EXE 的 admin-credential.enc）。
   *
   * 校验链：凭证存在 → 用户名/密码（scrypt）→ 凭证内嵌 expiresAt →
   * 首次登录起 30 天（firstLoginAt 记录在 dataDir）。
   * 签发 `sub="admin"` + `isAdmin:true` 的无状态本地 JWT；
   * authenticateAccessToken 识别 isAdmin → 返回 isOnline=false 用户（自动满血门控）。
   */
  adminLogin(username: string, password: string): LoginResult {
    const verified = verifyAdminLogin(username, password);
    if (verified.success === false) {
      // Narrow failure union via code presence (success:false | {code,...}).
      if (verified.code === 'missing_credential') {
        return { success: false, message: verified.message, code: 'unknown' };
      }
      if (verified.code === 'expired') {
        return { success: false, message: verified.message, code: 'adminExpired' };
      }
      if (verified.code === 'bad_credentials') {
        return { success: false, message: verified.message, code: 'invalidCredentials' };
      }
      return { success: false, message: 'Admin credential unavailable', code: 'unknown' };
    }

    // 首次登录起 30 天判定
    const ADMIN_SESSION_DAYS = 30;
    const firstLoginAt = this.readAdminFirstLogin();
    if (firstLoginAt === null) {
      // 首次登录：记录当前时间
      this.writeAdminFirstLogin(Date.now());
    } else if (Date.now() - firstLoginAt > ADMIN_SESSION_DAYS * 24 * 60 * 60 * 1000) {
      return {
        success: false,
        message: 'Admin session expired. Please contact to obtain a new credential.',
        code: 'adminExpired',
      };
    }

    const sub = 'admin';
    const secret = this.getUserSecret(sub);
    const jti = crypto.randomUUID();
    const extra = { isAdmin: true as const };
    return {
      success: true,
      tokens: {
        accessToken: signAccessToken(sub, username, secret, ACCESS_TOKEN_TTL_MS, extra),
        refreshToken: signRefreshToken(sub, jti, secret, REFRESH_TOKEN_TTL_MS, extra),
        tokenType: 'Bearer',
        expiresIn: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
      },
      user: { id: sub, username, isOnline: false, isAdmin: true },
    };
  }

  // ── Token verification ────────────────────────────────────────────

  authenticateAccessToken(token: string): UserPublic | null {
    const unsafe = decodeUnsafe(token);
    if (!unsafe || unsafe.type !== 'access') return null;

    const secret = this.getUserSecret(unsafe.sub);
    const payload = verifyToken(token, secret);
    if (!payload || payload.type !== 'access') return null;

    // Bridged online session — no local user row; identity comes from the token.
    if (unsafe.isOnline) {
      return { id: payload.sub, username: payload.username, plan: payload.plan, isOnline: true, email: payload.email };
    }

    // Admin credential session — stateless like online, but local (full power).
    if (unsafe.isAdmin) {
      return { id: payload.sub, username: payload.username, isOnline: false, isAdmin: true };
    }

    return this.userRepo.findByIdPublic(unsafe.sub);
  }

  // ── Token refresh ─────────────────────────────────────────────────

  refreshTokens(refreshToken: string): RefreshResult {
    const unsafe = decodeUnsafe(refreshToken);
    if (!unsafe || unsafe.type !== 'refresh') {
      return { success: false };
    }

    const secret = this.getUserSecret(unsafe.sub);
    const payload = verifyToken(refreshToken, secret);
    if (!payload || payload.type !== 'refresh') {
      return { success: false };
    }

    // Bridged online session: stateless rotation (no local token rows).
    if (unsafe.isOnline) {
      const newJti = crypto.randomUUID();
      const extra = { isOnline: true as const, plan: payload.plan, email: payload.email };
      return {
        success: true,
        tokens: {
          accessToken: signAccessToken(payload.sub, payload.email ?? payload.sub, secret, ACCESS_TOKEN_TTL_MS, extra),
          refreshToken: signRefreshToken(payload.sub, newJti, secret, REFRESH_TOKEN_TTL_MS, extra),
          tokenType: 'Bearer',
          expiresIn: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
        },
      };
    }

    // Admin credential session: stateless rotation, keep isAdmin marker.
    if (unsafe.isAdmin) {
      const newJti = crypto.randomUUID();
      const extra = { isAdmin: true as const };
      return {
        success: true,
        tokens: {
          accessToken: signAccessToken(payload.sub, 'admin', secret, ACCESS_TOKEN_TTL_MS, extra),
          refreshToken: signRefreshToken(payload.sub, newJti, secret, REFRESH_TOKEN_TTL_MS, extra),
          tokenType: 'Bearer',
          expiresIn: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
        },
      };
    }

    const user = this.userRepo.findByIdPublic(unsafe.sub);
    if (!user) return { success: false };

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
