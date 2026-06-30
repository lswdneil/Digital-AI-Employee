/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * WebUI barrel module.
 *
 * WebUI is a server-hosting concern (static server + backend lifecycle).
 * Separated from auth to keep the two domains decoupled.
 */

export type {
  WebUIUserConfig,
  DesktopWebUIHandle,
  DesktopWebUIStatus,
} from './webui-types';

export {
  WEBUI_CONFIG_FILE,
  DESKTOP_WEBUI_ENABLED_KEY,
  DESKTOP_WEBUI_ALLOW_REMOTE_KEY,
  DESKTOP_WEBUI_PORT_KEY,
  DEFAULT_WEBUI_PORT,
} from './webui-constants';
