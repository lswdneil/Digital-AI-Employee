/**
 * Shared helpers for the Employee1 server entry point.
 *
 * Extracted from server.ts so the WebSocket module and the main server can
 * reuse the same process-global flags, error handling, and WebSocket close
 * codes without re-declaring them.
 */

/** WebSocket close code: authentication failure. */
export const WS_CLOSE_AUTH_FAILED = 4001;

// Employee #1 shares a few process-wide flags on globalThis (set by the
// Electron main process and consumed by the standalone/WebUI server). Typed
// here once so call sites avoid `globalThis as any`.
type Employee1Global = typeof globalThis & {
  __e1StartTime?: number;
  __e1Port?: number;
  __e1Initializing?: boolean;
  __e1InitPromise?: Promise<void>;
};

/** Typed accessor for process-wide Employee1 flags on globalThis. */
export function e1Global(): Employee1Global {
  return globalThis as Employee1Global;
}

/** Extract a safe error message from an unknown catch value. */
export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
