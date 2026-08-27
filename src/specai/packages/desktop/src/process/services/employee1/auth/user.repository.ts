/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * User repository — pure SQLite data access for the users table.
 */

import type { ISqliteDriver } from '@process/services/database/drivers/ISqliteDriver';

export interface UserRow {
  id: string;
  username: string;
  email: string | null;
  password_hash: string;
  jwt_secret: string | null;
  created_at: number;
  updated_at: number;
  last_login: number | null;
}

export type UserPublic = Pick<UserRow, 'id' | 'username'> & {
  /** spec-ai.cn subscription plan when this is a bridged online session. */
  plan?: string;
  /** True when this user is a spec-ai.cn online session (not a local developer account). */
  isOnline?: boolean;
  /** True when this session authenticated with the embedded admin credential. */
  isAdmin?: boolean;
  /** spec-ai.cn account email for online sessions. */
  email?: string;
};

export class UserRepository {
  constructor(private readonly db: ISqliteDriver) {}

  /** Ensure the users table exists. */
  ensureTable(): void {
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS users (" +
      "id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, email TEXT, " +
      "password_hash TEXT NOT NULL, jwt_secret TEXT, " +
      "created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_login INTEGER)"
    );
  }

  count(): number {
    const row = this.db.prepare("SELECT COUNT(*) as count FROM users").get() as { count: number };
    return row.count;
  }

  findById(id: string): UserRow | undefined {
    return this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
  }

  findByIdPublic(id: string): UserPublic | undefined {
    return this.db.prepare("SELECT id, username FROM users WHERE id = ?").get(id) as UserPublic | undefined;
  }

  findByUsername(username: string): UserRow | undefined {
    return this.db.prepare("SELECT * FROM users WHERE username = ?").get(username) as UserRow | undefined;
  }

  existsByUsername(username: string): boolean {
    const row = this.db.prepare("SELECT id FROM users WHERE username = ?").get(username) as any;
    return !!row;
  }

  insert(user: {
    id: string;
    username: string;
    passwordHash: string;
    createdAt: number;
    updatedAt: number;
  }): void {
    this.db
      .prepare(
        "INSERT INTO users (id, username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
      )
      .run(user.id, user.username, user.passwordHash, user.createdAt, user.updatedAt);
  }

  updateLastLogin(id: string, lastLogin: number): void {
    this.db.prepare("UPDATE users SET last_login = ? WHERE id = ?").run(lastLogin, id);
  }

  updatePasswordHash(id: string, hash: string): void {
    this.db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(hash, Date.now(), id);
  }

  updateUsername(id: string, username: string): void {
    this.db.prepare("UPDATE users SET username = ?, updated_at = ? WHERE id = ?").run(username, Date.now(), id);
  }
}
