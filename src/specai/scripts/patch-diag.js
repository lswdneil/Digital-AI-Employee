/**
 * Replace all console.log/warn('[WeChatBridge] ...') with diag(...) calls.
 * Also adds the diag() function definition.
 */
const fs = require('fs');
const path = require('path');

const filePath = path.resolve(__dirname, '../../packages/desktop/src/process/services/employee1/channels/weixin-bridge.ts');
let content = fs.readFileSync(filePath, 'utf8');

// 1. Add diag function after the imports section
const importEnd = content.indexOf('// ── Constants');
const diagFn = `
// ── Diagnostic log (written to project root) ──────────────────────
const DIAG_LOG_PATH = require('path').resolve(process.cwd(), 'wechat-bridge-diag.log');
function diag(msg: string): void {
  const line = new Date().toISOString() + ' [WeChatBridge] ' + msg + '\\n';
  try { require('fs').appendFileSync(DIAG_LOG_PATH, line); } catch {}
}
`;

content = content.slice(0, importEnd) + diagFn + content.slice(importEnd);

// 2. Replace all console.log/warn('[WeChatBridge] X') with diag('X')
// We need to handle:
// - Simple strings: console.log('[WeChatBridge] Started on port ' + port);
// - Concatenated: console.log('[WeChatBridge] got ' + n + ' msgs');
// - console.warn: console.warn('[WeChatBridge] error: ' + e.message);

let lines = content.split('\n');
let result = lines.map(line => {
  const trimmed = line.trim();
  if (!trimmed.startsWith('console.log') && !trimmed.startsWith('console.warn')) {
    return line;
  }
  
  const indent = line.slice(0, line.length - line.trimStart().length);
  const isWarn = trimmed.startsWith('console.warn');
  const diagPrefix = isWarn ? "diag('WARN: " : "diag('";
  
  // Find the message argument after '[WeChatBridge] '
  const tagIdx = trimmed.indexOf('[WeChatBridge] ');
  if (tagIdx < 0) return line;
  
  const afterTag = trimmed.slice(tagIdx + '[WeChatBridge] '.length);
  
  // Remove trailing ); or ) or ;
  let msg = afterTag;
  if (msg.endsWith(');')) msg = msg.slice(0, -2);
  else if (msg.endsWith(')')) msg = msg.slice(0, -1);
  
  return indent + diagPrefix + msg + ');';
});

fs.writeFileSync(filePath, result.join('\n'));
console.log('Done. Replaced console.log/warn calls with diag().');
