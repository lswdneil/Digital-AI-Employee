/* Verify bluetooth scan names are readable after encoding fix. */
const http = require('http');
const WebSocket = require('ws');

function getTarget() {
  return new Promise((resolve, reject) => {
    http
      .get('http://127.0.0.1:9230/json', (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve(JSON.parse(data).find((t) => t.type === 'page')));
      })
      .on('error', reject);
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

async function main() {
  const target = await getTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));

  // Directly invoke the main-process bluetooth scan through the page's ipcBridge module
  const res = await send(ws, 'Runtime.evaluate', {
    expression: `(async () => {
      const mod = await import('/@fs/C:/Users/wd_al/Downloads/deepseek-harness-workspace/download/opc-employee-1-v3-fork/src/specai/packages/desktop/src/common/adapter/ipcBridge.ts');
      const results = await mod.ipcBridge.hardware.scanBluetooth.invoke();
      return { count: results.length, sample: results.slice(0, 8).map((r) => r.name), types: results.slice(0, 3).map((r) => r.type) };
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  console.log(JSON.stringify(res?.result?.value ?? res, null, 2));
  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
