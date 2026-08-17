const http = require('http');
const WebSocket = require('ws');

const CDP_PORT = 9230;

function getTarget() {
  return new Promise((resolve, reject) => {
    http
      .get(`http://127.0.0.1:${CDP_PORT}/json`, (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          const targets = JSON.parse(data);
          resolve(targets.find((t) => t.type === 'page'));
        });
      })
      .on('error', reject);
  });
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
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

async function evaluate(ws, expression, awaitPromise = false) {
  const r = await send(ws, 'Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true,
  });
  if (r.exceptionDetails) {
    return { __exception: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  }
  return r.result?.value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const target = await getTarget();
  const ws = await connect(target.webSocketDebuggerUrl);
  console.log('== target:', target.url);

  // Find clickable elements mentioning settings / 设置
  const buttons = await evaluate(
    ws,
    `(() => {
      const out = [];
      document.querySelectorAll('button, [role="button"], li, .arco-menu-item, [class*="nav"], [class*="menu"]').forEach((el) => {
        const txt = (el.textContent || '').trim();
        if (txt && txt.length < 30 && /设置|settings|Settings|偏好|偏好设置/i.test(txt)) {
          const r = el.getBoundingClientRect();
          out.push({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 80), txt: txt.slice(0, 30), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) });
        }
      });
      return out.slice(0, 20);
    })()`
  );
  console.log('\n== elements mentioning settings:', JSON.stringify(buttons, null, 2));

  // Also dump all clickable text nodes for nav area
  const nav = await evaluate(
    ws,
    `(() => {
      const out = [];
      document.querySelectorAll('[class*="sider"], [class*="sidebar"], [class*="nav"], aside, nav').forEach((el) => {
        out.push({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 100), txt: (el.textContent || '').replace(/\\s+/g, ' ').slice(0, 120) });
      });
      return out.slice(0, 10);
    })()`
  );
  console.log('\n== nav containers:', JSON.stringify(nav, null, 2));

  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
