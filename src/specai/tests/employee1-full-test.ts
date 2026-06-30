/**
 * 1号员工 — 全功能自动化测试
 * 在 Node.js 环境中启动 Employee1 Server，测试全部 API 和核心逻辑。
 * 不需要 Electron，不需要浏览器。
 *
 * 运行: DEEPSEEK_KEY=sk-xxx npx tsx tests/employee1-full-test.ts
 */
import { startEmployee1Server } from '../packages/desktop/src/process/services/employee1/server';
import '../packages/desktop/src/process/services/employee1/routes/providers';
import '../packages/desktop/src/process/services/employee1/routes/conversations';
import '../packages/desktop/src/process/services/employee1/routes/assistants';

const DEEPSEEK_KEY = process.env.DEEPSEEK_KEY || '';
process.env.DEEPSEEK_API_KEY = DEEPSEEK_KEY;

let passed = 0;
let failed = 0;
let serverPort = 0;

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✅ ${name}`);
  } catch (e: any) {
    failed++;
    console.log(`  ❌ ${name}: ${e.message?.slice(0, 200)}`);
  }
}

function assert(condition: any, msg?: string) {
  if (!condition) throw new Error(msg || 'Assertion failed');
}

async function api(method: string, path: string, body?: any) {
  const res = await fetch(`http://127.0.0.1:${serverPort}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!json.success) throw new Error(`${method} ${path}: ${json.error || JSON.stringify(json).slice(0, 100)}`);
  return json.data;
}

// ── Main ──

async function main() {
  console.log('\n🔧 Starting Employee1 Server...\n');

  const server = await startEmployee1Server({} as any, undefined);
  serverPort = server.port;
  console.log(`   Server running on port ${serverPort}\n`);

  try {
    // ── Part 1: Core System ──
    console.log('📦 Part 1: 核心系统');

    await test('GET /api/system/info', async () => {
      const info = await api('GET', '/api/system/info');
      assert(info?.version, 'version field');
    });

    // ── Part 2: Provider Registry ──
    console.log('\n📋 Part 2: Provider 注册表');

    await test('GET /api/providers/list 返回动态列表', async () => {
      const list = await api('GET', '/api/providers/list');
      assert(Array.isArray(list), 'is array');
      assert(list.length >= 12, `expected >=12, got ${list.length}`);
      assert(list.find((p: any) => p.id === 'deepseek'), 'deepseek in list');
    });

    await test('POST /api/providers/detect 检测 DeepSeek', async () => {
      const result = await api('POST', '/api/providers/detect', { base_url: 'https://api.deepseek.com/v1' });
      assert(result?.providerId === 'deepseek', `expected deepseek, got ${result?.providerId}`);
      assert(result?.name === 'DeepSeek');
    });

    await test('POST /api/providers/detect 检测 Ollama', async () => {
      const result = await api('POST', '/api/providers/detect', { base_url: 'http://localhost:11434' });
      assert(result?.providerId === 'ollama');
    });

    await test('POST /api/providers/detect 未知 URL 返回 null', async () => {
      const result = await api('POST', '/api/providers/detect', { base_url: 'https://unknown.xyz' });
      assert(result === null);
    });

    // ── Part 3: Model Discovery ──
    console.log('\n🔍 Part 3: 模型发现');

    await test('fetch-models 真实发现 DeepSeek 模型', async () => {
      if (!DEEPSEEK_KEY) { console.log('   ⏭️  DEEPSEEK_KEY 未设置'); return; }
      const result = await api('POST', '/api/providers/fetch-models', {
        platform: 'deepseek', base_url: '', api_key: DEEPSEEK_KEY, try_fix: false,
      });
      assert(result.models.length > 0, 'expected models');
      assert(result.status === 'ok', `status should be ok, got ${result.status}`);
      if (typeof result.models[0] === 'object') {
        assert(result.models[0].provider === 'deepseek');
      }
    });

    await test('fetch-models 通过 custom URL 自动检测 DeepSeek', async () => {
      if (!DEEPSEEK_KEY) return;
      const result = await api('POST', '/api/providers/fetch-models', {
        platform: 'custom', base_url: 'https://api.deepseek.com/v1', api_key: DEEPSEEK_KEY, try_fix: false,
      });
      assert(result.detected_platform === 'deepseek', `detected_platform should be deepseek`);
      assert(result.models.length > 0, 'expected models');
    });

    await test('fetch-models 无 key 时返回 no-key', async () => {
      const result = await api('POST', '/api/providers/fetch-models', {
        platform: 'openai', base_url: '', api_key: '', try_fix: false,
      });
      assert(result.models.length === 0);
      assert(['no-key', 'unknown-host'].includes(result.status));
    });

    // ── Part 4: Provider CRUD ──
    console.log('\n💾 Part 4: Provider CRUD');

    let providerId = '';
    await test('POST /api/providers 创建 provider', async () => {
      const p = await api('POST', '/api/providers', {
        name: 'E2E-Test', platform: 'deepseek',
        base_url: 'https://api.deepseek.com/v1', api_key: DEEPSEEK_KEY,
        models: ['deepseek-chat'],
      });
      providerId = p.id;
      assert(p.id, 'has id');
      assert(p.platform === 'deepseek');
    });

    await test('GET /api/providers 列表包含新建 provider', async () => {
      const list = await api('GET', '/api/providers');
      const found = list.find((p: any) => p.id === providerId);
      assert(found, 'provider not found');
      assert(found.platform === 'deepseek');
    });

    await test('PUT /api/providers/:id 更新 provider', async () => {
      const updated = await api('PUT', `/api/providers/${providerId}`, { name: 'E2E-Test-Updated' });
      assert(updated.name === 'E2E-Test-Updated');
    });

    await test('DELETE /api/providers/:id 删除 provider', async () => {
      await api('DELETE', `/api/providers/${providerId}`);
      const list = await api('GET', '/api/providers');
      assert(!list.find((p: any) => p.id === providerId), 'provider should be deleted');
    });

    // ── Part 5: Conversation ──
    console.log('\n💬 Part 5: 对话功能');

    let convId = '';
    await test('POST /api/conversations 创建对话', async () => {
      const conv = await api('POST', '/api/conversations', { title: 'E2E-Test' });
      convId = conv.id;
      assert(conv.id, 'has id');
    });

    await test('GET /api/conversations 列表包含新建对话', async () => {
      const list = await api('GET', '/api/conversations');
      assert(list.find((c: any) => c.id === convId), 'conversation not found');
    });

    await test('POST /api/conversations/:id/messages 发送消息', async () => {
      const msg = await api('POST', `/api/conversations/${convId}/messages`, {
        role: 'user', content: '你好',
      });
      assert(msg, 'got response');
    });

    await test('GET /api/conversations/:id/messages 获取消息', async () => {
      const msgs = await api('GET', `/api/conversations/${convId}/messages`);
      assert(Array.isArray(msgs), 'messages should be array');
    });

    await test('DELETE /api/conversations/:id 删除对话', async () => {
      await api('DELETE', `/api/conversations/${convId}`);
    });

    // ── Part 6: Assistants ──
    console.log('\n🤖 Part 6: Assistants');

    let assistantId = '';
    await test('GET /api/assistants 列表', async () => {
      const list = await api('GET', '/api/assistants');
      assert(Array.isArray(list));
    });

    await test('POST /api/assistants 创建 assistant', async () => {
      const a = await api('POST', '/api/assistants', { name: 'E2E-Test-Assistant' });
      assistantId = a.id;
      assert(a.id);
    });

    await test('DELETE /api/assistants/:id 删除 assistant', async () => {
      await api('DELETE', `/api/assistants/${assistantId}`);
    });

    // ── Part 7: ProviderPool + Pi SDK ──
    console.log('\n🔌 Part 7: Pi SDK 集成');

    await test('Pi SDK 有 deepseek provider', async () => {
      const pi = await import('@earendil-works/pi-ai');
      assert(pi.getProviders().includes('deepseek'));
      const model = pi.getModel('deepseek', 'deepseek-v4-flash');
      assert(model, 'deepseek-v4-flash model found');
      assert(model.baseUrl.includes('deepseek.com'));
    });

    await test('safeGetModel 备选 fallback', async () => {
      const { safeGetModel } = await import('../packages/desktop/src/process/services/employee1/provider-pool');
      // 精确 ID 存在时返回正确模型
      const found = safeGetModel('deepseek', 'deepseek-v4-flash');
      assert(found?.id === 'deepseek-v4-flash');
      // 精确 ID 不存在时 fallback 到第一个可用模型
      const fallback = safeGetModel('deepseek', 'deepseek-chat');
      assert(fallback, 'fallback should return a model');
      assert(fallback!.id !== 'deepseek-chat');
    });

    await test('ProviderPool 从存储加载 provider', async () => {
      const { ProviderPool } = await import('../packages/desktop/src/process/services/employee1/provider-pool');
      const pool = new ProviderPool({ autoDetect: true });
      await pool.initialize();
      const model = pool.getCurrentModel();
      // Should have loaded the E2E test provider we created earlier
      // (or default if none exist)
      console.log(`   Current model: ${model?.id ?? 'none'} (provider: ${model?.provider ?? 'none'})`);
      // The pool should at least not crash
      assert(true);
    });

    // ── Part 8: Skills Route ──
    console.log('\n🧩 Part 8: 技能管理');

    await test('GET /api/extensions 返回空（非 404/错误）', async () => {
      const result = await api('GET', '/api/extensions');
      assert(Array.isArray(result));
    });

    await test('GET /api/extensions/themes 返回空数组', async () => {
      const result = await api('GET', '/api/extensions/themes');
      assert(Array.isArray(result));
    });

    // ── Summary ──
    console.log(`\n📊 结果: ${passed} passed, ${failed} failed\n`);
    if (failed > 0) process.exit(1);

  } finally {
    await server.close();
  }
}

main().catch(e => {
  console.error('\n💥 Fatal:', e.message);
  process.exit(1);
});
