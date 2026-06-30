/**
 * Standalone Employee1 server starter for testing.
 * Starts just the HTTP+WS server without Electron.
 * Run: node tests/start-test-server.mjs
 */
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

// Set env vars for Pi SDK
process.env.DEEPSEEK_API_KEY = process.env.DEEPSEEK_KEY || 'sk-6a33f077c29a4b4293f7a23363f752b9';

async function main() {
  // Need to import the TypeScript module - use the built JS or tsx
  console.log('Starting Employee1 test server...');
  
  const { startEmployee1Server } = await import(
    '../packages/desktop/src/process/services/employee1/server.ts'
  );
  
  const server = await startEmployee1Server({} as any, undefined);
  console.log(`Server started on port ${server.port}`);
  
  // Keep running
  process.on('SIGINT', async () => {
    await server.close();
    process.exit(0);
  });
}

main().catch(e => {
  console.error('Failed:', e);
  process.exit(1);
});
