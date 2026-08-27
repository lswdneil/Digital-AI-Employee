/**
 * @license
 * Copyright 2026 Employee #1 (opc-employee-1-v3)
 *
 * 主进程外网 fetch 封装：Node/Electron 主进程的全局 fetch 不继承 Windows
 * 系统代理，直连 spec-ai.cn / github.com 会 8s 超时（2026-08-28 实测：
 * 手机号登录桥接失败即因此）。这里用内置 undici 的 ProxyAgent 走系统代理
 * （127.0.0.1:7890，与 git 推送一致），失败时回退直连。
 *
 * 用法：fetchWithProxy(url, init) —— 对外行为与 fetch 一致，仅替换代理。
 */

/**
 * 返回带系统代理的 RequestInit，或 null（不可用）。
 * 系统代理地址从注册表读取（与 PowerShell Invoke-WebRequest 一致）。
 */
function resolveSystemProxy(): string | null {
  try {
    const registryKey =
      'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
    // PowerShell 读取（仅 Windows）；非 Windows 返回 null（走直连）。
    const psOut = require('child_process').execSync(
      `powershell -NoProfile -Command "(Get-ItemProperty '${registryKey}').ProxyServer"`,
      { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const proxy = String(psOut || '').trim();
    const enabledRaw = require('child_process')
      .execSync(
        `powershell -NoProfile -Command "(Get-ItemProperty '${registryKey}').ProxyEnable"`,
        { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] },
      )
      .trim();
    const enabled = enabledRaw === '1';
    if (!enabled || !proxy) return null;
    return /^https?:\/\//.test(proxy) ? proxy : `http://${proxy}`;
  } catch {
    return null;
  }
}

let _proxyAgent: unknown = null;

/**
 * 发起外网请求（带系统代理，失败回退直连）。
 * 返回 Response；与全局 fetch 签名一致。
 */
export async function fetchWithProxy(
  url: string,
  init?: RequestInit,
): Promise<Response> {
  // 尝试代理（仅 Windows 有系统代理时）。
  const proxy = resolveSystemProxy();
  if (proxy) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const undici = require('undici') as {
        ProxyAgent: new (opts: { uri: string }) => unknown;
      };
      if (!_proxyAgent) {
        _proxyAgent = new undici.ProxyAgent({ uri: proxy });
      }
      // Node 22+: fetch(url, { dispatcher }) 走指定代理。RequestInit 类型
      // 不含 dispatcher，用带该字段的自定义类型绕过（运行时合法）。
      const proxyInit = {
        ...init,
        dispatcher: _proxyAgent,
      } as RequestInit & { dispatcher: unknown };
      const res = await fetch(url, proxyInit);
      return res;
    } catch {
      // 代理不可用 → 回退直连
    }
  }
  return fetch(url, init);
}

export default fetchWithProxy;
