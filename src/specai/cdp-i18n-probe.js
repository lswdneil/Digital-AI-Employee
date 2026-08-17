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

  const probe = await evaluate(
    ws,
    `(async () => {
      const out = { lsNow: localStorage.getItem('i18nextLng'), navLang: navigator.language };
      try {
        const m = await import(${JSON.stringify(I18N_URL)});
        out.importedLanguage = m.default.language;
        out.importedResolved = m.default.resolvedLanguage;
        out.hasJaBundle = m.default.hasResourceBundle('ja-JP', 'translation');
        // Also read via a fresh t() call on the imported instance
        out.tWelcome = m.default.t('conversation.welcome.title');
      } catch (e) {
        out.importError = String(e && e.message || e);
      }
      return out;
    })()`,
    true
  );
  console.log(JSON.stringify(probe, null, 2));

  // try fresh page import with cache-busting to force a NEW module instance
  const probe2 = await evaluate(
    ws,
    `(async () => {
      const out = {};
      try {
        const m = await import(${JSON.stringify(I18N_URL)} + '?probe=' + Date.now());
        out.freshImportedLanguage = m.default.language;
        out.lsBefore = localStorage.getItem('i18nextLng');
        out.navLang = navigator.language;
        // manually run initLanguage-equivalent: what would the module do now?
        const cfg = await import('/@fs/C:/Users/wd_al/Downloads/deepseek-harness-workspace/download/opc-employee-1-v3-fork/src/specai/packages/desktop/src/common/config/configService.ts');
        out.cfgLanguage = cfg.configService.get('language');
      } catch (e) {
        out.err = String(e && e.message || e);
      }
      return out;
    })()`,
    true
  );
  console.log(JSON.stringify(probe2, null, 2));

  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
