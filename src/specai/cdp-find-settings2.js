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

async function main() {
  const target = await getTarget();
  const ws = await connect(target.webSocketDebuggerUrl);
  console.log('== target:', target.url);

  const res = await evaluate(
    ws,
    `(() => {
      const aside = document.querySelector('aside');
      const out = [];
      if (!aside) return { error: 'no aside' };
      aside.querySelectorAll('*').forEach((el) => {
        const txt = (el.textContent || '').trim();
        if (txt && txt.length <= 20 && /设置|Settings|偏好/.test(txt)) {
          let clickable = el.closest('button, [role="button"], [class*="item"], [class*="nav"], a, li');
          const r = (clickable || el).getBoundingClientRect();
          out.push({
            tag: el.tagName,
            elCls: (el.className || '').toString().slice(0, 60),
            txt: txt.slice(0, 20),
            clickTag: clickable ? clickable.tagName : null,
            clickCls: clickable ? (clickable.className || '').toString().slice(0, 90) : null,
            x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
          });
        }
      });
      return { count: out.length, items: out.slice(0, 25) };
    })()`
  );
  console.log(JSON.stringify(res, null, 2));
  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
