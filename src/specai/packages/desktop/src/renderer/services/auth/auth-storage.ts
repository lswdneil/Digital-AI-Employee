/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Token storage helpers for the renderer.
 *
 * Re-exports the shared implementation from @/common/auth/auth-storage,
 * which persists tokens via Electron safeStorage on desktop (OS-level
 * encryption) with a localStorage fallback for WebUI. Kept as a thin module
 * so existing renderer imports (SpeechToTextService, FileService) stay
 * unchanged.
 */

export {
  storeTokens,
  clearStoredTokens,
  getStoredAccessToken,
  getStoredRefreshToken,
  clearAuthCache,
} from '@/common/auth/auth-storage';
