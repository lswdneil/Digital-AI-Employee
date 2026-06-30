#!/usr/bin/env node
/**
 * Install OfficeCLI binary for the current platform.
 *
 * Downloads from the OfficeCLI release mirror and installs to
 * node_modules/.bin/officecli so it's available via npm scripts.
 * The Employee1 server also checks this path at startup.
 */

const { execSync } = require('child_process');
const { existsSync, mkdirSync, writeFileSync, chmodSync } = require('fs');
const { join } = require('path');
const https = require('https');

const BINARY_NAME = process.platform === 'win32' ? 'officecli.exe' : 'officecli';
const INSTALL_DIR = join(__dirname, '..', 'node_modules', '.bin');
const BINARY_PATH = join(INSTALL_DIR, BINARY_NAME);
const MIRROR = 'https://d.officecli.ai';

async function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = require('fs').createWriteStream(dest);
    https.get(url, (res) => {
      if (res.statusCode >= 300 && res.headers.location) {
        file.close();
        require('fs').unlinkSync(dest);
        return download(res.headers.location, dest).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        file.close();
        require('fs').unlinkSync(dest);
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      res.pipe(file);
      file.on('finish', () => { file.close(); resolve(); });
    }).on('error', (err) => { file.close(); require('fs').unlinkSync(dest); reject(err); });
  });
}

async function main() {
  if (existsSync(BINARY_PATH)) {
    console.log(`[officecli] Already installed at ${BINARY_PATH}`);
    return;
  }

  if (!existsSync(INSTALL_DIR)) mkdirSync(INSTALL_DIR, { recursive: true });

  const arch = process.arch === 'x64' ? 'x86_64' : process.arch;
  const platform = process.platform === 'win32' ? 'pc-windows-msvc' :
    process.platform === 'darwin' ? 'apple-darwin' :
    'unknown-linux-gnu';
  const ext = process.platform === 'win32' ? '.exe' : '';
  const filename = `officecli-${arch}-${platform}${ext}`;
  const url = `${MIRROR}/${filename}`;

  console.log(`[officecli] Downloading ${url}...`);
  try {
    await download(url, BINARY_PATH);
    if (process.platform !== 'win32') chmodSync(BINARY_PATH, 0o755);
    console.log(`[officecli] Installed to ${BINARY_PATH}`);
  } catch (err) {
    console.error(`[officecli] Download failed: ${err.message}`);
    console.error('[officecli] Install manually: https://github.com/iOfficeAI/OfficeCLI#install');
    process.exit(1);
  }
}

main();
