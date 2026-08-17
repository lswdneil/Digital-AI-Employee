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

  // capture console
  const logs = [];
  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    if (msg.method === 'Runtime.consoleAPICalled') {
      const args = (msg.params.args || []).map((a) => (a.value !== undefined ? String(a.value) : a.description || '')).join(' ');
      if (/i18n|language|Failed to|persist/i.test(args)) logs.push(`[console.${msg.params.type}] ${args.slice(0, 200)}`);
    }
  });
  await send(ws, 'Runtime.enable', {});

  console.log('\n[1] current page state:');
  console.log(JSON.stringify(await evaluate(ws, `(() => ({
    url: location.href, ls: localStorage.getItem('i18nextLng'), htmlLang: document.documentElement.lang,
    selectors: [...document.querySelectorAll('.arco-select')].map((s) => (s.textContent || '').trim().slice(0, 20)),
    bodySnippet: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 150),
  }))()`), null, 2));

  console.log('\n[2] force localStorage ja-JP + reload...');
  await evaluate(ws, `(() => { localStorage.setItem('i18nextLng', 'ja-JP'); location.reload(); return true; })()`);
  await sleep(8000);

  console.log('\n[3] after reload:');
  console.log(JSON.stringify(await evaluate(ws, `(() => ({
    url: location.href, ls: localStorage.getItem('i18nextLng'), htmlLang: document.documentElement.lang,
    selectors: [...document.querySelectorAll('.arco-select')].map((s) => (s.textContent || '').trim().slice(0, 20)),
    heroTitle: document.querySelector('.heroHeader p, .text-2xl')?.textContent?.trim()?.slice(0, 80) || null,
    asideText: document.querySelector('aside')?.textContent?.replace(/\\s+/g, ' ').slice(0, 120) || null,
  }))()`), null, 2));
  console.log('\n== captured console (i18n related):');
  logs.forEach((l) => console.log(l));
  if (!logs.length) console.log('(none)');

  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
