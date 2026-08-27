#!/usr/bin/env node
/**
 * make-admin-credential.js — 生成加密的管理员凭证文件（打包进 EXE）。
 *
 * 用法：
 *   node scripts/make-admin-credential.js \
 *     [--users "devpanda:dev123456,devneil:dev123456"] \
 *     [--days 30] \
 *     [--out resources/admin-credential.enc]
 *
 * 说明：
 *   - 支持多个管理员账户（逗号分隔 "用户名:密码" 对）
 *   - 密码用 scrypt 哈希（与 app 内 verifyPassword 同款算法，$scrypt$salt$hash 格式）
 *   - 凭证 JSON 用 AES-256-GCM 加密；密钥为构建常量，与运行时 admin-credential.ts 一致
 *   - 产物 admin-credential.enc 通过 electron-builder extraResources 打进 EXE
 *   - 到期策略：issuedAt 记录签发时间；首次登录起 30 天有效期（本地 firstLoginAt 判定）
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/** 加密密钥（构建常量，与 admin-credential.ts 保持一致）。 */
const CREDENTIAL_KEY = 'specai-admin-cred-v1-2026';

// ── CLI 参数 ─────────────────────────────────────────────────────────
function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const val = argv[i + 1];
      if (val !== undefined && !val.startsWith('--')) {
        args[key] = val;
        i++;
      } else {
        args[key] = true;
      }
    }
  }
  return args;
}

const args = parseArgs(process.argv);
const days = Number(args.days || 30);
const outFile = path.resolve(args.out || 'resources/admin-credential.enc');

// 默认管理员（可通过 --users 覆盖；格式 "name1:pass1,name2:pass2"）
const usersRaw = args.users || process.env.ADMIN_CRED_USERS || 'devpanda:dev123456,devneil:dev123456';

const users = usersRaw
  .split(',')
  .map((pair) => pair.trim())
  .filter(Boolean)
  .map((pair) => {
    const idx = pair.indexOf(':');
    if (idx <= 0) throw new Error(`[make-admin-credential] 无效的用户:密码对: ${pair}`);
    return { username: pair.slice(0, idx).trim(), password: pair.slice(idx + 1).trim() };
  });

if (users.length === 0) {
  console.error('[make-admin-credential] 未提供管理员账户（--users "name:pass,name2:pass2"）');
  process.exit(1);
}

// ── scrypt 密码哈希（与 app 内 hashPassword 一致）──────────────────────
const SALT_LENGTH = 32;
const KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

function hashPassword(pw) {
  const salt = crypto.randomBytes(SALT_LENGTH);
  const derivedKey = crypto.scryptSync(pw, salt, KEY_LENGTH, SCRYPT_OPTIONS);
  return `$scrypt$${salt.toString('base64')}$${derivedKey.toString('base64')}`;
}

// ── AES-256-GCM 加密 ─────────────────────────────────────────────────
function encrypt(plaintext, secret) {
  // 用 scrypt 把密钥派生为 32 字节 AES-256 key（与运行时 admin-credential.ts 一致）
  const aesKey = crypto.scryptSync(secret, 'specai-admin-cred', 32, { N: 16384, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  // 格式：magic(8B) + iv(12B) + tag(16B) + ciphertext
  return Buffer.concat([Buffer.from('SPECAI01'), iv, tag, enc]);
}

// ── 生成 ─────────────────────────────────────────────────────────────
const now = Date.now();
const issuedAt = now;
const expiresAt = now + days * 24 * 60 * 60 * 1000;

const credential = {
  version: 2,
  accounts: users.map((u) => ({
    username: u.username,
    passwordHash: hashPassword(u.password),
  })),
  issuedAt,
  expiresAt,
};

const encrypted = encrypt(JSON.stringify(credential), CREDENTIAL_KEY);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, encrypted);

console.log(`[make-admin-credential] ✅ 凭证已生成`);
console.log(`  - 输出: ${outFile} (${encrypted.length} bytes)`);
console.log(`  - 管理员 (${users.length}): ${users.map((u) => u.username).join(', ')}`);
console.log(`  - 签发: ${new Date(issuedAt).toISOString()}`);
console.log(`  - 凭证到期(内嵌): ${new Date(expiresAt).toISOString()}（首次登录起 ${days} 天由本地 firstLoginAt 判定）`);
