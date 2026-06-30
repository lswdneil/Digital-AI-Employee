/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Token repository — pure SQLite data access for the refresh_tokens table.
 */

import type { ISqliteDriver } from '@process/services/database/drivers/ISqliteDriver';

export interface RefreshTokenRow {
  id: string;
  user_id: string;
  token_jti: string;
  expires_at: number;
  revoked: number;
  created_at: number;
}

export class TokenRepository {
  constructor(private readonly db: ISqliteDriver) {}

  /** Ensure the refresh_tokens table exists with indexes. */
  ensureTable(): void {
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS refresh_tokens (" +
      "id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_jti TEXT UNIQUE NOT NULL, " +
      "expires_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, " +
      "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)"
    );
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_refresh_tokens_jti ON refresh_tokens(token_jti)");
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id)");
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires ON refresh_tokens(expires_at)");
  }

  /** Purge all expired tokens. */
  purgeExpired(): void {
    this.db.prepare("DELETE FROM refresh_tokens WHERE expires_at < ?").run(Date.now());
  }

  /** Store a new refresh token record. */
  insert(token: {
    id: string;
    userId: string;
    jti: string;
    expiresAt: number;
    createdAt: number;
  }): void {
    this.db
      .prepare(
        "INSERT INTO refresh_tokens (id, user_id, token_jti, expires_at, revoked, created_at) VALUES (?, ?, ?, ?, 0, ?)"
      )
      .run(token.id, token.userId, token.jti, token.expiresAt, token.createdAt);
  }

  /** Check if a JTI is revoked. Returns true if missing (treat as revoked). */
  isRevoked(jti: string): boolean {
    const row = this.db.prepare("SELECT revoked FROM refresh_tokens WHERE token_jti = ?").get(jti) as
      | { revoked: number }
      | undefined;
    return row ? row.revoked === 1 : true;
  }

  /** Mark a JTI as revoked. */
  revoke(jti: string): void {
    this.db.prepare("UPDATE refresh_tokens SET revoked = 1 WHERE token_jti = ?").run(jti);
  }

  /** Revoke all active tokens for a user. */
  revokeAllForUser(userId: string): void {
    this.db.prepare("UPDATE refresh_tokens SET revoked = 1 WHERE user_id = ? AND revoked = 0").run(userId);
  }
}
