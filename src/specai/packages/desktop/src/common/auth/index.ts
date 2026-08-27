/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Auth barrel module.
 *
 * Organised by concern:
 *   - auth-types       → user identity, JWT tokens, login/logout/refresh
 *   - auth-constants   → API endpoints, localStorage keys
 *   - auth-storage     → token persistence helpers
 *   - auth-http        → HTTP fetch, JWT refresh, user fetching
 *   - platformAuthType → platform-to-AuthType inference
 *
 * WebUI types/constants moved to @/common/webui.
 */

export type {
  AuthStatus,
  AuthUser,
  LoginParams,
  LoginResult,
  LoginErrorCode,
  JwtTokens,
  RefreshTokenResult,
  AuthStatusResponse,
} from './auth-types';

export {
  AUTH_USER_ENDPOINT,
  AUTH_LOGIN_ENDPOINT,
  AUTH_LOGOUT_ENDPOINT,
  AUTH_REFRESH_ENDPOINT,
  AUTH_SETUP_ENDPOINT,
  AUTH_STATUS_ENDPOINT,
  ACCESS_TOKEN_KEY,
  REFRESH_TOKEN_KEY,
} from './auth-constants';

export {
  getAuthTypeFromPlatform,
  getProviderAuthType,
} from './platformAuthType';

export {
  storeTokens,
  clearStoredTokens,
  getStoredAccessToken,
  getStoredRefreshToken,
  clearAuthCache,
} from './auth-storage';

export {
  HttpError,
  authFetch,
  attemptTokenRefresh,
  fetchCurrentUser,
  fetchAuthStatus,
  setupFirstUser,
  createOnlineSession,
  adminLogin,
} from './auth-http';
