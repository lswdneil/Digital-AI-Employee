const fs = require('fs');
const content = fs.readFileSync(
  'packages/desktop/src/process/services/employee1/channels/weixin-bridge.ts',
  'utf8'
);

// Find the diag function
const startIdx = content.indexOf('function diag(msg');
if (startIdx < 0) {
  console.log('diag function not found');
  process.exit(1);
}

// Find the end of the function (closing })
// Find the next non-whitespace line after "function diag(msg: string): void {"
const lines = content.split('\n');
let funcStartLine = -1;
let funcEndLine = -1;
for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('function diag(msg')) {
    funcStartLine = i;
  }
  if (funcStartLine >= 0 && lines[i].trim() === '}') {
    // Check if the previous content looks like a function end
    funcEndLine = i;
    break;
  }
}

if (funcStartLine < 0 || funcEndLine < 0) {
  console.log('Could not find function boundaries');
  process.exit(1);
}

// Replace everything between funcStartLine and funcEndLine with the fixed version
const before = lines.slice(0, funcStartLine).join('\n');
const after = lines.slice(funcEndLine + 1).join('\n');
const fixed = `function diag(msg: string): void {
  const ts = new Date().toISOString();
  const line = ts + ' [WeChatBridge] ' + msg + '\\n';
  try { require('fs').appendFileSync(DIAG_LOG_PATH, line); } catch (e) {}
}`;

const result = before + '\n' + fixed + '\n' + after;
fs.writeFileSync(
  'packages/desktop/src/process/services/employee1/channels/weixin-bridge.ts',
  result
);
console.log('Fixed diag function');
