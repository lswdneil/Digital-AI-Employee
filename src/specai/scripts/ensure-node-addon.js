/**
 * Ensure better-sqlite3 is compiled for Node.js (not Electron).
 * Runs BEFORE tsx starts, so the native addon is ready for import.
 */
const { execSync } = require('child_process');

try {
  execSync('npm rebuild better-sqlite3', {
    cwd: __dirname,
    stdio: 'pipe',
    windowsHide: true,
    timeout: 60_000,
  });
} catch {
  // Non-fatal — error surfaces on first DB access
}
