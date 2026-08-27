/**
 * @license
 * Copyright 2026 Employee #1 (opc-employee-1-v3)
 *
 * 管理员凭证加载与校验（主进程侧）。
 *
 * 凭证文件 `admin-credential.enc` 由 scripts/make-admin-credential.js 生成，
 * 通过 electron-builder extraResources 打进 EXE（resources/ 根目录，与 app.asar 同级）。
 *
 * 安全模型：
 *   - 凭证内密码用 scrypt 哈希（$scrypt$salt$hash），即使密文被解开也无法还原密码
 *   - 外层 AES-256-GCM 加密防止直接读取用户名/哈希/有效期（密钥作为构建常量打进 bundle）
 *   - 真正的登录安全由 scrypt 密码 + 有效期双重保证；改系统时间可绕过本地首次登录判定
 *     （云端双判待 spec-ai.cn 端点授权后补齐）
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';
import { verifyPassword } from '../auth/password';

/**
 * 加密密钥（构建常量）：与 scripts/make-admin-credential.js 的默认密钥保持一致。
 * 仅用于混淆凭证内容；登录安全依赖 scrypt 密码哈希，不依赖此密钥保密性。
 */
const CREDENTIAL_KEY = 'specai-admin-cred-v1-2026';

/** 凭证文件名（extraResources 根目录）。 */
const CRED_FILE_NAME = 'admin-credential.enc';

/** 加密格式魔数。 */
const MAGIC = Buffer.from('SPECAI01');

export interface AdminAccount {
  username: string;
  passwordHash: string;
}

export interface AdminCredential {
  version: number;
  /** v2: multiple accounts. */
  accounts?: AdminAccount[];
  /** v1 (legacy): single account. */
  username?: string;
  passwordHash?: string;
  issuedAt: number;
  expiresAt: number;
}

export type AdminLoginResult =
  | { success: true; credential: AdminCredential }
  | { success: false; code: 'missing_credential' | 'invalid_format' | 'bad_credentials' | 'expired'; message: string };

/** 定位凭证文件：extraResources 的 resources/（打包后）或源码 resources/（dev）。 */
function resolveCredentialPath(): string | null {
  // 打包后：<resourcesPath>/admin-credential.enc
  if (app?.isPackaged) {
    const p = path.join(process.resourcesPath, CRED_FILE_NAME);
    if (fs.existsSync(p)) return p;
  }
  // dev / 未打包：<repo>/src/specai/resources/admin-credential.enc
  const dev = path.resolve(process.cwd(), 'resources', CRED_FILE_NAME);
  if (fs.existsSync(dev)) return dev;
  return null;
}

/** AES-256-GCM 解密（与 make-admin-credential.js 对称）。 */
function decryptCredential(buffer: Buffer, secret: string): AdminCredential | null {
  try {
    if (buffer.length < MAGIC.length + 12 + 16) return null;
    if (!buffer.subarray(0, MAGIC.length).equals(MAGIC)) return null;
    const aesKey = crypto.scryptSync(secret, 'specai-admin-cred', 32, { N: 16384, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
    const iv = buffer.subarray(MAGIC.length, MAGIC.length + 12);
    const tag = buffer.subarray(MAGIC.length + 12, MAGIC.length + 12 + 16);
    const enc = buffer.subarray(MAGIC.length + 12 + 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(enc), decipher.final()]);
    const parsed = JSON.parse(plain.toString('utf8')) as AdminCredential;
    if (!parsed || typeof parsed.issuedAt !== 'number' || typeof parsed.expiresAt !== 'number') {
      return null;
    }
    if (parsed.version === 2) {
      if (!Array.isArray(parsed.accounts) || parsed.accounts.length === 0) return null;
    } else if (parsed.version === 1) {
      if (typeof parsed.username !== 'string' || typeof parsed.passwordHash !== 'string') return null;
    } else {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/** 加载并解密管理员凭证（不校验有效期，仅解密）。 */
export function loadAdminCredential(): AdminCredential | null {
  const p = resolveCredentialPath();
  if (!p) return null;
  try {
    const buffer = fs.readFileSync(p);
    return decryptCredential(buffer, CREDENTIAL_KEY);
  } catch {
    return null;
  }
}

/**
 * 管理员登录校验：用户名 + 密码 + 凭证有效期。
 * 支持 v2（多账户 accounts[]）与 v1（单账户 username/passwordHash）。
 * @param username 输入的用户名
 * @param password 输入的明文密码
 * @returns 成功返回凭证；失败返回错误码（bad_credentials / expired / missing_credential）
 */
export function verifyAdminLogin(username: string, password: string): AdminLoginResult {
  const credential = loadAdminCredential();
  if (!credential) {
    return { success: false, code: 'missing_credential', message: 'Admin credential not configured' };
  }
  if (Date.now() > credential.expiresAt) {
    return { success: false, code: 'expired', message: 'Admin credential expired' };
  }
  // v2: 遍历多账户；v1: 单账户。
  const accounts = credential.accounts ?? (credential.username ? [{ username: credential.username, passwordHash: credential.passwordHash ?? '' }] : []);
  const matched = accounts.some(
    (acc) => acc.username === username && verifyPassword(password, acc.passwordHash),
  );
  if (!matched) {
    return { success: false, code: 'bad_credentials', message: 'Invalid username or password' };
  }
  return { success: true, credential };
}

/** 凭证内嵌到期时间（供 UI 显示剩余天数等）。 */
export function getAdminCredentialExpiry(): number | null {
  const credential = loadAdminCredential();
  return credential ? credential.expiresAt : null;
}
