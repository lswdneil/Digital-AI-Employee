/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * GitSyncService — unit tests (PR/Bug 检测：fetch 后 ref 对比)。
 */

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { GitSyncService, type GitSyncResult } from '@process/services/employee1/git-sync-service';

vi.mock('child_process', () => ({ execFile: vi.fn() }));

import { execFile } from 'child_process';
const execFileMock = vi.mocked(execFile);

/** Fake execFile: routes by command args; per-sync-round output via mutable var. */
function makeExecFileMock(getRefs: () => string, fetchOutcome: () => { code: number; stderr: string }) {
  execFileMock.mockImplementation((_cmd: string, args: string[], _opts: unknown, cb?: unknown) => {
    const cmd = args[0] || '';
    const cbFn = cb as (err: Error | null, stdout: string, stderr: string) => void;
    if (cmd === 'rev-parse') {
      cbFn(null, 'true', '');
      return {} as never;
    }
    if (cmd === 'remote') {
      cbFn(null, 'https://github.com/lswdneil/Digital-AI-Employee.git', '');
      return {} as never;
    }
    if (cmd === 'fetch') {
      const o = fetchOutcome();
      cbFn(o.code === 0 ? null : new Error(o.stderr || 'fail'), '', o.stderr);
      return {} as never;
    }
    if (cmd === 'for-each-ref') {
      cbFn(null, getRefs(), '');
      return {} as never;
    }
    cbFn(new Error('unexpected: ' + args.join(' ')), '', '');
    return {} as never;
  });
}

describe('GitSyncService', () => {
  let tmpDir: string;
  const repoDir = (): string => path.join(tmpDir, 'repo');
  const dataDir = (): string => path.join(tmpDir, 'data');

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gitsync-test-'));
    fs.mkdirSync(repoDir(), { recursive: true });
    fs.mkdirSync(dataDir(), { recursive: true });
  });

  afterEach(() => {
    vi.clearAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('reports new PR refs and updated branches as changes', async () => {
    let round = 0;
    makeExecFileMock(
      () => {
        if (round === 1) {
          return 'refs/remotes/origin/main 1111111111111111111111111111111111111111\n';
        }
        return (
          'refs/remotes/origin/main 2222222222222222222222222222222222222222\n' +
          'refs/remotes/origin/pr/12 9999999999999999999999999999999999999999\n'
        );
      },
      () => ({ code: 0, stderr: '' })
    );
    const svc = new GitSyncService({ cwd: repoDir(), dataPath: dataDir(), log: vi.fn() });

    // Round 1: baseline — main@111 appears (1 change: it is new vs empty state)
    round = 1;
    const r1 = await svc.sync();
    expect(r1.ok).toBe(true);
    expect(r1.changes).toHaveLength(1);
    expect(r1.changes[0].label).toBe('main');

    // Round 2: main advanced + PR #12 appeared → 2 changes
    round = 2;
    const r2: GitSyncResult = await svc.sync();
    expect(r2.ok).toBe(true);
    const labels = r2.changes.map((c) => c.label);
    expect(labels).toContain('main');
    expect(labels).toContain('PR #12');
    const pr = r2.changes.find((c) => c.kind === 'pr');
    expect(pr?.newSha).toBe('9999999999999999999999999999999999999999');
  });

  it('returns ok:false when fetch fails (fallback also fails)', async () => {
    makeExecFileMock(
      () => '',
      () => ({ code: 128, stderr: 'fatal: could not read Username' })
    );
    const svc = new GitSyncService({ cwd: repoDir(), dataPath: dataDir(), log: vi.fn() });
    const r = await svc.sync();
    expect(r.ok).toBe(false);
    expect(r.error).toContain('could not read Username');
  });

  it('isRepoReady checks rev-parse + remote', async () => {
    makeExecFileMock(() => '', () => ({ code: 0, stderr: '' }));
    const svc = new GitSyncService({ cwd: repoDir(), dataPath: dataDir(), log: vi.fn() });
    expect(await svc.isRepoReady()).toBe(true);
  });
});
