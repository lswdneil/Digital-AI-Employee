/**
 * Backend binary resolution (compatibility shim).
 *
 * With Employee #1 running in-process, no external backend binary is needed.
 * This stub keeps the import chain working for the legacy external-backend
 * startup path which is skipped when Employee1 mode is active.
 */

import * as path from 'path';

/**
 * Resolve the external backend binary path (legacy).
 * Returns an empty string since Employee #1 runs in-process.
 * The caller (BackendLifecycleManager) gracefully handles an empty path.
 */
export function resolveBinaryPath(): string {
  return '';
}
