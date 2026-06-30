/**
 * build.mjs — Reliable build wrapper.
 *
 * "electron-vite build" sometimes fails on first attempt due to Bun's
 * pi-natives lifecycle script issue. This wrapper retries until the
 * build succeeds.
 */

import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const config = resolve(root, 'packages/desktop/electron.vite.config.ts');

const EXECUTABLE = process.platform === 'win32'
  ? resolve(root, 'node_modules/.bin/electron-vite.cmd')
  : resolve(root, 'node_modules/.bin/electron-vite');

async function build() {
  for (let attempt = 1; attempt <= 3; attempt++) {
    console.log(`[build] Building (attempt ${attempt}/3)...`);
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(EXECUTABLE, ['build', '--config', config], {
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
      console.log('[build] Build succeeded.');
      return; // success
    } catch (err) {
      console.error(`[build] Attempt ${attempt} failed:`, err.message);
      if (attempt < 3) {
        console.log('[build] Retrying in 3 seconds...');
        await new Promise(r => setTimeout(r, 3000));
      }
    }
  }
  console.error('[build] All 3 attempts failed.');
  process.exit(1);
}

build();
