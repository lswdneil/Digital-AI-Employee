#!/usr/bin/env node
/**
 * check-raw-api-calls.js
 *
 * Enforces that renderer code never talks to the Employee #1 backend with a
 * raw fetch / XHR that bypasses httpBridge (which attaches the JWT and
 * auto-refreshes expired tokens).
 *
 * Historical bug: several components called the backend with bare `fetch()`
 * sending no Authorization header, so every request got 401 (e.g. setup
 * dialog "Failed to save provider (401)"). All backend calls must go through
 * `httpRequest` / `ipcBridge.*` (or the raw XHR/SSE helpers must attach the
 * token themselves).
 *
 * What this script flags:
 *   - a `fetch(...)` / `new XMLHttpRequest` / `xhr.open(...)` whose URL string
 *     contains `/api/` (backend path), when the line does NOT use an
 *     httpBridge wrapper (httpRequest/httpGet/httpPost/httpPut/httpPatch/
 *     httpDelete).
 *   - unless the endpoint is intentionally public (auth/health/status) or is
 *     an EventSource (SSE cannot set headers; handled separately).
 *
 * Usage: node scripts/check-raw-api-calls.js
 * Exit code 1 when violations are found.
 */

const fs = require('fs');
const path = require('path');

const RENDERER_DIR = path.resolve(__dirname, '../packages/desktop/src/renderer');
const EXTENSIONS = new Set(['.ts', '.tsx']);

// Endpoints that are intentionally public (no token required) — raw calls are fine.
const PUBLIC_API_RE =
  /\/api\/(auth\/(login|refresh|setup|status|internal\/users\/system)|health|status|webui\/reset-password|assets\/logos\/)/;

// httpBridge wrappers that already attach the token.
const WRAPPER_RE = /\b(httpRequest|httpGet|httpPost|httpPut|httpPatch|httpDelete)\s*\(/;

// Raw network call starters.
const RAW_CALL_RE = /\b(fetch|EventSource)\s*\(|new\s+XMLHttpRequest|xhr\.open\s*\(/;

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'out') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (EXTENSIONS.has(path.extname(entry.name))) acc.push(full);
  }
  return acc;
}

const violations = [];
const sseNotes = [];

for (const file of walk(RENDERER_DIR)) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  // Raw XHR/upload helpers may authenticate themselves (set an Authorization
  // header from getStoredAccessToken) instead of going through httpBridge.
  const fileSetsAuthHeader = lines.some((l) => /Authorization/.test(l) && /setRequestHeader|headers\s*[:=]/.test(l));

  lines.forEach((line, idx) => {
    if (!line.includes('/api/')) return;
    // Lines using a httpBridge wrapper are fine (token handled inside).
    if (WRAPPER_RE.test(line)) return;
    // Only consider raw network call lines.
    if (!RAW_CALL_RE.test(line)) return;

    const trimmed = line.trim();
    // Public endpoints are callable without a token.
    if (PUBLIC_API_RE.test(trimmed)) return;

    // EventSource (SSE) cannot set an Authorization header; flag as note only
    // (backend must accept a token query param or be public).
    if (/EventSource\s*\(/.test(trimmed)) {
      sseNotes.push(`${file.replace(RENDERER_DIR, 'renderer')}:${idx + 1}: ${trimmed.slice(0, 140)}`);
      return;
    }

    // XHR helpers that attach the token themselves (Authorization header set
    // elsewhere in the same file) are acceptable.
    if (/new\s+XMLHttpRequest|xhr\.open\s*\(/.test(trimmed) && fileSetsAuthHeader) return;

    violations.push(`${file.replace(RENDERER_DIR, 'renderer')}:${idx + 1}: ${trimmed.slice(0, 160)}`);
  });
}

if (sseNotes.length > 0) {
  console.log('⚠️  EventSource (SSE) backend calls — cannot attach JWT header, verify token handling:');
  for (const n of sseNotes) console.log(`   ${n}`);
  console.log('');
}

if (violations.length > 0) {
  console.error(`❌ Found ${violations.length} raw backend API call(s) bypassing httpBridge:`);
  for (const v of violations) console.error(`   ${v}`);
  console.error('\nRoute these through httpRequest / ipcBridge.* so the JWT is attached and 401 is auto-refreshed.');
  process.exit(1);
}

console.log('✅ No raw backend API calls bypassing httpBridge in renderer code.');
process.exit(0);
