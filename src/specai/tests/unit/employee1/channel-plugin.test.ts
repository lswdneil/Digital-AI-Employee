/**
 * Employee1 ChannelPlugin — Unit Tests
 *
 * Tests the ChannelManager with mock plugins. Pure logic, no external deps.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

import type { ChannelPlugin, ChannelMessage } from '@process/services/employee1/channels/channel-plugin';
import { ChannelManager } from '@process/services/employee1/channels/channel-plugin';

function makeMockPlugin(id: string, platform: string): ChannelPlugin {
  let running = false;
  return {
    id,
    name: `Plugin-${id}`,
    platform,
    initialize: vi.fn(async () => {}),
    start: vi.fn(async () => { running = true; }),
    stop: vi.fn(async () => { running = false; }),
    send: vi.fn(async (_chatId: string, _text: string) => {}),
    isRunning: vi.fn(() => running),
  };
}

describe('ChannelManager', () => {
  let manager: ChannelManager;

  beforeEach(() => {
    manager = new ChannelManager();
  });

  it('register and getPlugin returns the plugin', () => {
    const plugin = makeMockPlugin('tg', 'telegram');
    manager.register(plugin);
    expect(manager.getPlugin('tg')).toBe(plugin);
  });

  it('getPlugin returns undefined for unknown id', () => {
    expect(manager.getPlugin('nonexistent')).toBeUndefined();
  });

  it('unregister removes the plugin and stops it', () => {
    const plugin = makeMockPlugin('tg', 'telegram');
    manager.register(plugin);
    manager.unregister('tg');
    expect(manager.getPlugin('tg')).toBeUndefined();
    expect(plugin.stop).toHaveBeenCalledOnce();
  });

  it('onMessage registers handler, routeMessage calls it', async () => {
    const handler = vi.fn(async (msg: ChannelMessage) => `handled: ${msg.text}`);
    manager.onMessage(handler);

    const msg: ChannelMessage = {
      id: 'msg-1',
      chatId: 'chat-1',
      userId: 'user-1',
      text: 'hello',
      platform: 'telegram',
    };

    const result = await manager.routeMessage(msg);
    expect(handler).toHaveBeenCalledWith(msg);
    expect(result).toBe('handled: hello');
  });

  it('routeMessage returns fallback when no handler registered', async () => {
    const msg: ChannelMessage = {
      id: 'msg-1',
      chatId: 'chat-1',
      userId: 'user-1',
      text: 'hello',
      platform: 'telegram',
    };

    const result = await manager.routeMessage(msg);
    expect(result).toBe('(no handler registered)');
  });

  it('startAll starts all registered plugins', async () => {
    const p1 = makeMockPlugin('a', 'telegram');
    const p2 = makeMockPlugin('b', 'slack');
    manager.register(p1);
    manager.register(p2);

    await manager.startAll();
    expect(p1.start).toHaveBeenCalledOnce();
    expect(p2.start).toHaveBeenCalledOnce();
    expect(p1.isRunning()).toBe(true);
    expect(p2.isRunning()).toBe(true);
  });

  it('stopAll stops all registered plugins', async () => {
    const p1 = makeMockPlugin('a', 'telegram');
    const p2 = makeMockPlugin('b', 'slack');
    manager.register(p1);
    manager.register(p2);
    await manager.startAll();

    await manager.stopAll();
    expect(p1.stop).toHaveBeenCalledOnce();
    expect(p2.stop).toHaveBeenCalledOnce();
    expect(p1.isRunning()).toBe(false);
    expect(p2.isRunning()).toBe(false);
  });

  it('getStatuses returns status for all plugins', async () => {
    const p1 = makeMockPlugin('tg', 'telegram');
    const p2 = makeMockPlugin('sl', 'slack');
    manager.register(p1);
    manager.register(p2);
    await manager.startAll();

    const statuses = manager.getStatuses();
    expect(statuses).toHaveLength(2);
    expect(statuses.find((s) => s.id === 'tg')?.running).toBe(true);
    expect(statuses.find((s) => s.id === 'sl')?.running).toBe(true);
  });

  it('multiple register and unregister are independent', () => {
    const p1 = makeMockPlugin('a', 'telegram');
    const p2 = makeMockPlugin('b', 'slack');
    manager.register(p1);
    manager.register(p2);

    manager.unregister('a');
    expect(manager.getPlugin('a')).toBeUndefined();
    expect(manager.getPlugin('b')).toBe(p2);
  });

  it('unregister on unknown id does not throw', () => {
    expect(() => manager.unregister('nope')).not.toThrow();
  });
});
