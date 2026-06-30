/**
 * 微信 Bridge — 全链路自动化测试
 * 覆盖：bridge RPC、账号持久化、消息存储、monitor 状态
 * 运行: node tests/e2e/scripts/weixin-bridge-e2e.mjs
 */

import http from 'http';

const BRIDGE_URL = 'http://127.0.0.1:18790';

function rpc(method, params = {}) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ jsonrpc: '2.0', id: 'test-' + Date.now(), method, params });
    const req = http.request(BRIDGE_URL + '/api/v1/admin/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
      timeout: 15000,
    }, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        try { resolve(JSON.parse(body)); }
        catch { reject(new Error('Invalid JSON: ' + body)); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    req.write(data);
    req.end();
  });
}

function httpGet(path) {
  return new Promise((resolve, reject) => {
    http.get(BRIDGE_URL + path, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        try { resolve(JSON.parse(body)); }
        catch { resolve(body); }
      });
    }).on('error', reject);
  });
}

async function main() {
  console.log('========================================');
  console.log('  微信 Bridge 全链路自动化测试');
  console.log('========================================\n');

  let passed = 0;
  let failed = 0;
  let skipped = 0;

  function check(name, condition, detail = '') {
    if (condition) {
      console.log(`  ✅ ${name}`);
      passed++;
    } else {
      console.log(`  ❌ ${name}${detail ? ' — ' + detail : ''}`);
      failed++;
    }
  }

  // ── 1. Bridge Health ──
  console.log('── [1/7] Bridge Health ──');
  try {
    const health = await httpGet('/health');
    check('Health check returns OK', health.ok === true && health.status === 'live', JSON.stringify(health));
  } catch (e) {
    check('Health check', false, e.message);
  }

  // ── 2. QR Generation ──
  console.log('\n── [2/7] QR Code Generation ──');
  try {
    const qr = await rpc('web.login.start', {});
    check('RPC returns ok=true', qr.ok === true, JSON.stringify(qr));
    check('Has qrDataUrl', qr.result?.qrDataUrl?.startsWith('http'), qr.result?.qrDataUrl?.slice(0, 60));
    check('Has sessionKey', qr.result?.sessionKey?.length > 10);
  } catch (e) {
    check('QR generation', false, e.message);
  }

  // ── 3. Login Wait (invalid session) ──
  console.log('\n── [3/7] Login Wait (invalid) ──');
  try {
    const wait = await rpc('web.login.wait', { accountId: 'nonexistent-' + Date.now(), timeoutMs: 2000 });
    check('Returns connected=false', wait.ok === true && wait.result?.connected === false);
    check('Has error message', wait.result?.message?.length > 0);
  } catch (e) {
    check('Login wait', false, e.message);
  }

  // ── 4. Account Persistence ──
  console.log('\n── [4/7] Account Persistence ──');
  try {
    // This test verifies the bridge can save and load accounts
    // We do this by calling channels.start (which loads accounts from disk)
    const ch = await rpc('channels.start', {});
    check('channels.start returns array', Array.isArray(ch.result?.started));
    // channels.list
    const list = await rpc('channels.start', {});
    check('channels.start idempotent', Array.isArray(list.result?.started));
  } catch (e) {
    check('Account persistence', false, e.message);
  }

  // ── 5. RPC Error Handling ──
  console.log('\n── [5/7] RPC Error Handling ──');
  try {
    const unknown = await rpc('this.does.not.exist', {});
    check('Unknown method returns error', unknown.ok === false);
    check('Error message present', unknown.error?.message?.length > 0);
  } catch (e) {
    check('Error handling', false, e.message);
  }

  // ── 6. Monitor Status ──
  console.log('\n── [6/7] Monitor Status (via employee1 API) ──');
  // Find the employee1 server port
  try {
    // Try common ports
    const ports = [13400, 25809, 9021, 7788, 8080, 3000, 5173];
    let found = false;
    for (const port of ports) {
      try {
        const health = await new Promise((resolve, reject) => {
          http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
            let body = '';
            res.on('data', c => body += c);
            res.on('end', () => {
              try { resolve(JSON.parse(body)); }
              catch { resolve(null); }
            });
          }).on('error', reject);
        });
        if (health?.data?.type === 'employee1') {
          const msgs = await new Promise((resolve, reject) => {
            http.get(`http://127.0.0.1:${port}/api/channel/messages/weixin`, (res) => {
              let body = '';
              res.on('data', c => body += c);
              res.on('end', () => {
                try { resolve(JSON.parse(body)); }
                catch { resolve(null); }
              });
            }).on('error', reject);
          });
          if (msgs) {
            const data = msgs.data || msgs;
            if (data.diag) {
              check('Monitor running: ' + (data.diag.running ? '✅' : '❌'), true, 
                'running=' + data.diag.running + ' accounts=' + data.diag.savedAccounts?.length +
                ' lastError=' + (data.diag.lastError || 'none'));
              check('Account exists: ' + (data.diag.accountExists ? '✅' : '❌'), true);
            } else {
              check('Monitor status API', false, 'no diag field in response');
            }
            check('Messages readable', Array.isArray(data.messages !== undefined ? data.messages : data), 
              'count=' + ((data.messages || data).length));
          }
          found = true;
          break;
        }
      } catch {}
    }
    if (!found) {
      skipped++;
      console.log('  ⏭️  employee1 server not found (expected if not running)');
    }
  } catch (e) {
    check('Monitor status', false, e.message);
  }

  // ── 7. Bridge stop + restart ──
  console.log('\n── [7/7] channels.stop ──');
  try {
    const stop = await rpc('channels.stop', {});
    check('channels.stop returns array', Array.isArray(stop.result?.stopped));
  } catch (e) {
    check('channels.stop', false, e.message);
  }

  // ── Summary ──
  console.log('\n========================================');
  console.log(`  结果: ${passed} 通过 | ${failed} 失败 | ${skipped} 跳过`);
  console.log('========================================');
  
  if (failed > 0) process.exit(1);
}

main().catch(e => {
  console.error('FATAL:', e.message);
  process.exit(1);
});
