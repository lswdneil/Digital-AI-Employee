/**
 * archive-release.mjs — 发布归档脚本（每次 dist:win 打包后调用）。
 *
 * 把 src/specai/out/ 里的构建产物（exe / zip / latest.yml / blockmap）归档到
 * 本地 release-artifacts/v<版本>/，并写入 BUILD.md（commit / 日期 / 变更摘要），
 * 最后更新 RELEASES.md 索引。归档完成后才允许发布到 GitHub。
 *
 * 用法：
 *   node scripts/archive-release.mjs            # 自动读取 out/latest.yml 的版本
 *   node scripts/archive-release.mjs --version 1.2.0   # 显式指定版本
 */
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const outDir = resolve(root, 'out');

// 归档根目录：workspace 根下的 release-artifacts（与源码严格分离）
// root = .../src/specai; archive root = workspace download root (3 levels up)
const workspaceRoot = resolve(root, '..', '..', '..'); // src/specai → download
const archiveRoot = resolve(workspaceRoot, 'release-artifacts');

function fail(msg) {
  console.error('[archive] ' + msg);
  process.exit(1);
}

function getVersion() {
  const argIdx = process.argv.indexOf('--version');
  if (argIdx >= 0 && process.argv[argIdx + 1]) return process.argv[argIdx + 1];
  const latestYml = join(outDir, 'latest.yml');
  if (existsSync(latestYml)) {
    const m = readFileSync(latestYml, 'utf8').match(/^version:\s*(\S+)/m);
    if (m) return m[1];
  }
  // fallback: package.json version
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  return pkg.version;
}

function getCommit() {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: root, encoding: 'utf-8' }).trim();
  } catch {
    return 'unknown';
  }
}

function getChangeSummary(version) {
  try {
    const out = execSync('git log --oneline -8 --format=%h%x20%s', { cwd: root, encoding: 'utf-8' }).trim();
    return out || '（无提交记录）';
  } catch {
    return '（无法读取 git 日志）';
  }
}

function main() {
  if (!existsSync(outDir)) fail(`out 目录不存在：${outDir}（请先运行 npm run dist:win）`);
  const version = getVersion();
  const targetDir = join(archiveRoot, 'v' + version);
  mkdirSync(targetDir, { recursive: true });

  // 需要归档的产物（exe / zip / latest.yml / *.blockmap）
  const patterns = [
    new RegExp(`^${'specai'}-${version}-win-x64\\.exe$`),
    new RegExp(`^${'specai'}-${version}-win-x64\\.zip$`),
    /^latest\.yml$/,
    /\.blockmap$/,
  ];
  const files = readdirSync(outDir).filter((f) => patterns.some((p) => p.test(f)));
  if (files.length === 0) {
    fail(`out/ 中未找到版本 ${version} 的产物（exe/zip/latest.yml）`);
  }

  const copied = [];
  for (const f of files) {
    const src = join(outDir, f);
    if (!statSync(src).isFile()) continue;
    copyFileSync(src, join(targetDir, f));
    copied.push(f);
  }

  // 写 BUILD.md
  const commit = getCommit();
  const changes = getChangeSummary(version);
  const buildMd = `# v${version} — 构建记录

- **版本号**：${version}
- **归档日期**：${new Date().toISOString()}
- **源码 commit**：${commit}
- **产物**：
${copied.map((f) => `  - \`${f}\``).join('\n')}

## 变更摘要（最近提交）
\`\`\`
${changes}
\`\`\`
`;
  writeFileSync(join(targetDir, 'BUILD.md'), buildMd, 'utf8');

  // 更新 RELEASES.md 索引（在表格末尾追加一行）
  const releasesMd = join(archiveRoot, 'RELEASES.md');
  if (existsSync(releasesMd)) {
    let md = readFileSync(releasesMd, 'utf8');
    const marker = '## 版本索引';
    const row = `| ${version} | ${new Date().toISOString().slice(0, 10)} | ✅ 已归档 | commit ${commit} |`;
    // 插入到表格最后一行（第一个空行前）
    const idx = md.indexOf(marker);
    if (idx >= 0) {
      const tableEnd = md.indexOf('\n\n', idx);
      if (tableEnd >= 0) {
        md = md.slice(0, tableEnd) + '\n' + row + md.slice(tableEnd);
      } else {
        md = md.replace(/^## 版本索引[\s\S]*$/m, (m) => m + '\n' + row);
      }
    }
    writeFileSync(releasesMd, md, 'utf8');
  }

  console.log(`[archive] ✅ v${version} 已归档到 ${targetDir}`);
  console.log(`[archive]   产物：${copied.join(', ')}`);
  console.log(`[archive]   commit：${commit}`);
  console.log('[archive] 归档完成，可以发布到 GitHub（lswdneil/Digital-AI-Employee）。');
}

main();
