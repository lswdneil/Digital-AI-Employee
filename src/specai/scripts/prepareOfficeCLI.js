#!/usr/bin/env node
/**
 * Download OfficeCLI binary into resources/officecli/ for bundling with the app.
 *
 * Mirrors the pattern used by prepareAioncore.js — the binary is placed under
 * resources/officecli/{platform}-{arch}/officecli[.exe] so electron-builder's
 * extraResources picks it up.
 */

const { execSync } = require('child_process');
const fs_extra = require('fs');
const { existsSync, mkdirSync, chmodSync, createWriteStream, unlinkSync } = require('fs');
const { join } = require('path');
const https = require('https');

const PROJECT_ROOT = join(__dirname, '..');
const MIRROR = 'https://d.officecli.ai';

function getRuntimeKey() {
  const arch = process.env.SPECAI_OFFICECLI_ARCH || process.arch;
  const platform = process.platform;
  const archMap = { x64: 'x86_64', arm64: 'aarch64' };
  const platMap = { win32: 'pc-windows-msvc', darwin: 'apple-darwin', linux: 'unknown-linux-gnu' };
  return `${archMap[arch] || arch}-${platMap[platform] || platform}`;
}

function getBinaryName() {
  return process.platform === 'win32' ? 'officecli.exe' : 'officecli';
}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = createWriteStream(dest);
    https.get(url, (res) => {
      if (res.statusCode >= 300 && res.headers.location) {
        file.close(); unlinkSync(dest);
        return download(res.headers.location, dest).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        file.close(); unlinkSync(dest);
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      res.pipe(file);
      file.on('finish', () => { file.close(); resolve(); });
    }).on('error', (err) => { file.close(); unlinkSync(dest); reject(err); });
  });
}

async function prepareOfficeCLI() {
  const runtimeKey = getRuntimeKey();
  const binaryName = getBinaryName();
  const targetDir = join(PROJECT_ROOT, 'resources', 'officecli', runtimeKey);
  const targetPath = join(targetDir, binaryName);

  if (existsSync(targetPath)) {
    console.log(`[officecli] Already prepared: ${targetPath}`);
    return;
  }

  mkdirSync(targetDir, { recursive: true });

  const filename = `officecli-${runtimeKey}`;
  const url = `${MIRROR}/${filename}`;
  const ext = process.platform === 'win32' ? '.exe' : '';
  const downloadUrl = `${url}${ext}`;

  console.log(`[officecli] Downloading ${downloadUrl}...`);
  try {
    await download(downloadUrl, targetPath);
    if (process.platform !== 'win32') chmodSync(targetPath, 0o755);
    console.log(`[officecli] Prepared: ${targetPath}`);
  
  } catch (err) {
    console.error(`[officecli] Download failed: ${err.message}`);
    // Fallback 1: check bun cache (node_modules/.bun/officecli@*/node_modules/officecli/runtime/)
    try {
      const bunDir = join(PROJECT_ROOT, 'node_modules', '.bun');
      if (existsSync(bunDir)) {
        const entries = fs_extra.readdirSync(bunDir);
        const officePkg = entries.find(e => e.startsWith('officecli@'));
        if (officePkg) {
          const bunBin = join(bunDir, officePkg, 'node_modules', 'officecli', 'runtime', binaryName);
          if (existsSync(bunBin)) {
            fs_extra.copyFileSync(bunBin, targetPath);
            console.log('[officecli] Copied from bun cache:', bunBin);
            return;
          }
        }
      }
    } catch (e3) { /* bun cache not found */ }
    // Fallback 2: resolve from npm local install (node_modules)
    try {
      const npmRoot = join(PROJECT_ROOT, 'node_modules');
      const npmPkg = require(join(npmRoot, 'officecli'));
      if (npmPkg && npmPkg.binaryPath) {
        const npmBin = join(npmPkg.binaryPath);
        if (existsSync(npmBin)) {
          fs_extra.copyFileSync(npmBin, targetPath);
          console.log('[officecli] Copied from npm package:', npmBin);
          return;
        }
      }
    } catch (e2) { /* npm not found */ }
    // Fallback 3: globally installed officecli (AppData/local/share)
    const globalPaths = [];
    if (process.env.LOCALAPPDATA) globalPaths.push(join(process.env.LOCALAPPDATA, 'OfficeCLI', binaryName));
    if (process.env.HOME) globalPaths.push(join(process.env.HOME, '.officecli', 'bin', binaryName));
    if (process.env.XDG_DATA_HOME) globalPaths.push(join(process.env.XDG_DATA_HOME, 'officecli', 'bin', binaryName));
    for (const gp of globalPaths) {
      if (existsSync(gp)) {
        fs_extra.copyFileSync(gp, targetPath);
        console.log('[officecli] Copied from global install:', gp);
        return;
      }
    }
    console.error('[officecli] Could not locate officecli binary. Install via: npm install -g officecli');
    process.exit(1);
  }
}

if (require.main === module) {
  prepareOfficeCLI().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = prepareOfficeCLI;
