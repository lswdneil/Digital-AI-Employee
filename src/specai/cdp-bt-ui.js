/* UI bluetooth scan — verify device names are readable. */
const http = require('http');
const WebSocket = require('ws');

function getTarget() {
  return new Promise((resolve, reject) => {
    http
      .get('http://127.0.0.1:9230/json', (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve(JSON.parse(data).find((t) => t.type === 'page')));
      })
      .on('error', reject);
  });
}

let msgId = 0;
function send(ws, method, params) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    const handler = (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.id === id) {
        ws.off('message', handler);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    };
    ws.on('message', handler);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function ev(ws, expression) {
  const r = await send(ws, 'Runtime.evaluate', { expression, returnByValue: true });
  return r?.result?.value ?? r;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const target = await getTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));

  await ev(ws, `(() => { location.hash = '#/hardware'; return true; })()`);
  await sleep(2500);
  await ev(ws, `(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => /添加设备|Add Device/.test((b.textContent || '').trim()));
    if (btn) btn.click();
    return true;
  })()`);
  await sleep(1000);
  // click scan
  await ev(ws, `(() => {
    const modal = document.querySelector('.arco-modal');
    const scan = Array.from(modal.querySelectorAll('button')).find((b) => /扫描|Scan/.test((b.textContent || '').trim()));
    if (scan) scan.click();
    return true;
  })()`);
  await sleep(4000);
  const out = await ev(ws, `(() => {
    const modal = document.querySelector('.arco-modal');
    const items = modal ? Array.from(modal.querySelectorAll('[class*="scanItem"]')).map((i) => (i.textContent || '').trim().slice(0, 50)) : [];
    return { count: items.length, sample: items.slice(0, 10) };
  })()`);
  console.log(JSON.stringify(out, null, 2));
  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
