/**
 * dev.mjs — Reliable dev startup wrapper.
 *
 * "electron-vite dev" sometimes fails on first attempt due to Bun's
 * pi-natives lifecycle script issue. This wrapper retries until the
 * dev server starts successfully.
 */

import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const config = resolve(root, 'packages/desktop/electron.vite.config.ts');

async function start() {
  for (let attempt = 1; attempt <= 3; attempt++) {
    console.log(`[dev] Starting dev server (attempt ${attempt}/3)...`);
    try {
      await new Promise((resolve, reject) => {
        const child = spawn('npx.cmd', [
          'electron-vite', 'dev', '--config', config
        ], {
          cwd: root,
          stdio: 'inherit',
          shell: true,
          env: { ...process.env },
        });
        child.on('exit', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`exited with code ${code}`));
        });
        child.on('error', reject);
      });
      return; // success
    } catch (err) {
      console.error(`[dev] Attempt ${attempt} failed:`, err.message);
      if (attempt < 3) {
        console.log('[dev] Retrying in 2 seconds...');
        await new Promise(r => setTimeout(r, 2000));
      }
    }
  }
  console.error('[dev] All 3 attempts failed.');
  process.exit(1);
}

start();
