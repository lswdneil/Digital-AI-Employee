import type { WebHostOptions, WebHostHandle } from './types.js';

export type { AppMetadata, WebHostOptions, WebHostHandle } from './types.js';
export { startStaticServer, stopStaticServer } from './static-server.js';
export type { StaticServerOptions, StaticServerHandle } from './static-server.js';

/**
 * Start WebHost (main entry point).
 *
 * Requires an already-running Employee #1 backend (`useExistingBackend`); the
 * external-backend launcher was removed. web-host itself holds no persistent
 * configuration — callers (Electron main process, `employee1-webui`) are
 * responsible for resolving port / allowRemote from their own source of truth.
 */
export async function startWebHost(opts: WebHostOptions): Promise<WebHostHandle> {
  const { startStaticServer } = await import('./static-server.js');
  const backendPort = opts.backend.port;

  const staticHandle = await startStaticServer({
    staticDir: opts.staticDir,
    backendPort,
    port: opts.port,
    allowRemote: opts.allowRemote ?? false,
  });

  return {
    port: staticHandle.port,
    backendPort,
    url: staticHandle.url,
    localUrl: staticHandle.localUrl,
    networkUrl: staticHandle.networkUrl,
    lanIP: staticHandle.lanIP,
    async stop() {
      await staticHandle.stop();
    },
  };
}
