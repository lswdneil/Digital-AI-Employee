/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Password hashing and verification using Node's native crypto.scryptSync.
 *
 * No external library required — scrypt is memory-hard and resistant to
 * ASIC/GPU attacks. Salt is randomly generated per-password and stored
 * alongside the hash in a "$salt$hash" format.
 */

import * as crypto from 'crypto';

// ── Constants ─────────────────────────────────────────────────────────

/** Length of the randomly generated salt in bytes. */
const SALT_LENGTH = 32;

/** Length of the derived key in bytes. */
const KEY_LENGTH = 64;

/** Scrypt cost parameters. */
const SCRYPT_OPTIONS: crypto.ScryptOptions = {
  N: 16384,   // CPU/memory cost
  r: 8,       // Block size
  p: 1,       // Parallelisation
  maxmem: 128 * 1024 * 1024, // 128 MB
};

// ── Public API ────────────────────────────────────────────────────────

/**
 * Hash a plain-text password using scrypt.
 *
 * Returns a string in the format: `$scrypt$<base64-salt>$<base64-hash>`
 * This format is self-describing — no separate salt storage needed.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(SALT_LENGTH);
  const derivedKey = crypto.scryptSync(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
  return `$scrypt$${salt.toString('base64')}$${derivedKey.toString('base64')}`;
}

/**
 * Verify a plain-text password against a previously hashed value.
 *
 * @param password - The plain-text password to check.
 * @param hashed   - The stored hash string ($scrypt$salt$hash format).
 * @returns `true` if the password matches, `false` otherwise.
 */
export function verifyPassword(password: string, hashed: string): boolean {
  try {
    const parts = hashed.split('$');
    // Expected format: ['', 'scrypt', <salt_b64>, <hash_b64>]
    if (parts.length !== 4 || parts[1] !== 'scrypt') {
      return false;
    }
    const salt = Buffer.from(parts[2], 'base64');
    const expectedHash = Buffer.from(parts[3], 'base64');
    const derivedKey = crypto.scryptSync(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);

    // Timing-safe comparison to prevent timing attacks
    if (derivedKey.length !== expectedHash.length) {
      return false;
    }
    return crypto.timingSafeEqual(derivedKey, expectedHash);
  } catch {
    return false;
  }
}
