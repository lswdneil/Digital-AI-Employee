#!/usr/bin/env bun
/**
 * Employee #1 WebUI — standalone web server with Pi SDK backend.
 * No external backend dependency. Employee #1 is the sole backend.
 *
 * Uses NodePlatformServices (no Electron required).
 */

// Must register platform services BEFORE any Employee #1 import
// that triggers @office-ai/platform bridge.
import { registerPlatformServices } from '../packages/desktop/src/common/platform';
import { NodePlatformServices } from '../packages/desktop/src/common/platform/NodePlatformServices';
registerPlatformServices(new NodePlatformServices());

import { startEmployee1Server } from '../packages/desktop/src/process/services/employee1/server';
import { Employee1AgentService } from '../packages/desktop/src/process/services/employee1/agent-service';
import { UserStore } from '../packages/desktop/src/process/services/employee1/auth';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const repoRoot = path.resolve(path.dirname(__filename), '..');

async function main() {
  // Determine static directory (built frontend)
  const staticDir = path.join(repoRoot, 'out', 'renderer');
  if (!fs.existsSync(path.join(staticDir, 'index.html'))) {
    console.error('Frontend not built. Run "bun run package" first.');
    console.error('Or use --no-build for dev mode (Vite dev server on port 5173).');
    process.exit(1);
  }

  // Initialize Employee #1 services
  const agentService = new Employee1AgentService();
  const userStore = new UserStore();

  // Start Employee #1 server with static file serving
  const server = await startEmployee1Server(agentService, userStore, { staticDir, port: 25809 });

  const webPort = server.port;
  console.log('Employee #1 WebUI started');
  console.log(`  Local  : http://localhost:${webPort}`);
  console.log(`  DevTools: http://localhost:${webPort}/devtools`);
  console.log('  Backend: Employee #1 (Pi SDK)');
  console.log('');
  console.log('Press Ctrl+C to stop.');

  // Handle shutdown
  const shutdown = async () => {
    await server.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch(err => {
  console.error('Failed to start Employee #1 WebUI:', err);
  process.exit(1);
});
