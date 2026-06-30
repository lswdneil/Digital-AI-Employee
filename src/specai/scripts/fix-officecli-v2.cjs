const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = 'C:\\Users\\wd_al\\workspace.neil\\opc-employee-1-v3\\src\\specai';
const scriptPath = path.join(PROJECT_ROOT, 'scripts', 'prepareOfficeCLI.js');
let content = fs.readFileSync(scriptPath, 'utf-8');

const bunCacheFallback = [
  '    // Fallback 1: check bun cache (node_modules/.bun/officecli@*/node_modules/officecli/runtime/)',
  '    try {',
  "      const bunDir = join(PROJECT_ROOT, 'node_modules', '.bun');",
  '      if (existsSync(bunDir)) {',
  '        const entries = fs_extra.readdirSync(bunDir);',
  "        const officePkg = entries.find(e => e.startsWith('officecli@'));",
  '        if (officePkg) {',
  "          const bunBin = join(bunDir, officePkg, 'node_modules', 'officecli', 'runtime', binaryName);",
  '          if (existsSync(bunBin)) {',
  '            fs_extra.copyFileSync(bunBin, targetPath);',
  "            console.log('[officecli] Copied from bun cache:', bunBin);",
  '            return;',
  '          }',
  '        }',
  '      }',
  '    } catch (e3) { /* bun cache not found */ }',
].join('\n');

// Insert after the download catch error console line
const oldText = '  } catch (err) {\n    console.error(`[officecli] Download failed: ${err.message}`);\n    // Fallback 1: resolve from npm local install (node_modules)';
const newText = '  } catch (err) {\n    console.error(`[officecli] Download failed: ${err.message}`);\n' + bunCacheFallback + '\n    // Fallback 2: resolve from npm local install (node_modules)';

if (content.includes(oldText)) {
  content = content.replace(oldText, newText);
  // Renumber remaining fallbacks
  content = content.replace('    // Fallback 2: globally installed officecli', '    // Fallback 3: globally installed officecli');
  fs.writeFileSync(scriptPath, content);
  console.log('Added bun cache fallback');
} else {
  console.log('Pattern not found. Current file state:');
  console.log(content.substring(content.indexOf('catch'), content.indexOf('catch') + 400));
}
