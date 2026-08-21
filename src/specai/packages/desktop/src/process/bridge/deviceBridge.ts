/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Device bridge — resolves the online physical NIC's MAC address for the
 * device ID feature.
 *
 * Rules (per product decision):
 *  - pick the network interface that can reach the internet: the interface
 *    owning the default route is the authoritative answer;
 *  - exclude loopback and virtual adapters (VMware/VirtualBox/WSL/Hyper-V/
 *    Tailscale/ZeroTier/Docker/Bluetooth/…);
 *  - when several physical NICs each own a default route (e.g. Wi-Fi +
 *    Ethernet), pick the lexicographically smallest MAC so the result is
 *    stable across restarts.
 *
 * The raw MAC is never exposed to the renderer as an ID — the renderer
 * derives a one-way hash for display/upload (privacy).
 */

import { execFile } from 'child_process';
import { networkInterfaces } from 'os';
import { promisify } from 'util';
import { ipcBridge } from '@/common';

const execFileAsync = promisify(execFile);
const EXEC_TIMEOUT = 8000;

interface NicInfo {
  name: string;
  mac: string;
  internal: boolean;
}

/** Virtual / non-physical adapter name patterns (lowercased). */
const VIRTUAL_ADAPTER_PATTERNS = [
  /^ve(thernet)?/i,
  /^vswitch/i,
  /^vmware/i,
  /^virtualbox/i,
  /^vbox/i,
  /^vmnet/i,
  /^hyper-v/i,
  /^wsl/i,
  /^tailscale/i,
  /^zerotier/i,
  /^nordvpn/i,
  /^protonvpn/i,
  /^openvpn/i,
  /^tap-/i,
  /^tun/i,
  /^hamachi/i,
  /^npcap/i,
  /^loopback/i,
  /^bluetooth/i,
  /^docker/i,
  /^veth/i,
  /^virbr/i,
  /^br-/i,
  /^wg/i,
  /^utun/i,
  /^awdl/i,
  /^llw/i,
  /^anpi/i,
  /^ipsec/i,
  /^bridge/i,
  /^vnic/i,
  /isatap/i,
  /teredo/i,
];

function isVirtualAdapter(name: string): boolean {
  const lower = name.toLowerCase();
  return VIRTUAL_ADAPTER_PATTERNS.some((p) => p.test(lower));
}

/** Collect physical (non-internal, non-virtual) NICs that have an IPv4 address. */
function listPhysicalNics(): NicInfo[] {
  const ifaces = networkInterfaces();
  const nics: NicInfo[] = [];
  for (const [name, addrs] of Object.entries(ifaces)) {
    if (isVirtualAdapter(name)) continue;
    const entries = addrs ?? [];
    const hasV4 = entries.some((a) => a.family === 'IPv4');
    const internal = entries.every((a) => a.internal);
    const mac = entries.find((a) => a.mac && a.mac !== '00:00:00:00:00:00')?.mac;
    if (internal || !hasV4 || !mac) continue;
    nics.push({ name, mac: mac.toLowerCase().replace(/[^0-9a-f]/g, ''), internal });
  }
  return nics;
}

async function defaultRouteInterfaceName(): Promise<string | null> {
  try {
    if (process.platform === 'win32') {
      const stdout = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-Command', 'Get-NetRoute -DestinationPrefix "0.0.0.0/0" | Select-Object -ExpandProperty InterfaceAlias'],
        { timeout: EXEC_TIMEOUT, windowsHide: true }
      );
      return stdout.stdout.trim().split(/\r?\n/)[0] || null;
    }
    if (process.platform === 'linux') {
      // /proc/net/route: first line after header = default route's interface
      const stdout = await execFileAsync('sh', ['-c', "awk 'NR==2 {print $1}' /proc/net/route"], { timeout: EXEC_TIMEOUT });
      return stdout.stdout.trim() || null;
    }
    if (process.platform === 'darwin') {
      const stdout = await execFileAsync('netstat', ['-rn'], { timeout: EXEC_TIMEOUT });
      const line = stdout.stdout.split(/\r?\n/).find((l) => l.trim().startsWith('default'));
      const iface = line?.trim().split(/\s+/).pop();
      return iface || null;
    }
  } catch (error) {
    console.error('[DeviceBridge] default-route lookup failed:', error);
  }
  return null;
}

/** Resolve the online physical NIC MAC: default-route owner first, stable fallback. */
export async function resolveOnlineMac(): Promise<string | null> {
  const nics = listPhysicalNics();
  if (nics.length === 0) return null;

  // Prefer the default-route interface when it is a physical NIC.
  try {
    const defaultIface = await defaultRouteInterfaceName();
    if (defaultIface) {
      const match = nics.find((n) => n.name.toLowerCase() === defaultIface.toLowerCase());
      if (match) return match.mac;
    }
  } catch {
    // fall through to stable pick
  }

  // Stable fallback: smallest MAC among physical NICs.
  return nics.toSorted((a, b) => a.mac.localeCompare(b.mac))[0].mac;
}

export function initDeviceBridge(): void {
  ipcBridge.device.getOnlineMac.provider(async () => resolveOnlineMac());
}
