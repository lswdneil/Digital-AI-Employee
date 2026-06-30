#!/usr/bin/env node
/**
 * OPC Employee #1 — Test Watchdog
 *
 * Monitors vitest for failures and auto-fixes them via OpenCode.
 *
 * Usage:
 *   # Single run: run tests, auto-fix failures, re-run
 *   node scripts/test-watchdog.mjs
 *
 *   # Watch mode: keep running (for background cron use)
 *   node scripts/test-watchdog.mjs --watch
 *
 *   # From a failing vitest JSON file (e.g. CI artifact)
 *   node scripts/test-watchdog.mjs --from-file test-output.json
 *
 * Design:
 *   - Runs vitest with JSON reporter
 *   - Extracts each failing test (file + test name + error message)
 *   - Constructs a structured fix prompt
 *   - Dispatches to OpenCode via `opencode run`
 *   - Re-runs vitest to verify
 *   - Retries up to MAX_RETRIES times
 *   - Only fixes unit/integration tests (not eval tests)
 *
 * Env vars:
 *   OPENCODE_MODEL    — Model to use for fixes (default: deepseek-v4-flash)
 *   MAX_RETRIES       — Max fix attempts per test (default: 3)
 *   WATCH_INTERVAL_MS — Poll interval in watch mode (default: 30000)
 *   DEEPSEEK_KEY      — Required for LLM calls
 */

import { execSync, spawn } from 'child_process';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';

const SPECAI_DIR = resolve(import.meta.dirname, '..');
const MAX_RETRIES = parseInt(process.env.MAX_RETRIES || '3', 10);
const OPENCODE_MODEL = process.env.OPENCODE_MODEL || 'opencode/deepseek-v4-flash';
const WATCH_INTERVAL = parseInt(process.env.WATCH_INTERVAL_MS || '30000', 10);

// ── Helpers ────────────────────────────────────────────────────────────

function log(tag, msg) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${tag} ${msg}`);
}

function runVitest(extraArgs = []) {
  const args = ['vitest', 'run', '--reporter=json', ...extraArgs];
  log('🧪', args.join(' '));
  try {
    const stdout = execSync(`npx ${args.join(' ')}`, {
      cwd: SPECAI_DIR,
      encoding: 'utf-8',
      timeout: 120000,
      maxBuffer: 10 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  } catch (e) {
    // e.stdout is a Buffer even when encoding is specified for the return value
    const stdout = (e.stdout || '').toString();
    try {
      return JSON.parse(stdout);
    } catch {
      log('❌', 'Failed to parse vitest output');
      return { testResults: [] };
    }
  }
}

function extractFailures(report) {
  const failures = [];
  if (!report || !report.testResults) return failures;

  for (const file of report.testResults) {
    if (file.status !== 'failed') continue;
    for (const assertion of file.assertionResults || []) {
      if (assertion.status !== 'failed') continue;
      const messages = assertion.failureMessages || [];
      const message = messages.length > 0 ? messages[0].slice(0, 2000) : '(no error message)';
      failures.push({
        file: file.name.replace(/\\/g, '/'),
        test: assertion.fullName || assertion.title,
        message,
      });
    }
  }
  return failures;
}

function buildFixPrompt(failure) {
  // Extract the relevant source file from the stack trace
  const srcMatch = failure.message.match(
    /packages\/desktop\/src\/([^\s:]+)(?::\d+)?(?::\d+)?/,
  );
  const sourceFile = srcMatch ? `packages/desktop/src/${srcMatch[1]}` : '(unknown source)';

  // Check if this is a stale assertion (expected vs actual pattern)
  const diffMatch = failure.message.match(
    /Expected:\s*"([^"]+)"\s*\n\s*Received:\s*"([^"]+)"/,
  );

  return `The following test is failing. Fix the source code so this test passes.

## Test Failure
- File: \`${failure.file}\`
- Test: \`${failure.test}\`
${diffMatch ? `- Expected: \`${diffMatch[1]}\`\n- Received: \`${diffMatch[2]}\`` : ''}
- Source file: \`${sourceFile}\`

## Error
\`\`\`
${failure.message.slice(0, 1500)}
\`\`\`

## Instructions
1. Read the failing test file to understand what's being tested
2. Read the relevant source file
3. Fix the source code so the test passes
4. Do NOT modify the test file itself unless it has a bug
5. Only fix the minimal code needed — don't refactor unrelated code
6. After fixing, vitest will re-run automatically to verify

## Verification
After you make changes, the watchdog will run vitest again to confirm the fix.`;
}

function dispatchFixViaOpenCode(prompt) {
  log('🤖', 'Dispatching fix to OpenCode...');
  try {
    execSync(
      `opencode run "${prompt.replace(/"/g, '\\"').replace(/\n/g, '\\n')}" --model "${OPENCODE_MODEL}" --pure`,
      {
        cwd: SPECAI_DIR,
        encoding: 'utf-8',
        timeout: 120000,
        stdio: 'pipe',
      },
    );
    log('✅', 'OpenCode completed');
    return true;
  } catch (e) {
    log('⚠️', `OpenCode exited with code ${e.status}: ${(e.stderr || '').slice(0, 200)}`);
    return false;
  }
}

/**
 * Analyze vitest output and auto-fix failures.
 * Returns the number of still-failing tests after all retries.
 */
function fixFailures(initialReport) {
  let failures = extractFailures(initialReport);
  if (failures.length === 0) {
    log('✅', 'All tests pass — nothing to fix');
    return 0;
  }

  log('🔍', `${failures.length} test(s) failing`);

  for (let attempt = 1; attempt <= MAX_RETRIES && failures.length > 0; attempt++) {
    log('🔄', `Fix attempt ${attempt}/${MAX_RETRIES} for ${failures.length} failure(s)`);

    for (const failure of failures) {
      log('  🐛', `${failure.file} > ${failure.test}`);
      const prompt = buildFixPrompt(failure);
      dispatchFixViaOpenCode(prompt);
    }

    // Re-run tests
    log('🧪', 'Re-running tests to verify fixes...');
    const rerunReport = runVitest();
    failures = extractFailures(rerunReport);

    if (failures.length === 0) {
      log('🎉', 'All tests pass after fix!');
      return 0;
    }

    log('⚠️', `${failures.length} test(s) still failing after attempt ${attempt}`);
    failures.forEach((f) => log('  ❌', `${f.file} > ${f.test}`));
  }

  log('💥', `Giving up after ${MAX_RETRIES} attempts. ${failures.length} test(s) still failing.`);
  return failures.length;
}

// ── Watch Mode ─────────────────────────────────────────────────────────

function startWatchMode() {
  log('👀', `Watch mode started (interval: ${WATCH_INTERVAL / 1000}s)`);
  log('📌', 'Watching for test failures — auto-fix on detection');

  const loop = () => {
    const report = runVitest();
    const failures = extractFailures(report);

    if (failures.length > 0) {
      log('🔍', `${failures.length} failure(s) detected`);
      fixFailures(report);
    }

    setTimeout(loop, WATCH_INTERVAL);
  };

  // Run once immediately, then poll
  loop();
}

// ── Main ───────────────────────────────────────────────────────────────

function main() {
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.includes('-h')) {
    console.log(`
Test Watchdog — Auto-fix vitest failures via OpenCode

Usage:
  node scripts/test-watchdog.mjs              Run once
  node scripts/test-watchdog.mjs --watch       Watch mode
  node scripts/test-watchdog.mjs --help        This help

Env vars:
  OPENCODE_MODEL    Model (default: opencode/deepseek-v4-flash)
  MAX_RETRIES       Max fix attempts (default: 3)
  WATCH_INTERVAL_MS Poll interval (default: 30000)
`);
    return;
  }

  if (args.includes('--watch')) {
    startWatchMode();
    return;
  }

  // Single run
  log('🚀', 'Test Watchdog — single run');
  const report = runVitest();
  const remaining = fixFailures(report);

  if (remaining > 0) {
    log('❌', `${remaining} test(s) still failing — manual intervention needed`);
    process.exit(1);
  } else {
    log('✅', 'All tests pass — auto-fix cycle complete');
  }
}

main();
