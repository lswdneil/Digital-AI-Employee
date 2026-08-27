/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * UserStore — backward-compatible facade over the refactored auth module.
 *
 * Wraps AuthService into the original UserStore API so existing callers
 * (server.ts, index.ts) work without changes.
 *
 * @see auth.service.ts — new business-logic layer
 * @see user.repository.ts — pure SQL access for users
 * @see token.repository.ts — pure SQL access for refresh_tokens
 */

import * as path from 'path';
import { BetterSqlite3Driver } from '@process/services/database/drivers/BetterSqlite3Driver';
import type { ISqliteDriver } from '@process/services/database/drivers/ISqliteDriver';
import { getDataPath } from '@process/utils/utils';
import { UserRepository } from './user.repository';
import type { UserPublic } from './user.repository';
import { TokenRepository } from './token.repository';
import { AuthService } from './auth.service';
import type { LoginResult, RefreshResult } from './auth.service';

/**
 * Legacy facade for UserStore.
 *
 * Methods mirror the original API exactly. New code should prefer
 * AuthService, UserRepository, or TokenRepository directly.
 */
export class UserStore {
  private authService: AuthService;
  private db: ISqliteDriver;

  /**
   * @param dbOrPath - ISqliteDriver instance (DI) or DB file path.
   *                   Defaults to `<getDataPath()>/specai.db`.
   */
  constructor(dbOrPath?: ISqliteDriver | string) {
    const { driver, dataDir } = this.resolveDriver(dbOrPath);
    this.db = driver;
    const userRepo = new UserRepository(this.db);
    const tokenRepo = new TokenRepository(this.db);
    this.authService = new AuthService(userRepo, tokenRepo, dataDir);
    this.authService.ensureTables();
  }

  close(): void {
    this.db.close();
  }

  /** @deprecated Use AuthService.getUserCount() instead. */
  getUserCount(): number {
    return this.authService.getUserCount();
  }

  /** @deprecated Use AuthService.needsSetup() instead. */
  needsSetup(): boolean {
    return this.authService.needsSetup();
  }

  /** @deprecated Use AuthService.createUser() instead. */
  createUser(username: string, password: string): UserPublic | null {
    return this.authService.createUser(username, password);
  }

  /** @deprecated Use AuthService.setupFirstUser() instead. */
  setupFirstUser(username: string, password: string): LoginResult {
    return this.authService.setupFirstUser(username, password);
  }

  /** @deprecated Use AuthService.login() instead. */
  login(username: string, password: string): LoginResult {
    return this.authService.login(username, password);
  }

  /** @deprecated Use AuthService.authenticateAccessToken() instead. */
  authenticateAccessToken(token: string): UserPublic | null {
    return this.authService.authenticateAccessToken(token);
  }

  /** @deprecated Use AuthService.refreshTokens() instead. */
  refreshTokens(refreshToken: string): RefreshResult {
    return this.authService.refreshTokens(refreshToken);
  }

  /** Bridge a spec-ai.cn online token into a local session. */
  createOnlineSession(onlineToken: string): Promise<LoginResult> {
    return this.authService.createOnlineSession(onlineToken);
  }

  /** Login with the embedded admin credential (EXE resource). */
  adminLogin(username: string, password: string): LoginResult {
    return this.authService.adminLogin(username, password);
  }

  /** @deprecated Use AuthService.logout() instead. */
  logout(userId: string): void {
    this.authService.logout(userId);
  }

  changePassword(
    userId: string,
    oldPassword: string,
    newPassword: string,
  ): { success: true } | { success: false; message: string } {
    return this.authService.changePassword(userId, oldPassword, newPassword);
  }

  changeUsername(
    userId: string,
    newUsername: string,
  ): { success: true } | { success: false; message: string } {
    return this.authService.changeUsername(userId, newUsername);
  }

  generateQrToken(userId: string): { token: string; expiresIn: number } {
    return this.authService.generateQrToken(userId);
  }

  // ── Private ────────────────────────────────────────────────────────

  private resolveDriver(
    dbOrPath?: ISqliteDriver | string,
  ): { driver: ISqliteDriver; dataDir: string } {
    if (dbOrPath && typeof dbOrPath === 'object' && 'prepare' in dbOrPath) {
      return { driver: dbOrPath, dataDir: getDataPath() };
    }
    const dbPath =
      typeof dbOrPath === 'string' ? dbOrPath : path.join(getDataPath(), 'specai.db');
    return {
      driver: new BetterSqlite3Driver(dbPath),
      dataDir: path.dirname(dbPath),
    };
  }
}
