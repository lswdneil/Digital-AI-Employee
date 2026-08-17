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

  // Instrument fetch BEFORE reload via addScriptToEvaluateOnNewDocument
  const patch = `
    (() => {
      window.__fetchLog = [];
      const origFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        try {
          const url = typeof input === 'string' ? input : (input && input.url) || String(input);
          const method = (init && init.method) || 'GET';
          const body = init && init.body ? String(init.body).slice(0, 120) : '';
          if (/\\/api\\/settings\\//.test(url)) {
            window.__fetchLog.push({
              t: new Date().toISOString().slice(11, 23),
              method, url: url.slice(-60), body,
              stack: (new Error().stack || '').split('\\n').slice(2, 7).join(' | '),
            });
          }
        } catch (e) {}
        return origFetch(input, init);
      };
    })();
  `;
  await send(ws, 'Page.enable', {});
  await send(ws, 'Page.addScriptToEvaluateOnNewDocument', { source: patch });

  console.log('\n[1] set localStorage ja-JP + reload...');
  await evaluate(ws, `(() => { localStorage.setItem('i18nextLng', 'ja-JP'); location.reload(); return true; })()`);
  await sleep(9000);

  console.log('\n[2] fetch log of /api/settings/ calls during reload:');
  const log = await evaluate(ws, `(() => window.__fetchLog || [])()`);
  console.log(JSON.stringify(log, null, 2));

  console.log('\n[3] page state:');
  console.log(JSON.stringify(await evaluate(ws, `(() => ({
    url: location.href, ls: localStorage.getItem('i18nextLng'), htmlLang: document.documentElement.lang,
    heroTitle: document.querySelector('.heroHeader p, .text-2xl')?.textContent?.trim()?.slice(0, 60) || null,
    settingsSelect: [...document.querySelectorAll('.arco-select')].map((s) => (s.textContent || '').trim().slice(0, 20)),
  }))()`), null, 2));

  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
