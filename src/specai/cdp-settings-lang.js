/* Real-UI E2E via Settings modal LanguageSwitcher (Arco Select). */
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

  console.log('\n[1] open Settings modal (click aside 设置)...');
  await evaluate(
    ws,
    `(() => {
      const items = [...document.querySelectorAll('aside [class*="cursor-pointer"]')];
      const target = items.find((el) => (el.textContent || '').includes('设置'));
      if (!target) return { error: 'no 设置 item' };
      target.click();
      return { clicked: true };
    })()`
  );
  await sleep(1500);

  const modalState = await evaluate(
    ws,
    `(() => {
      const modal = document.querySelector('.arco-modal');
      if (!modal) return { modal: false };
      const selects = [...modal.querySelectorAll('.arco-select')].map((s) => ({
        cls: (s.className || '').toString().slice(0, 60),
        text: (s.textContent || '').trim().slice(0, 40),
      }));
      return {
        modal: true,
        title: modal.querySelector('.arco-modal-title')?.textContent?.trim() || null,
        selects,
        bodySnippet: modal.textContent.replace(/\\s+/g, ' ').slice(0, 300),
      };
    })()`
  );
  console.log(JSON.stringify(modalState, null, 2));

  console.log('\n[2] click the language select...');
  await evaluate(
    ws,
    `(() => {
      const modal = document.querySelector('.arco-modal');
      if (!modal) return { error: 'no modal' };
      const select = [...modal.querySelectorAll('.arco-select')].find((s) =>
        /zh-CN|en-US|ja-JP|日本語|简体中文|English/i.test((s.textContent || '').trim())
      );
      if (!select) return { error: 'no lang select', all: modal.textContent.slice(0, 200) };
      select.click();
      return { clicked: true };
    })()`
  );
  await sleep(1200);

  const options = await evaluate(
    ws,
    `(() => {
      const opts = [...document.querySelectorAll('.arco-select-option')].map((o) => ({
        text: (o.textContent || '').trim().slice(0, 30),
        cls: (o.className || '').toString().slice(0, 60),
      }));
      return { count: opts.length, opts: opts.slice(0, 12) };
    })()`
  );
  console.log(JSON.stringify(options, null, 2));

  console.log('\n[3] click 日本語 option...');
  await evaluate(
    ws,
    `(() => {
      const opt = [...document.querySelectorAll('.arco-select-option')].find(
        (o) => (o.textContent || '').trim() === '日本語'
      );
      if (!opt) return { error: 'no 日本語 option' };
      opt.click();
      return { clicked: true };
    })()`
  );
  await sleep(2500);

  console.log('\n[4] AFTER switching to ja-JP:');
  const after = await evaluate(
    ws,
    `(() => {
      const modal = document.querySelector('.arco-modal');
      const hero = document.querySelector('.heroHeader p, .text-2xl')?.textContent?.trim() || '';
      return {
        ls: localStorage.getItem('i18nextLng'),
        htmlLang: document.documentElement.lang,
        modalTitle: modal?.querySelector('.arco-modal-title')?.textContent?.trim() || null,
        modalBodySnippet: modal ? modal.textContent.replace(/\\s+/g, ' ').slice(0, 250) : null,
        selectText: modal ? [...modal.querySelectorAll('.arco-select')].map((s) => (s.textContent || '').trim().slice(0, 30)) : null,
        heroTitle: hero.slice(0, 120),
        buttons: Array.from(document.querySelectorAll('button')).map((b) => b.textContent.trim()).filter(Boolean).slice(0, 8),
      };
    })()`
  );
  console.log(JSON.stringify(after, null, 2));

  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
