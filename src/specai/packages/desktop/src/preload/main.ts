/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 */

// Hook Sentry IPC so the renderer SDK uses ipcRenderer.send instead of falling
// back to fetch('sentry-ipc://...'), which floods the DevTools Network panel.
// Bundled into this preload via `externalizeDepsPlugin({ exclude: [...] })` so
// Electron's sandbox-mode preload doesn't try to resolve it from node_modules.
import '@sentry/electron/preload';
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { ADAPTER_BRIDGE_EVENT_KEY } from '../common/adapter/constant';

/**
 * @description 注入到renderer进程中, 用于与main进程通信
 * */
contextBridge.exposeInMainWorld('electronAPI', {
  emit: (name: string, data: any) => {
    return ipcRenderer
      .invoke(
        ADAPTER_BRIDGE_EVENT_KEY,
        JSON.stringify({
          name: name,
          data: data,
        })
      )
      .catch((error) => {
        console.error('IPC invoke error:', error);
        throw error;
      });
  },
  on: (callback: any) => {
    const handler = (event: any, value: any) => {
      callback({ event, value });
    };
    ipcRenderer.on(ADAPTER_BRIDGE_EVENT_KEY, handler);
    return () => {
      ipcRenderer.off(ADAPTER_BRIDGE_EVENT_KEY, handler);
    };
  },
  // 获取拖拽文件/目录的绝对路径 / Get absolute path for dragged file/directory
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  // Feedback: collect and compress recent log files
  collectFeedbackLogs: () => ipcRenderer.invoke('feedback:collect-logs'),
  // Feedback: capture a screenshot of the current window
  captureFeedbackScreenshot: () => ipcRenderer.invoke('feedback:capture-screenshot'),
  // Notify the main process that auth succeeded (login/setup) so it can
  // (re)run backend migrations with a valid JWT.
  notifyAuthReady: () => ipcRenderer.send('app:auth-ready'),
  // Secure key-value storage backed by Electron safeStorage (OS-level
  // encryption) — used for JWT persistence instead of plaintext localStorage.
  secureStorage: {
    getItem: (key: string) => ipcRenderer.invoke('secure-storage:get', key) as Promise<string | null>,
    setItem: (key: string, value: string) => ipcRenderer.invoke('secure-storage:set', key, value) as Promise<boolean>,
    removeItem: (key: string) => ipcRenderer.invoke('secure-storage:remove', key) as Promise<void>,
    getItemSync: (key: string) => ipcRenderer.sendSync('secure-storage:get-sync', key) as string | null,
    setItemSync: (key: string, value: string) => ipcRenderer.sendSync('secure-storage:set-sync', key, value) as boolean,
    removeItemSync: (key: string) => ipcRenderer.sendSync('secure-storage:remove-sync', key),
  },
});

// Synchronously fetch the backend port (Employee #1) and expose it
// to the renderer via contextBridge.
// The 'get-backend-port' IPC handler returns Employee #1's port
// (set by handleAppReady before createWindow runs).
const backendPort = ipcRenderer.sendSync('get-backend-port') as number;

contextBridge.exposeInMainWorld('__backendPort', backendPort > 0 ? backendPort : 0);

// 托盘事件监听 - 将 IPC 事件转换为 DOM 事件
// Tray event listeners - convert IPC events to DOM events
const trayEvents = [
  'tray:navigate-to-guid',
  'tray:navigate-to-conversation',
  'tray:open-about',
  'tray:pause-all-tasks',
  'tray:check-update',
];

for (const channel of trayEvents) {
  ipcRenderer.on(channel, (_event, ...args) => {
    window.dispatchEvent(new CustomEvent(channel, { detail: args[0] }));
  });
}
