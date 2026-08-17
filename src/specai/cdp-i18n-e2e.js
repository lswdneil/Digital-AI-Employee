/* End-to-end i18n verification after A/B/C fixes:
 * 1. reload -> login page (clean state)
 * 2. select ja-JP on login page -> expect login page in Japanese + localStorage updated (fix C)
 * 3. login -> /guid -> expect Japanese + localStorage persisted
 * 4. reload -> expect language STILL ja-JP (fix B: initLanguage honors localStorage)
 * 5. restore zh-CN */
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

const loginSnapshot = `(() => {
  const sel = document.getElementById('lang-select');
  return {
    url: location.href,
    ls: localStorage.getItem('i18nextLng'),
    htmlLang: document.documentElement.lang,
    selectValue: sel ? sel.value : null,
    title: document.querySelector('.login-page__title')?.textContent?.trim() || null,
    usernameLabel: document.querySelector('.login-page__label')?.textContent?.trim() || null,
    submit: document.querySelector('.login-page__submit')?.textContent?.trim() || null,
  };
})()`;

const guidSnapshot = `(() => {
  const aside = document.querySelector('aside');
  return {
    url: location.href,
    ls: localStorage.getItem('i18nextLng'),
    htmlLang: document.documentElement.lang,
    heroTitle: document.querySelector('.heroHeader p, .text-2xl')?.textContent?.trim()?.slice(0, 120) || null,
    asideText: aside ? aside.textContent.replace(/\\s+/g, ' ').slice(0, 200) : null,
  };
})()`;

async function main() {
  const target = await getTarget();
  const ws = await connect(target.webSocketDebuggerUrl);
  console.log('== target:', target.url);

  console.log('\n[1] hard reload to clean state (clear tokens)...');
  await evaluate(
    ws,
    `(() => {
      localStorage.removeItem('specai_access_token');
      localStorage.removeItem('specai_refresh_token');
      localStorage.setItem('i18nextLng', 'zh-CN');
      location.reload();
      return true;
    })()`
  );
  await sleep(6000);
  console.log('LOGIN PAGE after reload:', JSON.stringify(await evaluate(ws, loginSnapshot), null, 2));

  console.log('\n[2] select ja-JP on login page (real select event)...');
  await evaluate(
    ws,
    `(() => {
      const sel = document.getElementById('lang-select');
      if (!sel) return { error: 'no lang-select' };
      sel.value = 'ja-JP';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return { value: sel.value };
    })()`
  );
  await sleep(2500);
  console.log('LOGIN PAGE after ja-JP select:', JSON.stringify(await evaluate(ws, loginSnapshot), null, 2));

  console.log('\n[3] login...');
  await evaluate(
    ws,
    `(() => {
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
      set('username', 'dev_spec@spec.ai');
      set('password', 'spec123456');
      document.querySelector('.login-page__submit')?.click();
      return true;
    })()`
  );
  await sleep(6000);
  console.log('GUID after login:', JSON.stringify(await evaluate(ws, guidSnapshot), null, 2));

  console.log('\n[4] hard reload — expect language STILL ja-JP (fix B)...');
  await evaluate(ws, `(() => { location.reload(); return true; })()`);
  await sleep(6000);
  console.log('AFTER RELOAD:', JSON.stringify(await evaluate(ws, guidSnapshot), null, 2));

  console.log('\n[5] restore zh-CN via settings System tab...');
  await evaluate(ws, `(() => { location.hash = '#/settings/system'; return true; })()`);
  await sleep(2000);
  await evaluate(
    ws,
    `(() => {
      const sel = [...document.querySelectorAll('.arco-select')].find((s) => /日本語|ja-JP|简体中文/.test((s.textContent || '').trim()));
      if (!sel) return { error: 'no lang select' };
      sel.click();
      return true;
    })()`
  );
  await sleep(1000);
  await evaluate(
    ws,
    `(() => {
      const opt = [...document.querySelectorAll('.arco-select-option')].find((o) => (o.textContent || '').trim() === '简体中文');
      if (!opt) return { error: 'no 简体中文' };
      opt.click();
      return true;
    })()`
  );
  await sleep(2000);
  console.log('FINAL:', JSON.stringify(await evaluate(ws, `(() => ({ ls: localStorage.getItem('i18nextLng'), htmlLang: document.documentElement.lang }))()`), null, 2));

  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
