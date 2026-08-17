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

async function main() {
  const target = await getTarget();
  const ws = await connect(target.webSocketDebuggerUrl);
  console.log('== target:', target.url);

  const keys = [
    'channels.sider.title',
    'team.sider.title',
    'settings.phoneAccount',
    'settings.phoneConnect',
    'settings.extensionSkills',
    'multiAgent.title',
    'multiAgent.desc',
    'messages.export.file_nameLabel',
    'conversation.history.deleting',
    'settings.remoteAgent.auth_type',
    'settings.wecom.botId',
    'team.create.searchPlaceholder',
    'settings.addProvider',
    'conversation.workspace.pasteConfirm_file_',
  ];

  const res = await evaluate(
    ws,
    `(async () => {
      const m = await import(${JSON.stringify(I18N_URL)});
      const i18n = m.default;
      const out = { lang: i18n.language };
      for (const k of ${JSON.stringify(keys)}) {
        const v = i18n.t(k);
        // i18next returns the key itself when missing
        out[k] = v === k ? '<MISSING>' : v.slice(0, 50);
      }
      return out;
    })()`,
    true
  );
  console.log(JSON.stringify(res, null, 2));
  ws.close();
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
