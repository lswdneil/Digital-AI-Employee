/* Verify hardware scan IPC + UI scan flow. */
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

  console.log('\n[1] navigate to /hardware and open add modal...');
  await evaluate(ws, `(() => { location.hash = '#/hardware'; return true; })()`);
  await sleep(2500);
  await evaluate(
    ws,
    `(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /添加设备|Add Device|デバイスを追加|기기 추가/.test((b.textContent || '').trim()));
      if (btn) btn.click();
      return !!btn;
    })()`
  );
  await sleep(1200);

  console.log('\n[2] test scanBluetooth via UI scan button...');
  await evaluate(
    ws,
    `(() => {
      const modal = document.querySelector('.arco-modal');
      const scan = Array.from(modal.querySelectorAll('button')).find((b) => /扫描|Scan|スキャン|스캔/.test((b.textContent || '').trim()));
      if (scan) scan.click();
      return !!scan;
    })()`
  );
  await sleep(4000);
  const afterBt = await evaluate(
    ws,
    `(() => {
      const modal = document.querySelector('.arco-modal');
      const hint = modal ? modal.querySelector('[class*="scanHint"]')?.textContent || null : null;
      const results = modal ? Array.from(modal.querySelectorAll('[class*="scanItem"]')).map((i) => (i.textContent || '').trim().slice(0, 60)) : [];
      return { hint, resultCount: results.length, sample: results.slice(0, 4) };
    })()`
  );
  console.log('after bluetooth scan:', JSON.stringify(afterBt, null, 2));

  console.log('\n[3] switch to WiFi and scan...');
  await evaluate(
    ws,
    `(() => {
      const modal = document.querySelector('.arco-modal');
      const wifi = Array.from(modal.querySelectorAll('label, .arco-radio')).find((l) => /WiFi/.test((l.textContent || '').trim()));
      if (wifi) wifi.click();
      const scan = Array.from(modal.querySelectorAll('button')).find((b) => /扫描|Scan|スキャン|스캔/.test((b.textContent || '').trim()));
      if (scan) scan.click();
      return true;
    })()`
  );
  await sleep(4000);
  const afterWifi = await evaluate(
    ws,
    `(() => {
      const modal = document.querySelector('.arco-modal');
      const hint = modal ? modal.querySelector('[class*="scanHint"]')?.textContent || null : null;
      const results = modal ? Array.from(modal.querySelectorAll('[class*="scanItem"]')).map((i) => (i.textContent || '').trim().slice(0, 60)) : [];
      return { hint, resultCount: results.length, sample: results.slice(0, 5) };
    })()`
  );
  console.log('after wifi scan:', JSON.stringify(afterWifi, null, 2));

  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
