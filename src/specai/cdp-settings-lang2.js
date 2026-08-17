/* Real-UI E2E: settings page -> System tab -> LanguageSwitcher -> ja-JP. */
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

  console.log('\n[1] navigate to System settings tab...');
  await evaluate(
    ws,
    `(() => {
      const items = [...document.querySelectorAll('.settings-sider [class*="cursor-pointer"], .settings-sider__item')];
      const sys = items.find((el) => (el.textContent || '').trim() === '系统' || (el.textContent || '').includes('系统'));
      if (!sys) return { error: 'no 系统 item', items: items.map((i) => (i.textContent || '').trim()).slice(0, 20) };
      sys.click();
      return { clicked: true };
    })()`
  );
  await sleep(1500);

  const state = await evaluate(
    ws,
    `(() => {
      const selects = [...document.querySelectorAll('.arco-select')].map((s) => ({
        cls: (s.className || '').toString().slice(0, 70),
        txt: (s.textContent || '').trim().slice(0, 40),
      }));
      const labels = [...document.querySelectorAll('label, .arco-form-label, [class*="label"]')]
        .map((l) => (l.textContent || '').trim())
        .filter((t) => t && t.length < 30)
        .slice(0, 20);
      return { url: location.href, selects, labels };
    })()`
  );
  console.log(JSON.stringify(state, null, 2));

  console.log('\n[2] open language select...');
  await evaluate(
    ws,
    `(() => {
      const sel = [...document.querySelectorAll('.arco-select')].find((s) =>
        /zh-CN|en-US|ja-JP|日本語|English|简体中文/i.test((s.textContent || '').trim())
      );
      if (!sel) return { error: 'no lang select' };
      sel.click();
      return { clicked: true };
    })()`
  );
  await sleep(1200);

  const opts = await evaluate(
    ws,
    `(() => [...document.querySelectorAll('.arco-select-option')].map((o) => (o.textContent || '').trim().slice(0, 30)))()`
  );
  console.log('options:', JSON.stringify(opts, null, 2));

  console.log('\n[3] click 日本語...');
  await evaluate(
    ws,
    `(() => {
      const opt = [...document.querySelectorAll('.arco-select-option')].find((o) => (o.textContent || '').trim() === '日本語');
      if (!opt) return { error: 'no 日本語' };
      opt.click();
      return { clicked: true };
    })()`
  );
  await sleep(2500);

  const after = await evaluate(
    ws,
    `(() => {
      const selects = [...document.querySelectorAll('.arco-select')].map((s) => (s.textContent || '').trim().slice(0, 40));
      return {
        ls: localStorage.getItem('i18nextLng'),
        htmlLang: document.documentElement.lang,
        selects,
        settingsBody: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 350),
      };
    })()`
  );
  console.log('\n[4] AFTER ja-JP switch:');
  console.log(JSON.stringify(after, null, 2));

  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
