/**
 * Rebuild better-sqlite3 for Electron (run before 'npm run dev').
 * The native addon must be compiled for Electron's Node.js version,
 * not the system Node.js version used by tsx.
 */
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const bunDir = path.join(process.cwd(), 'node_modules', '.bun');
const dirs = fs.readdirSync(bunDir);
const rebuildDir = dirs.find(d => d.startsWith('@electron+rebuild'));

if (!rebuildDir) {
  console.error('[rebuild:electron] @electron/rebuild not found in bun cache');
  process.exit(1);
}

const exe = path.join(bunDir, rebuildDir, 'node_modules', '.bin', 'electron-rebuild');

// Try .exe first, then no extension
const exePath = fs.existsSync(exe + '.exe') ? exe + '.exe' : exe;

console.log('[rebuild:electron] Rebuilding better-sqlite3 for Electron...');
try {
  execSync(`"${exePath}" -f -w better-sqlite3`, {
    cwd: process.cwd(),
    stdio: 'inherit',
    timeout: 120000,
    windowsHide: true,
  });
  console.log('[rebuild:electron] Done');
} catch (e) {
  console.error('[rebuild:electron] Failed:', e.message);
  process.exit(1);
}
