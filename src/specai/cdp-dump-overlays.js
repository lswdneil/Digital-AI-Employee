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

  // dump every overlay-ish container
  const dump = await evaluate(
    ws,
    `(() => {
      const sels = ['.arco-modal', '.arco-drawer', '.arco-popover', '.arco-trigger', '.arco-select-popup', '.arco-message', '[class*="settings"]', '[class*="Settings"]', '[class*="modal"]'];
      const out = {};
      sels.forEach((sel) => {
        const els = [...document.querySelectorAll(sel)];
        if (els.length) {
          out[sel] = els.slice(0, 4).map((el) => ({
            cls: (el.className || '').toString().slice(0, 90),
            txt: (el.textContent || '').replace(/\\s+/g, ' ').slice(0, 160),
            visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length),
          }));
        }
      });
      const selects = [...document.querySelectorAll('.arco-select')].map((s) => ({
        cls: (s.className || '').toString().slice(0, 70),
        txt: (s.textContent || '').trim().slice(0, 40),
      }));
      out['.arco-select (all)'] = selects;
      return out;
    })()`
  );
  console.log(JSON.stringify(dump, null, 2));
  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
