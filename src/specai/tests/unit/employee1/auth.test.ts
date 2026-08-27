/**
 * Auth module tests — UserStore/AuthService over an in-memory SQL mock.
 *
 * Uses a lightweight in-memory driver implementing ISqliteDriver so the auth
 * repositories can be tested without the better-sqlite3 native binding.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import type { ISqliteDriver, IStatement } from '@process/services/database/drivers/ISqliteDriver';
import { UserStore } from '@process/services/employee1/auth/user-store';
import { AuthService } from '@process/services/employee1/auth/auth.service';
import { UserRepository } from '@process/services/employee1/auth/user.repository';
import { TokenRepository } from '@process/services/employee1/auth/token.repository';
import { hashPassword } from '@process/services/employee1/auth/password';
import { signAccessToken, signRefreshToken, decodeUnsafe, deriveUserSecret } from '@process/services/employee1/auth/jwt';
import { loadOrCreateMasterSecret } from '@process/services/employee1/auth/master-secret';

/**
 * Minimal in-memory SQL driver for testing the auth repositories.
 * Implements the subset of SQL used by user.repository.ts and
 * token.repository.ts: CREATE TABLE/INDEX, INSERT, SELECT, UPDATE, DELETE.
 */
class InMemoryDriver implements ISqliteDriver {
  private tables: Record<string, { cols: string[]; rows: unknown[][] }> = {};

  exec(sql: string): void {
    const m = sql.match(/CREATE TABLE IF NOT EXISTS (\w+)\s*\(([\s\S]*?)\)/);
    if (m) {
      const name = m[1];
      const colDefs = m[2].split(',').map((c) => c.trim().split(/\s+/)[0]);
      if (!this.tables[name]) this.tables[name] = { cols: colDefs, rows: [] };
      return;
    }
    // CREATE INDEX — ignore
    if (sql.startsWith('CREATE INDEX')) return;
  }

  prepare(sql: string): IStatement {
    const lower = sql.trim().toLowerCase();
    if (lower.startsWith('select')) return this.select(sql);
    if (lower.startsWith('insert')) return this.insert(sql);
    if (lower.startsWith('update')) return this.update(sql);
    if (lower.startsWith('delete')) return this.delete(sql);
    throw new Error('Unsupported SQL in mock: ' + sql);
  }

  private table(name: string): { cols: string[]; rows: unknown[][] } {
    if (!this.tables[name]) this.tables[name] = { cols: [], rows: [] };
    return this.tables[name];
  }

  private select(sql: string): IStatement {
    const m = sql.match(/FROM (\w+)/);
    const table = this.table(m![1]);
    const whereM = sql.match(/WHERE\s+(\w+)\s*(=|<)\s*\?/);
    const colsM = sql.match(/SELECT\s+([\s\S]*?)\s+FROM/);
    const cols = colsM![1].split(',').map((c) => c.trim());

    return {
      get: (...args: unknown[]) => {
        // COUNT(*) aggregate
        if (cols.length === 1 && /count\s*\(\s*\*/i.test(cols[0])) {
          return { count: table.rows.length };
        }
        let found: Record<string, unknown> | undefined;
        for (const row of table.rows) {
          const rec = this.toRecord(table, row);
          if (this.matches(rec, whereM, args)) {
            found = rec;
            break;
          }
        }
        if (!found) return undefined;
        if (cols.length === 1 && cols[0] === '*') return found;
        const out: Record<string, unknown> = {};
        for (const c of cols) {
          const aliasM = c.match(/(\w+)\s+as\s+(\w+)/i);
          if (aliasM) out[aliasM[2]] = found[aliasM[1]];
          else out[c] = found[c];
        }
        return out;
      },
      all: () => {
        const result: unknown[] = [];
        for (const row of table.rows) {
          const rec = this.toRecord(table, row);
          if (this.matches(rec, whereM, [])) result.push(rec);
        }
        return result;
      },
      run: (..._args: unknown[]) => ({ changes: 0, lastInsertRowid: 0 }),
    };
  }

  private insert(sql: string): IStatement {
    const m = sql.match(/INSERT INTO (\w+)\s*\(([\s\S]*?)\)\s*VALUES\s*\(([\s\S]*?)\)/);
    const table = this.table(m![1]);
    const cols = m![2].split(',').map((c) => c.trim());
    const placeholders = m![3].split(',').map((c) => c.trim());
    return {
      get: () => undefined,
      all: () => [],
      run: (...args: unknown[]) => {
        const row: unknown[] = table.cols.map(() => undefined);
        cols.forEach((c, i) => {
          const colIdx = table.cols.indexOf(c);
          const val = placeholders[i] === '?' ? args.shift() : Number(placeholders[i]);
          row[colIdx] = val;
        });
        table.rows.push(row);
        return { changes: 1, lastInsertRowid: BigInt(table.rows.length) };
      },
    };
  }

  private update(sql: string): IStatement {
    const m = sql.match(/UPDATE (\w+)\s+SET\s+([\s\S]*?)\s+WHERE\s+(\w+)\s*=\s*\?/);
    const table = this.table(m![1]);
    const setClause = m![2];
    const whereCol = m![3];
    const setPairs = setClause.split(',').map((s) => {
      const sm = s.trim().match(/(\w+)\s*=\s*(\?|[\w.]+)/)!;
      return { col: sm[1], val: sm[2] };
    });
    return {
      get: () => undefined,
      all: () => [],
      run: (...args: unknown[]) => {
        const whereVal = args.pop();
        let changes = 0;
        for (const row of table.rows) {
          const rec = this.toRecord(table, row);
          if (String(rec[whereCol]) === String(whereVal)) {
            for (const p of setPairs) {
              const idx = table.cols.indexOf(p.col);
              row[idx] = p.val === '?' ? args.shift() : (/^-?\d+(\.\d+)?$/.test(p.val) ? Number(p.val) : p.val);
            }
            changes++;
          }
        }
        return { changes, lastInsertRowid: 0 };
      },
    };
  }

  private delete(sql: string): IStatement {
    const m = sql.match(/DELETE FROM (\w+)\s+WHERE\s+(\w+)\s*(=|<)\s*\?/);
    const table = this.table(m![1]);
    const whereCol = m![2];
    const op = m![3];
    return {
      get: () => undefined,
      all: () => [],
      run: (...args: unknown[]) => {
        const val = args[0];
        const before = table.rows.length;
        table.rows = table.rows.filter((row) => {
          const rec = this.toRecord(table, row);
          if (op === '=') return !(String(rec[whereCol]) === String(val));
          return !(Number(rec[whereCol]) < Number(val));
        });
        return { changes: before - table.rows.length, lastInsertRowid: 0 };
      },
    };
  }

  private toRecord(table: { cols: string[] }, row: unknown[]): Record<string, unknown> {
    const rec: Record<string, unknown> = {};
    table.cols.forEach((c, i) => { rec[c] = row[i]; });
    return rec;
  }

  private matches(rec: Record<string, unknown>, whereM: RegExpMatchArray | null, args: unknown[]): boolean {
    if (!whereM) return true;
    const col = whereM[1];
    const op = whereM[2];
    const val = args[0];
    if (op === '=') return String(rec[col]) === String(val);
    return Number(rec[col]) < Number(val);
  }

  pragma(): unknown { return undefined; }
  transaction<T>(fn: (...args: unknown[]) => T): (...args: unknown[]) => T {
    return (...a: unknown[]) => fn(...a);
  }
  close(): void { /* no-op */ }
}

function makeDataDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'auth-test-'));
}

function makeAuthService() {
  const db = new InMemoryDriver();
  const userRepo = new UserRepository(db);
  const tokenRepo = new TokenRepository(db);
  const dataDir = makeDataDir();
  const service = new AuthService(userRepo, tokenRepo, dataDir, 'test-master-secret');
  service.ensureTables();
  return { service, userRepo, tokenRepo, dataDir };
}

describe('AuthService', () => {
  let ctx: ReturnType<typeof makeAuthService>;

  beforeEach(() => {
    ctx = makeAuthService();
  });

  it('starts empty and reports needsSetup', () => {
    expect(ctx.service.getUserCount()).toBe(0);
    expect(ctx.service.needsSetup()).toBe(true);
  });

  it('creates a user', () => {
    const user = ctx.service.createUser('alice', 'secret123');
    expect(user).toEqual({ id: expect.any(String), username: 'alice' });
    expect(ctx.service.getUserCount()).toBe(1);
    expect(ctx.service.needsSetup()).toBe(false);
  });

  it('rejects duplicate usernames', () => {
    ctx.service.createUser('alice', 'secret123');
    expect(ctx.service.createUser('alice', 'other')).toBeNull();
  });

  it('setupFirstUser succeeds on empty DB', () => {
    const result = ctx.service.setupFirstUser('bob', 'pw12345');
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.user.username).toBe('bob');
      expect(result.tokens.accessToken).toBeTruthy();
      expect(result.tokens.refreshToken).toBeTruthy();
      expect(result.tokens.tokenType).toBe('Bearer');
    }
  });

  it('setupFirstUser fails when users exist', () => {
    ctx.service.createUser('a', 'pw12345');
    const result = ctx.service.setupFirstUser('b', 'pw12345');
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe('unknown');
  });

  it('logs in with valid credentials', () => {
    ctx.service.createUser('alice', 'correct-pw');
    const result = ctx.service.login('alice', 'correct-pw');
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.tokens.tokenType).toBe('Bearer');
      expect(result.tokens.expiresIn).toBe(15 * 60);
      expect(result.user.username).toBe('alice');
    }
  });

  it('rejects login with unknown user', () => {
    const result = ctx.service.login('nobody', 'pw12345');
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe('invalidCredentials');
  });

  it('rejects login with wrong password', () => {
    ctx.service.createUser('alice', 'right-pw');
    const result = ctx.service.login('alice', 'wrong-pw');
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe('invalidCredentials');
  });

  it('authenticates a valid access token', () => {
    ctx.service.createUser('alice', 'pw12345');
    const login = ctx.service.login('alice', 'pw12345');
    if (!login.success) throw new Error('login failed');
    const user = ctx.service.authenticateAccessToken(login.tokens.accessToken);
    expect(user).toEqual({ id: expect.any(String), username: 'alice' });
  });

  it('rejects a garbage access token', () => {
    expect(ctx.service.authenticateAccessToken('not-a-token')).toBeNull();
  });

  it('rejects a tampered access token', () => {
    ctx.service.createUser('alice', 'pw12345');
    const login = ctx.service.login('alice', 'pw12345');
    if (!login.success) throw new Error('login failed');
    const tampered = login.tokens.accessToken.slice(0, -2) + 'xx';
    expect(ctx.service.authenticateAccessToken(tampered)).toBeNull();
  });

  it('refreshes a valid refresh token (rotation)', () => {
    ctx.service.createUser('alice', 'pw12345');
    const login = ctx.service.login('alice', 'pw12345');
    if (!login.success) throw new Error('login failed');
    const result = ctx.service.refreshTokens(login.tokens.refreshToken);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.tokens.accessToken).toBeTruthy();
      expect(result.tokens.refreshToken).not.toBe(login.tokens.refreshToken);
    }
  });

  it('rejects refresh with a revoked token', () => {
    ctx.service.createUser('alice', 'pw12345');
    const login = ctx.service.login('alice', 'pw12345');
    if (!login.success) throw new Error('login failed');
    const rt = login.tokens.refreshToken;
    ctx.service.refreshTokens(rt); // rotate → old revoked
    const second = ctx.service.refreshTokens(rt); // old token now revoked
    expect(second.success).toBe(false);
  });

  it('rejects refresh with garbage token', () => {
    const result = ctx.service.refreshTokens('garbage');
    expect(result.success).toBe(false);
  });

  it('changes password successfully', () => {
    ctx.service.createUser('alice', 'old-pw');
    // retrieve user id via login
    const login = ctx.service.login('alice', 'old-pw');
    if (!login.success) throw new Error('login failed');
    const res = ctx.service.changePassword(login.user.id, 'old-pw', 'new-pw');
    expect(res.success).toBe(true);
    const relogin = ctx.service.login('alice', 'old-pw');
    expect(relogin.success).toBe(false);
    const relogin2 = ctx.service.login('alice', 'new-pw');
    expect(relogin2.success).toBe(true);
  });

  it('rejects password change with wrong old password', () => {
    const login = ctx.service.setupFirstUser('alice', 'pw12345');
    if (!login.success) throw new Error('setup failed');
    const res = ctx.service.changePassword(login.user.id, 'wrong', 'new-pw');
    expect(res.success).toBe(false);
    if (!res.success) expect(res.message).toBe('Current password is incorrect');
  });

  it('rejects password change for missing user', () => {
    const res = ctx.service.changePassword('missing-id', 'x', 'y');
    expect(res.success).toBe(false);
  });

  it('changes username', () => {
    const login = ctx.service.setupFirstUser('alice', 'pw12345');
    if (!login.success) throw new Error('setup failed');
    const res = ctx.service.changeUsername(login.user.id, 'alice2');
    expect(res.success).toBe(true);
    expect(ctx.service.login('alice2', 'pw12345').success).toBe(true);
  });

  it('rejects username change to an existing name', () => {
    const login = ctx.service.setupFirstUser('alice', 'pw12345');
    if (!login.success) throw new Error('setup failed');
    ctx.service.createUser('bob', 'pw12345');
    const res = ctx.service.changeUsername(login.user.id, 'bob');
    expect(res.success).toBe(false);
  });

  it('generates a QR token', () => {
    ctx.service.createUser('alice', 'pw12345');
    const qr = ctx.service.generateQrToken('some-user-id');
    expect(qr.token).toMatch(/^[0-9a-f]{64}$/);
    expect(qr.expiresIn).toBe(5 * 60);
  });

  it('logout revokes all refresh tokens', () => {
    ctx.service.createUser('alice', 'pw12345');
    const login = ctx.service.login('alice', 'pw12345');
    if (!login.success) throw new Error('login failed');
    ctx.service.logout(login.user.id);
    const refresh = ctx.service.refreshTokens(login.tokens.refreshToken);
    expect(refresh.success).toBe(false);
  });

  it('master-secret loads or creates deterministically', () => {
    const dir = makeDataDir();
    const s1 = loadOrCreateMasterSecret(dir);
    const s2 = loadOrCreateMasterSecret(dir);
    expect(s1).toBeTruthy();
    expect(s2).toBe(s1); // persisted
  });
});

describe('Auth pure helpers', () => {
  it('hashPassword produces a non-plaintext hash', () => {
    const hash = hashPassword('s3cret');
    expect(hash).not.toBe('s3cret');
    expect(hash).toContain('$');
  });

  it('sign/verify tokens round-trips with derived secret', () => {
    const secret = deriveUserSecret('master', 'user-1');
    const at = signAccessToken('user-1', 'alice', secret, 60_000);
    const rt = signRefreshToken('user-1', 'jti-1', secret, 60_000);
    const decoded = decodeUnsafe(at);
    expect(decoded?.type).toBe('access');
    expect(decoded?.sub).toBe('user-1');
    const rtDecoded = decodeUnsafe(rt);
    expect(rtDecoded?.type).toBe('refresh');
  });

  it('decodeUnsafe returns null for malformed input', () => {
    expect(decodeUnsafe('')).toBeNull();
    expect(decodeUnsafe('a.b')).toBeNull();
  });
});

describe('UserStore facade', () => {
  it('mirrors AuthService API', () => {
    const db = new InMemoryDriver();
    const store = new UserStore(db);
    expect(store.getUserCount()).toBe(0);
    store.createUser('dev', '123');
    expect(store.getUserCount()).toBe(1);
    expect(store.authenticateAccessToken('')).toBeNull();
    store.close();
  });
});

describe('AuthService.adminLogin (embedded admin credential)', () => {
  // Isolate the 30-day first-login logic from the encrypted credential file
  // by mocking the verifyAdminLogin dependency (hoisted, mutable result).
  let authService: AuthService;
  let userRepo: UserRepository;
  let tokenRepo: TokenRepository;
  let dataDir: string;

  const mocks = vi.hoisted(() => ({
    verifyAdminLogin: vi.fn(),
  }));

  vi.mock('@process/services/employee1/auth/admin-credential', () => ({
    verifyAdminLogin: mocks.verifyAdminLogin,
    loadAdminCredential: vi.fn(),
    getAdminCredentialExpiry: vi.fn(),
  }));

  function makeService() {
    const db = new InMemoryDriver();
    userRepo = new UserRepository(db);
    tokenRepo = new TokenRepository(db);
    dataDir = makeDataDir();
    authService = new AuthService(userRepo, tokenRepo, dataDir, 'test-master-secret');
    authService.ensureTables();
  }

  it('rejects when the embedded credential is missing', () => {
    makeService();
    mocks.verifyAdminLogin.mockReturnValue({ success: false, code: 'missing_credential', message: 'not configured' });
    const result = authService.adminLogin('admin', 'Admin@2026');
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe('unknown');
  });

  it('rejects expired embedded credential', () => {
    makeService();
    mocks.verifyAdminLogin.mockReturnValue({ success: false, code: 'expired', message: 'credential expired' });
    const result = authService.adminLogin('admin', 'Admin@2026');
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe('adminExpired');
  });

  it('succeeds on first login and issues an isAdmin local session', () => {
    makeService();
    mocks.verifyAdminLogin.mockReturnValue({
      success: true,
      credential: { version: 1, username: 'admin', passwordHash: 'x', issuedAt: Date.now(), expiresAt: Date.now() + 86400000 },
    });
    const result = authService.adminLogin('admin', 'Admin@2026');
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.user.username).toBe('admin');
      expect(result.user.isAdmin).toBe(true);
      expect(result.user.isOnline).toBe(false);
      expect(result.tokens.accessToken).toBeTruthy();
      // Token authenticates back to the same admin identity.
      const authed = authService.authenticateAccessToken(result.tokens.accessToken);
      expect(authed?.isAdmin).toBe(true);
      expect(authed?.isOnline).toBe(false);
    }
  });

  it('rejects when the 30-day first-login window has passed', () => {
    makeService();
    mocks.verifyAdminLogin.mockReturnValue({
      success: true,
      credential: { version: 1, username: 'admin', passwordHash: 'x', issuedAt: Date.now(), expiresAt: Date.now() + 86400000 },
    });
    // Simulate a first login 31 days ago via the persisted marker file.
    const markerFile = path.join(dataDir, 'admin-first-login.json');
    fs.writeFileSync(markerFile, JSON.stringify({ firstLoginAt: Date.now() - 31 * 24 * 60 * 60 * 1000 }), 'utf-8');
    const result = authService.adminLogin('admin', 'Admin@2026');
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe('adminExpired');
  });
});
