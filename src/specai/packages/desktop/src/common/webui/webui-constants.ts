/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * WebUI-domain constants: config file name, config store keys, default port.
 */

// ── WebUI config file ─────────────────────────────────────────────────

export const WEBUI_CONFIG_FILE = 'webui.config.json';

// ── Config store keys ─────────────────────────────────────────────────

export const DESKTOP_WEBUI_ENABLED_KEY = 'webui.desktop.enabled';
export const DESKTOP_WEBUI_ALLOW_REMOTE_KEY = 'webui.desktop.allowRemote';
export const DESKTOP_WEBUI_PORT_KEY = 'webui.desktop.port';

// ── Default WebUI port ────────────────────────────────────────────────

export const DEFAULT_WEBUI_PORT = process.env.NODE_ENV === 'production'
  ? 25808
  : process.env.SPECAI_MULTI_INSTANCE === '1'
    ? 25810
    : 25809;
