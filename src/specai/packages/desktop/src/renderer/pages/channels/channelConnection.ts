/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Channel connection-state helpers (renderer).
 *
 * WeChat has no ChannelPlugin — its connection is tracked via local state.
 * Other platforms (Lark/WeCom) expose a plugin whose `connected` reflects
 * whether the plugin is actually RUNNING. `enabled` is NOT a connection
 * signal: a plugin can be enabled while `start()` bailed early (missing
 * credentials) — treating it as connected shows the chat UI for a channel
 * that is really disconnected (the same fake-connection bug fixed for
 * WeChat, where accountExists alone was wrongly treated as connected).
 */

import type { IChannelPluginStatus } from '@/common/types/channel/channel';

/**
 * Whether a non-WeChat channel is truly connected.
 * Only a RUNNING plugin counts — enabled-without-running is disconnected.
 */
export function isPluginChannelConnected(plugin: IChannelPluginStatus | undefined): boolean {
  return plugin?.connected === true;
}

/**
 * Whether a WeChat channel is connected, based on the locally tracked
 * monitor state (diag.running) — account existence alone is not enough.
 */
export function isWeixinConnected(connectedLocally: boolean): boolean {
  return connectedLocally === true;
}
