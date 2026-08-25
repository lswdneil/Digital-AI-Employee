/**
 * @license
 * Copyright 2025 Employee #1 (opc-employee-1-v3)
 * SPDX-License-Identifier: Apache-2.0
 *
 * Unit tests for handleShellEndpoint — verifies the Windows `start` "title trap"
 * fix: `start "url"` would open a bare cmd window (URL treated as window title),
 * so the command must be `start "" "url"` (empty quoted title + real target).
 *
 * execShellCmd lazy-requires 'child_process' inside the function; vitest's
 * module registry maps that require to the same hoisted mock used below.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type http from 'http';
import { handleShellEndpoint } from '@process/services/employee1/routes/services';

vi.mock('child_process', () => ({ exec: vi.fn() }));

import { exec } from 'child_process';
const execMock = vi.mocked(exec);

interface FakeRes {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  writeHead(code: number, h?: Record<string, string>): void;
  end(data?: string): void;
  write(data: string): void;
}

function makeRes(): FakeRes & http.ServerResponse {
  const r: any = {
    statusCode: 200,
    headers: {},
    body: '',
    writeHead(code: number, h?: Record<string, string>) { r.statusCode = code; if (h) r.headers = h; },
    end(data?: string) { if (data) r.body += data; },
    write(data: string) { r.body += data; },
  };
  return r as FakeRes & http.ServerResponse;
}

function makeReq(method: string, body?: unknown): http.IncomingMessage {
  const r: any = { method, headers: {}, url: '' };
  if (body !== undefined) {
    const listeners: Record<string, ((d?: unknown) => void)[]> = {};
    r.on = (ev: string, cb: (d?: unknown) => void) => {
      (listeners[ev] ||= []).push(cb);
      return r;
    };
    r.collect = () => {
      for (const cb of listeners['data'] || []) cb(typeof body === 'string' ? body : JSON.stringify(body));
      for (const cb of listeners['end'] || []) cb();
    };
  }
  return r as unknown as http.IncomingMessage;
}

function runShell(pathname: string, body: unknown): Promise<string | null> {
  return new Promise((resolve) => {
    const req = makeReq('POST', body);
    const res = makeRes();
    execMock.mockClear();
    handleShellEndpoint(req as unknown as http.IncomingMessage, res as unknown as http.ServerResponse, pathname);
    req.collect?.();
    setTimeout(() => resolve(execMock.mock.calls[0]?.[0] ?? null), 10);
  });
}

describe('handleShellEndpoint — Windows start title-trap fix', () => {
  const realPlatform = process.platform;

  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: realPlatform });
  });

  it('open-external uses `start "" "url"` (empty quoted title) on Windows', async () => {
    const execArg = await runShell('/api/shell/open-external', { url: 'https://github.com/lswdneil/Digital-AI-Employee' });
    expect(execArg).toBe('start "" "https://github.com/lswdneil/Digital-AI-Employee"');
  });

  it('open-file uses `start "" "path"` (empty quoted title) on Windows', async () => {
    const execArg = await runShell('/api/shell/open-file', { file_path: 'C:\\tmp\\report.txt' });
    expect(execArg).toBe('start "" "C:\\tmp\\report.txt"');
  });

  it('open-external rejects non-http(s) urls (no exec call)', async () => {
    const execArg = await runShell('/api/shell/open-external', { url: 'file:///etc/passwd' });
    expect(execArg).toBeNull();
  });

  it('open-external strips shell metacharacters from url', async () => {
    const execArg = await runShell('/api/shell/open-external', { url: 'https://github.com/a;calc.exe' });
    expect(execArg).toBe('start "" "https://github.com/acalc.exe"');
  });

  it('unknown shell pathname does not throw and responds', async () => {
    const execArg = await runShell('/api/shell/unknown', { url: 'https://example.com' });
    expect(execArg).toBeNull();
  });
});
