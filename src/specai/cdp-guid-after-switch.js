/* After ja-JP switch in session: check guid page + reload persistence. */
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

const guidDump = `(() => {
  const aside = document.querySelector('aside');
  return {
    url: location.href,
    htmlLang: document.documentElement.lang,
    ls: localStorage.getItem('i18nextLng'),
    asideText: aside ? aside.textContent.replace(/\\s+/g, ' ').slice(0, 250) : null,
    heroTitle: document.querySelector('.heroHeader p, .text-2xl')?.textContent?.trim()?.slice(0, 120) || null,
    bodySnippet: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 350),
  };
})()`;

async function main() {
  const target = await getTarget();
  const ws = await connect(target.webSocketDebuggerUrl);
  console.log('== target:', target.url);

  console.log('\n[1] navigate to /guid (SPA nav, i18n.language should still be ja-JP in session)...');
  await evaluate(ws, `(() => { location.hash = '#/guid'; return true; })()`);
  await sleep(2500);
  console.log(JSON.stringify(await evaluate(ws, guidDump), null, 2));

  console.log('\n[2] hard reload (initLanguage re-runs; localStorage still zh-CN because PUT 401)...');
  await evaluate(ws, `(() => { location.reload(); return true; })()`);
  await sleep(5000);
  console.log(JSON.stringify(await evaluate(ws, guidDump), null, 2));

  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
