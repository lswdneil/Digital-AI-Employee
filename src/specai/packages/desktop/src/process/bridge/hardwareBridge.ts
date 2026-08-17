/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Hardware bridge — real wireless device scanning in the main process.
 *
 * Wi-Fi scanning shells out to the platform network CLI and parses the
 * visible networks (SSID / BSSID / signal). Bluetooth scanning surfaces the
 * OS's paired/cached devices (Windows PnP, macOS system_profiler, Linux
 * bluetoothctl) — full BLE discovery needs native WinRT/CoreBluetooth
 * bindings and is intentionally out of scope; paired-device listing is the
 * real, dependency-free capability available on every desktop OS.
 */

import { execFile } from 'child_process';
import { promisify } from 'util';
import { ipcBridge } from '@/common';
import type { HardwareScanResult } from '@/common/adapter/ipcBridge';

const execFileAsync = promisify(execFile);
const EXEC_TIMEOUT = 10000;

function runCommand(file: string, args: string[]): Promise<string> {
  return execFileAsync(file, args, { timeout: EXEC_TIMEOUT, windowsHide: true, maxBuffer: 1024 * 1024 }).then(
    (r) => r.stdout,
    (e) => {
      const err = e as Error & { stdout?: string };
      if (err.stdout) return err.stdout;
      throw err;
    }
  );
}

// ── Wi-Fi ───────────────────────────────────────────────────────────────────

function parseNetshWifi(stdout: string): HardwareScanResult[] {
  // netsh wlan show networks mode=bssid output:
  //   SSID 1 : MyNetwork
  //       BSSID 1 : aa:bb:cc:dd:ee:ff
  //         信号 : 82%
  const results: HardwareScanResult[] = [];
  let current: Partial<HardwareScanResult> | null = null;
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const ssidMatch = line.match(/^SSID\s+\d+\s*:\s*(.+)$/);
    const bssidMatch = line.match(/^BSSID\s+\d+\s*:\s*([0-9a-fA-F:]{17})/);
    const signalMatch = line.match(/^信号\s*:\s*(\d+)%/);
    if (ssidMatch) {
      const name = ssidMatch[1].trim();
      if (name && name !== '') {
        if (current?.name) results.push(current as HardwareScanResult);
        current = { name, type: 'wifi' as const };
      }
    } else if (bssidMatch && current) {
      current.address = bssidMatch[1].toLowerCase();
    } else if (signalMatch && current) {
      current.signal = Number.parseInt(signalMatch[1], 10);
    }
  }
  if (current?.name) results.push(current as HardwareScanResult);
  return results.filter((r) => r.name);
}

function parseNmcliWifi(stdout: string): HardwareScanResult[] {
  // nmcli -f SSID,BSSID,SIGNAL dev wifi list output (tab separated)
  const results: HardwareScanResult[] = [];
  const lines = stdout.split(/\r?\n/).slice(1);
  for (const line of lines) {
    const cols = line.split('\t').map((c) => c.trim());
    if (cols.length < 3) continue;
    const name = cols[0];
    if (!name || name === '--') continue;
    const address = /^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/.test(cols[1] || '') ? cols[1].toLowerCase() : '';
    const signal = Number.parseInt(cols[2] || '0', 10);
    results.push({ name, address, type: 'wifi', signal: Number.isFinite(signal) ? signal : undefined });
  }
  return results;
}

function parseAirportWifi(stdout: string): HardwareScanResult[] {
  // airport -s columns: SSID BSSID RSSI CHANNEL HT CC SECURITY
  const results: HardwareScanResult[] = [];
  const lines = stdout.split(/\r?\n/).slice(1);
  for (const line of lines) {
    const m = line.match(/^\s*(.+?)\s+([0-9a-fA-F:]{17})\s+(-?\d+)/);
    if (!m) continue;
    results.push({
      name: m[1].trim(),
      address: m[2].toLowerCase(),
      type: 'wifi',
      signal: Number.parseInt(m[3], 10),
    });
  }
  return results;
}

async function scanWifi(): Promise<HardwareScanResult[]> {
  try {
    if (process.platform === 'win32') {
      return parseNetshWifi(await runCommand('netsh', ['wlan', 'show', 'networks', 'mode=bssid']));
    }
    if (process.platform === 'darwin') {
      const airport = '/System/Library/PrivateFrameworks/Apple80211.framework/Versions/Current/Resources/airport';
      return parseAirportWifi(await runCommand(airport, ['-s']));
    }
    // linux
    try {
      return parseNmcliWifi(await runCommand('nmcli', ['-f', 'SSID,BSSID,SIGNAL', 'dev', 'wifi', 'list', '--rescan', 'yes']));
    } catch {
      return parseNmcliWifi(await runCommand('nmcli', ['-f', 'SSID,BSSID,SIGNAL', 'dev', 'wifi', 'list']));
    }
  } catch (error) {
    console.error('[HardwareBridge] Wi-Fi scan failed:', error);
    return [];
  }
}

// ── Bluetooth ───────────────────────────────────────────────────────────────

function parseWindowsBluetooth(stdout: string): HardwareScanResult[] {
  // PowerShell Get-PnpDevice output lines: <FriendlyName>
  const results: HardwareScanResult[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const name = line.trim();
    if (name && name !== 'FriendlyName' && !name.startsWith('---')) {
      results.push({ name, address: '', type: 'bluetooth' });
    }
  }
  return results;
}

function parseLinuxBluetooth(stdout: string): HardwareScanResult[] {
  // bluetoothctl devices output: "Device <MAC> <Name>"
  const results: HardwareScanResult[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const m = line.match(/^Device\s+([0-9A-F:]{17})\s+(.+)$/i);
    if (m) results.push({ name: m[2].trim(), address: m[1].toLowerCase(), type: 'bluetooth' });
  }
  return results;
}

function parseMacBluetooth(stdout: string): HardwareScanResult[] {
  // system_profiler SPBluetoothDataType — pick "Connected"/"Not Connected" device names
  const results: HardwareScanResult[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const m = line.match(/^\s+(.+?):\s*$/);
    if (m && !/^ *(Connected|Not Connected|Bluetooth|Devices|Peripherals)/.test(m[1])) {
      results.push({ name: m[1].trim(), address: '', type: 'bluetooth' });
    }
  }
  return results.slice(0, 50);
}

async function scanBluetooth(): Promise<HardwareScanResult[]> {
  try {
    if (process.platform === 'win32') {
      const stdout = await runCommand('powershell.exe', [
        '-NoProfile',
        '-Command',
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-PnpDevice -Class Bluetooth -Status OK | Select-Object -ExpandProperty FriendlyName",
      ]);
      return parseWindowsBluetooth(stdout);
    }
    if (process.platform === 'darwin') {
      const stdout = await runCommand('/usr/sbin/system_profiler', ['SPBluetoothDataType']);
      return parseMacBluetooth(stdout);
    }
    // linux
    try {
      const stdout = await runCommand('bluetoothctl', ['devices']);
      return parseLinuxBluetooth(stdout);
    } catch {
      return [];
    }
  } catch (error) {
    console.error('[HardwareBridge] Bluetooth scan failed:', error);
    return [];
  }
}

// ── Bridge registration ─────────────────────────────────────────────────────

export function initHardwareBridge(): void {
  ipcBridge.hardware.scanWifi.provider(async () => scanWifi());
  ipcBridge.hardware.scanBluetooth.provider(async () => scanBluetooth());
}
