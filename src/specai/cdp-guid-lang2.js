/* Real-UI E2E: login page language select -> login -> guid page language.
 * Uses the page's own React/i18n instance via real DOM events (no module import). */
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const loginSnapshot = `(() => {
  const sel = document.getElementById('lang-select');
  return {
    url: location.href,
    ls: localStorage.getItem('i18nextLng'),
    htmlLang: document.documentElement.lang,
    selectValue: sel ? sel.value : null,
    title: document.querySelector('.login-page__title')?.textContent?.trim() || null,
    subtitle: document.querySelector('.login-page__subtitle')?.textContent?.trim() || null,
    usernameLabel: document.querySelector('.login-page__label')?.textContent?.trim() || null,
    usernamePlaceholder: document.getElementById('username')?.placeholder || null,
    passwordPlaceholder: document.getElementById('password')?.placeholder || null,
    submit: document.querySelector('.login-page__submit')?.textContent?.trim() || null,
    rememberMe: document.querySelector('.login-page__checkbox label')?.textContent?.trim() || null,
    footer: document.querySelector('.login-page__footer-quote')?.textContent?.trim() || null,
  };
})()`;

const guidSnapshot = `(() => {
  const hero = document.querySelector('.heroHeader p, .text-2xl')?.textContent?.trim() || '';
  return {
    url: location.href,
    htmlLang: document.documentElement.lang,
    heroTitle: hero.slice(0, 150),
    bodySnippet: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 400),
  };
})()`;

async function main() {
  const target = await getTarget();
  const ws = await connect(target.webSocketDebuggerUrl);
  console.log('== target:', target.url);

  // [0] force logout: clear tokens + set baseline zh-CN, reload
  console.log('\n[0] clear tokens, set i18nextLng=zh-CN, reload...');
  await evaluate(ws, `(() => {
    localStorage.removeItem('specai_access_token');
    localStorage.removeItem('specai_refresh_token');
    localStorage.setItem('i18nextLng', 'zh-CN');
    location.href = location.origin + '/#/login';
    return true;
  })()`);
  await sleep(4000);

  console.log('\n[1] LOGIN PAGE baseline (zh-CN):');
  console.log(JSON.stringify(await evaluate(ws, loginSnapshot), null, 2));

  // [2] switch to ja-JP via real native select event
  console.log('\n[2] set native select to ja-JP + dispatch change...');
  await evaluate(ws, `(() => {
    const sel = document.getElementById('lang-select');
    if (!sel) return { error: 'no lang-select' };
    sel.value = 'ja-JP';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return { value: sel.value };
  })()`);
  await sleep(2500);

  console.log('\n[3] LOGIN PAGE after select ja-JP:');
  console.log(JSON.stringify(await evaluate(ws, loginSnapshot), null, 2));

  // [4] login with credentials
  console.log('\n[4] fill credentials + submit...');
  await evaluate(ws, `(() => {
    const set = (id, v) => {
      const el = document.getElementById(id);
      if (!el) return false;
      const proto = Object.getPrototypeOf(el);
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, v); else el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    };
    const okU = set('username', 'dev_spec@spec.ai');
    const okP = set('password', 'spec123456');
    return { okU, okP };
  })()`);
  await sleep(500);
  await evaluate(ws, `(() => {
    document.querySelector('.login-page__submit')?.click();
    return true;
  })()`);
  await sleep(5000);

  console.log('\n[5] AFTER LOGIN (expect /guid):');
  console.log(JSON.stringify(await evaluate(ws, guidSnapshot), null, 2));

  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
