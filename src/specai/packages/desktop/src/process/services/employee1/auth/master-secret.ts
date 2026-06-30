/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Master secret persistence — stores/loads the app-level JWT master secret.
 */

import * as fs from 'fs';
import * as path from 'path';
import { generateMasterSecret } from './jwt';

const MASTER_SECRET_FILE = 'employee1-master-secret.txt';

/**
 * Load an existing master secret from disk, or generate + persist a new one.
 */
export function loadOrCreateMasterSecret(dataDir: string): string {
  const secretPath = path.join(dataDir, MASTER_SECRET_FILE);
  try {
    const existing = fs.readFileSync(secretPath, 'utf-8').trim();
    if (existing.length >= 32) return existing;
  } catch {
    // File doesn't exist or is unreadable — will create a new one.
  }

  const secret = generateMasterSecret();
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(secretPath, secret, 'utf-8');
  } catch {
    console.warn('[MasterSecret] Could not persist master secret');
  }
  return secret;
}
