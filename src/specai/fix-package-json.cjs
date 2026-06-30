const fs = require('fs');
const path = require('path');
const p = path.resolve(__dirname, 'node_modules/@earendil-works/pi-coding-agent/package.json');

let raw = fs.readFileSync(p, 'utf8');

// Find the content range
const nameIdx = raw.indexOf('"name"');
const lastBrace = raw.lastIndexOf('}');
if (nameIdx < 0) { console.error('Cannot find name field'); process.exit(1); }

// Extract content from "name" to before the engines brace
let content = raw.substring(nameIdx, raw.length).trimEnd();

// Check if it starts/ends properly
console.log('Starts with:', JSON.stringify(content.substring(0, 20)));
console.log('Ends with:', JSON.stringify(content.substring(content.length - 30)));

// Just write it with braces and let JSON.parse validate
let json = '{' + content + '\n}';
try {
  const obj = JSON.parse(json);
  console.log('OK - name:', obj.name);
  fs.writeFileSync(p, json, 'utf8');
  console.log('Fixed. Size:', json.length);
} catch(e) {
  console.error('FAIL:', e.message);
  const match = e.message.match(/position (\d+)/);
  if (match) {
    const pos = parseInt(match[1]);
    console.log('Before:', JSON.stringify(json.substring(Math.max(0,pos-40), pos)));
    console.log('At pos:', JSON.stringify(json.substring(pos, pos+20)));
  }
}
