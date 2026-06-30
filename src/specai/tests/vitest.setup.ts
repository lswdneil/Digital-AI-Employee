/**
 * Vitest Test Setup
 * Global configuration for extension system tests
 */

// Pi SDK config.js reads package.json at module load time via import.meta.url,
// which resolves incorrectly in vitest's transform context on Windows.
// Set PI_PACKAGE_DIR so getPackageDir() returns the correct path.
import * as path from 'path';
const piPackageDir = path.resolve(__dirname, '../node_modules/@earendil-works/pi-coding-agent');
process.env.PI_PACKAGE_DIR = piPackageDir;

// Register NodePlatformServices so modules that call getPlatformServices() work in tests.
import { registerPlatformServices } from '@/common/platform';
import { NodePlatformServices } from '@/common/platform/NodePlatformServices';
registerPlatformServices(new NodePlatformServices());

// Make this a module

// Extend global types for testing
declare global {
  // eslint-disable-next-line no-var
  var electronAPI: any;
}

const noop = () => Promise.resolve();

// Mock Electron APIs for testing
const windowControlsMock = {
  minimize: noop,
  maximize: noop,
  unmaximize: noop,
  close: noop,
  isMaximized: () => Promise.resolve(false),
  onMaximizedChange: (): (() => void) => () => void 0,
};

(global as any).electronAPI = {
  emit: noop,
  on: () => {},
  windowControls: windowControlsMock,
};

if (typeof window !== 'undefined') {
  (window as any).electronAPI = (global as any).electronAPI;
}
