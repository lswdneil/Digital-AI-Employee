/**
 * 端到端验证脚本 — DeepSeek + Employee1 Server
 * 
 * 启动服务器 → 测试所有 API 端点 → WebSocket prompt → 验证 LLM 响应
 * 
 * 使用前先启动 dev server:
 *   cd src/specai && npm run dev
 * 
 * 或者单独启动 employee1 server (需要先 build):
 *   node packages/desktop/out/main/index.js
 * 
 * 运行:
 *   set DEEPSEEK_KEY=sk-xxx && node tests/e2e-verify.mjs
 */

const DEEPSEEK_KEY = process.env.DEEPSEEK_KEY || 'sk-6a33f077c29a4b4293f7a23363f752b9';
const BASE_URL = 'http://127.0.0.1:13400';
const WS_URL = 'ws://127.0.0.1:13400/ws';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✅ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ❌ ${name}: ${e.message}`);
  }
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg || 'Assertion failed');
}

// ── HTTP tests ──────────────────────────────────────────────────────

async function httpPost(path, body) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.success) throw new Error(`${path} failed: ${json.error || JSON.stringify(json)}`);
  return json.data;
}

async function httpGet(path) {
  const res = await fetch(`${BASE_URL}${path}`);
  const json = await res.json();
  if (!json.success) throw new Error(`${path} failed: ${json.error || JSON.stringify(json)}`);
  return json.data;
}

// ── WebSocket tests ─────────────────────────────────────────────────

function wsPrompt(message, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('WebSocket timeout'));
    }, timeoutMs);

    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: 'prompt',
        id: 'test-001',
        payload: { message },
      }));
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      console.log(`    [WS] type=${msg.type} id=${msg.id}`);
      if (msg.type === 'ack') {
        // processing started
      } else if (msg.type === 'error') {
        clearTimeout(timer);
        ws.close();
        reject(new Error(msg.payload?.error || 'WS error'));
      } else if (msg.type === 'content_block_delta' || msg.type === 'message_delta') {
        // streaming response — print first few chars
        const text = msg.payload?.delta?.text || msg.payload?.content?.text || '';
        if (text) process.stdout.write(text.slice(0, 50));
      } else if (msg.type === 'message_stop') {
        clearTimeout(timer);
        ws.close();
        resolve(msg);
      }
    };

    ws.onerror = (e) => {
      clearTimeout(timer);
      reject(new Error('WebSocket error'));
    };
  });
}

// ── Main test sequence ──────────────────────────────────────────────

async function main() {
  console.log(`\n🔍 Employee1 E2E Verification (DeepSeek)\n`);
  console.log(`Target: ${BASE_URL}`);
  console.log(`Key: ${DEEPSEEK_KEY.slice(0, 10)}...\n`);

  // 1. Server health
  await test('Server is reachable', async () => {
    const res = await fetch(`${BASE_URL}/api/system/info`);
    assert(res.ok);
  });

  // 2. Provider list (dynamic, not hardcoded)
  await test('GET /api/providers/list returns providers', async () => {
    const list = await httpGet('/api/providers/list');
    assert(Array.isArray(list), 'list is array');
    assert(list.length >= 12, `expected >=12 providers, got ${list.length}`);
    const deepseek = list.find(p => p.id === 'deepseek');
    assert(deepseek, 'deepseek in list');
    assert(deepseek.baseUrl === 'https://api.deepseek.com/v1', 'deepseek baseUrl');
  });

  // 3. Provider detection
  await test('POST /api/providers/detect detects DeepSeek', async () => {
    const detected = await httpPost('/api/providers/detect', {
      base_url: 'https://api.deepseek.com/v1',
    });
    assert(detected && detected.providerId === 'deepseek', `expected deepseek, got ${JSON.stringify(detected)}`);
    assert(detected.name === 'DeepSeek', `expected DeepSeek, got ${detected.name}`);
  });

  // 4. Model discovery (real API call)
  await test('POST /api/providers/fetch-models discovers real models', async () => {
    const result = await httpPost('/api/providers/fetch-models', {
      platform: 'deepseek',
      base_url: '',
      api_key: DEEPSEEK_KEY,
      try_fix: false,
    });
    console.log(`    Models found: ${result.models.length}`);
    assert(result.models.length > 0, 'expected at least 1 model');
    // Check structured format with provider info
    const first = result.models[0];
    if (typeof first === 'object') {
      assert(first.provider === 'deepseek', `expected provider deepseek, got ${first.provider}`);
    }
  });

  // 5. Model discovery via custom URL with auto-detection
  await test('POST /api/providers/fetch-models with custom URL detects DeepSeek', async () => {
    const result = await httpPost('/api/providers/fetch-models', {
      platform: 'custom',
      base_url: 'https://api.deepseek.com/v1',
      api_key: DEEPSEEK_KEY,
      try_fix: false,
    });
    assert(result.detected_platform === 'deepseek',
      `expected detected_platform deepseek, got ${result.detected_platform}`);
    assert(result.models.length > 0, 'expected models');
  });

  // 6. Add provider via API
  let providerId;
  await test('POST /api/providers creates provider', async () => {
    const provider = await httpPost('/api/providers', {
      name: 'DeepSeek',
      platform: 'deepseek',
      base_url: 'https://api.deepseek.com/v1',
      api_key: DEEPSEEK_KEY,
      models: ['deepseek-chat'],
    });
    providerId = provider.id;
    assert(providerId, 'provider has id');
  });

  // 7. Verify provider was saved
  await test('GET /api/providers returns saved provider', async () => {
    const list = await httpGet('/api/providers');
    const saved = list.find(p => p.id === providerId);
    assert(saved, 'provider found');
    assert(saved.platform === 'deepseek', `expected deepseek, got ${saved.platform}`);
  });

  // 8. Fetch models for specific provider
  await test('POST /api/providers/:id/models discovers models', async () => {
    const result = await httpPost(`/api/providers/${providerId}/models`, {
      try_fix: false,
    });
    assert(result.models.length > 0, 'expected models');
  });

  // 9. WebSocket: send prompt, expect response (REAL LLM CALL)
  await test('WebSocket prompt gets LLM response', async () => {
    console.log('\n    Sending: "你好，请用一句话自我介绍"');
    const result = await wsPrompt('你好，请用一句话自我介绍');
    console.log('\n    ✅ LLM responded');
  });

  // 10. Cleanup: delete test provider
  await test('DELETE /api/providers/:id removes provider', async () => {
    if (providerId) {
      const res = await fetch(`${BASE_URL}/api/providers/${providerId}`, { method: 'DELETE' });
      assert(res.ok);
    }
  });

  // ── Summary ──
  console.log(`\n📊 Results: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    console.log('❌ Some tests failed!');
    process.exit(1);
  } else {
    console.log('✅ ALL TESTS PASSED');
  }
}

main().catch((e) => {
  console.error('\n💥 Fatal:', e.message);
  process.exit(1);
});
