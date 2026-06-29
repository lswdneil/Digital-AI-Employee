const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = 'C:\\Users\\wd_al\\workspace.neil\\opc-employee-1-v3\\src\\specai';

// Fix 1: Add officecli as npm dependency
const pkgPath = path.join(PROJECT_ROOT, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
pkg.dependencies = pkg.dependencies || {};
pkg.dependencies.officecli = '^0.2.106';
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
console.log('Added officecli dependency');

// Fix 2: Update prepareOfficeCLI.js to use npm package as fallback
const scriptPath = path.join(PROJECT_ROOT, 'scripts', 'prepareOfficeCLI.js');
let script = fs.readFileSync(scriptPath, 'utf-8');

const fallbackCode = `
  } catch (err) {
    console.error(\`[officecli] Download failed: \${err.message}\`);
    // Fallback 1: resolve from npm local install (node_modules)
    try {
      const npmRoot = path.join(PROJECT_ROOT, 'node_modules');
      const npmPkg = require(path.join(npmRoot, 'officecli'));
      if (npmPkg && npmPkg.binaryPath) {
        const npmBin = path.resolve(npmPkg.binaryPath);
        if (existsSync(npmBin)) {
          fs_extra.copyFileSync(npmBin, targetPath);
          console.log('[officecli] Copied from npm package:', npmBin);
          return;
        }
      }
    } catch (e2) { /* npm not found */ }
    // Fallback 2: globally installed officecli (AppData/local/share)
    const globalPaths = [];
    if (process.env.LOCALAPPDATA) globalPaths.push(path.join(process.env.LOCALAPPDATA, 'OfficeCLI', binaryName));
    if (process.env.HOME) globalPaths.push(path.join(process.env.HOME, '.officecli', 'bin', binaryName));
    if (process.env.XDG_DATA_HOME) globalPaths.push(path.join(process.env.XDG_DATA_HOME, 'officecli', 'bin', binaryName));
    for (const gp of globalPaths) {
      if (existsSync(gp)) {
        fs_extra.copyFileSync(gp, targetPath);
        console.log('[officecli] Copied from global install:', gp);
        return;
      }
    }
    console.error('[officecli] Could not locate officecli binary. Install via: npm install -g officecli');
    process.exit(1);
  }`;

script = script.replace(
  '} catch (err) {\n    console.error(`[officecli] Failed to download: ${err.message}`);\n    console.error(\'[officecli] Install manually: https://github.com/iOfficeAI/OfficeCLI#install\');\n    process.exit(1);\n  }',
  fallbackCode
);

// Add path require if not present
if (!script.includes("const path = require('path');")) {
  const firstLine = script.indexOf('\n');
  // Actually path is already imported, but let's ensure fs_extra is available
}
if (!script.includes('const fs_extra')) {
  script = script.replace(
    "const { execSync } = require('child_process');",
    "const { execSync } = require('child_process');\nconst fs_extra = require('fs');"
  );
}

fs.writeFileSync(scriptPath, script);
console.log('Updated prepareOfficeCLI.js');
