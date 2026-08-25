#!/usr/bin/env node
/**
 * audit-ui.js — 全局 UI 反模式审计（防复发，见 docs/UI-GUIDELINES.md）
 *
 * 扫描 renderer 源码。分级：
 *  - ERROR（必须修）：卡片语言反模式 —— hover 白框 / hover 消失 / 非统一大圆角
 *  - WARN（需人工判断）：硬编码 hex / 页面内 28px 标题（可能有品牌色/第三方色等合理例外）
 *
 * 用法：node scripts/audit-ui.js
 */

const fs = require('fs');
const path = require('path');

const RENDERER_ROOT = path.resolve(__dirname, '../packages/desktop/src/renderer');
const EXTS = ['.tsx', '.ts'];

const ERROR_PATTERNS = [
  { name: 'hover-white-frame (hover:border-color-border-3)', re: /hover:border-\[var\(--color-border-3\)\]/ },
  { name: 'hover-white-frame (neutral-3)', re: /border-\[var\(--color-neutral-3\)\]/ },
  { name: 'hover-disappear (hover:bg-color-bg-2)', re: /hover:!?bg-\[var\(--color-bg-2\)\]/ },
  { name: 'hover-disappear (hover:fill-0)', re: /hover:bg-\[var\(--fill-0\)\]/ },
  { name: 'non-standard big radius (rounded-20px+)', re: /rounded-(20|22|24|28|30)px/ },
];

// 已知合理例外目录/文件（品牌色定义、第三方品牌徽标、主题配置真值、预览面板）
const WARN_EXCEPTIONS = [
  /renderer\/main\.tsx$/,
  /renderer\/styles\//,
  /AddPlatformModal\.tsx$/,
  /EditModeModal\.tsx$/,
  /CssThemeSettings\.tsx$/,
  /PreviewContextMenu\.tsx$/,
  /PreviewHistoryDropdown\.tsx$/,
  /ModelModalContent\.tsx$/,
  /TeamPage\.tsx$/,
  /ScheduledTasksPage\/index\.tsx$/,
];

const WARN_PATTERNS = [
  { name: 'hardcoded hex (non-token)', re: /['"]#[0-9a-fA-F]{6}['"]/, exceptions: WARN_EXCEPTIONS },
  { name: 'page-level 28px heading', re: /text-28px/, exceptions: WARN_EXCEPTIONS },
];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.')) continue;
      walk(full, out);
    } else if (EXTS.includes(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

function isException(rel, exceptions) {
  return exceptions.some((e) => e.test(rel));
}

function main() {
  const files = walk(RENDERER_ROOT);
  let errors = 0;
  let warns = 0;

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(path.resolve(__dirname, '..'), file).replace(/\\/g, '/');

    for (const p of ERROR_PATTERNS) {
      const m = content.match(p.re);
      if (m) {
        const line = content.slice(0, m.index).split('\n').length;
        console.log(`❌ [${p.name}] ${rel}:${line}`);
        errors++;
      }
    }

    for (const p of WARN_PATTERNS) {
      if (isException(rel, p.exceptions)) continue;
      const m = content.match(p.re);
      if (m) {
        const line = content.slice(0, m.index).split('\n').length;
        console.log(`⚠️  [${p.name}] ${rel}:${line}`);
        warns++;
      }
    }
  }

  console.log(`\n结果：${errors} ERROR（必须修）+ ${warns} WARN（人工判断）`);
  if (errors > 0) {
    console.log('❌ 存在卡片语言反模式，见 docs/UI-GUIDELINES.md §2');
    process.exit(1);
  }
  console.log(errors === 0 && warns === 0 ? '✅ 无 UI 反模式' : '⚠️  无 ERROR，WARN 为已知例外/需人工判断');
  process.exit(0);
}

main();
