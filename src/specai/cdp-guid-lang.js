/* CDP probe: guid page language switching behavior (real page context). */
const http = require('http');
const WebSocket = require('ws');

const CDP_PORT = 9230;
const I18N_URL =
  '/@fs/C:/Users/wd_al/Downloads/deepseek-harness-workspace/download/opc-employee-1-v3-fork/src/specai/packages/desktop/src/renderer/services/i18n/index.ts';

function getTarget() {
  return new Promise((resolve, reject) => {
    http
      .get(`http://127.0.0.1:${CDP_PORT}/json`, (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          const targets = JSON.parse(data);
          const page = targets.find((t) => t.type === 'page');
          if (!page) return reject(new Error('no page target'));
          resolve(page);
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

const snapshotExpr = `(() => {
  const hero = document.querySelector('.heroHeader p, .heroHeader, .text-2xl')?.textContent?.trim() || '';
  const pick = (sel) => document.querySelector(sel)?.textContent?.trim() || null;
  return {
    ls: localStorage.getItem('i18nextLng'),
    htmlLang: document.documentElement.lang,
    href: location.href,
    heroTitle: hero.slice(0, 120),
    buttons: Array.from(document.querySelectorAll('button')).map((b) => b.textContent.trim()).filter(Boolean).slice(0, 12),
    placeholder: pick('textarea')?.slice(0, 60),
  };
})()`;

async function main() {
  const target = await getTarget();
  const ws = await connect(target.webSocketDebuggerUrl);
  console.log('== target:', target.url);

  console.log('\n[1] BASELINE (current page):');
  console.log(JSON.stringify(await evaluate(ws, snapshotExpr), null, 2));

  console.log('\n[2] dynamic-import i18n module & read instance language:');
  const probeImport = await evaluate(
    ws,
    `(async () => {
      try {
        const m = await import(${JSON.stringify(I18N_URL)});
        const before = m.default.language;
        let switched = null, err = null;
        try { await m.changeLanguage('ja-JP'); switched = m.default.language; }
        catch (e) { err = String(e && e.message || e); switched = m.default.language; }
        return { before, switched, err, lsAfter: localStorage.getItem('i18nextLng') };
      } catch (e) {
        return { importError: String(e && e.message || e) };
      }
    })()`,
    true
  );
  console.log(JSON.stringify(probeImport, null, 2));

  await new Promise((r) => setTimeout(r, 1500));

  console.log('\n[3] AFTER switch to ja-JP (DOM):');
  console.log(JSON.stringify(await evaluate(ws, snapshotExpr), null, 2));

  console.log('\n[4] restore zh-CN:');
  const restore = await evaluate(
    ws,
    `(async () => {
      try {
        const m = await import(${JSON.stringify(I18N_URL)});
        await m.changeLanguage('zh-CN');
        return { lang: m.default.language };
      } catch (e) { return { err: String(e && e.message || e) }; }
    })()`,
    true
  );
  console.log(JSON.stringify(restore, null, 2));

  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
