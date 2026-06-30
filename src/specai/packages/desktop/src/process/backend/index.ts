/**
 * Backend binary resolution (aioncore compatibility shim).
 *
 * With Employee #1 replacing aioncore, the binary resolver is no longer
 * needed at runtime. This stub keeps the import chain working for the
 * aioncore startup path which is skipped when Employee1 mode is active.
 */

import * as path from 'path';

/**
 * Resolve the aioncore binary path (legacy).
 * Returns an empty string since aioncore is replaced by Employee #1.
 * The caller (BackendLifecycleManager) gracefully handles an empty path.
 */
export function resolveBinaryPath(): string {
  return '';
}
