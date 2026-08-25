/**
 * @license
 * Copyright 2025 specai (specai.com)
 * SPDX-License-Identifier: Apache-2.0
 *
 * GitSyncService - periodically pulls the 1 hao yuangong GitHub repository
 * (origin) to detect new PRs / pushed branches / upstream changes submitted
 * by users. Design: fetch origin + GitHub PR refs, diff remote ref SHAs,
 * report changes. This service NEVER modifies code - it only reports.
 */

import * as fs from 'fs';
import * as path from 'path';
import { execFile } from 'child_process';

export interface GitRefState {
  ref: string;
  label: string;
  sha: string;
  fetchedAt: string;
}

export interface GitChange {
  ref: string;
  label: string;
  oldSha?: string;
  newSha: string;
  kind: 'branch' | 'pr';
}

export interface GitSyncResult {
  ok: boolean;
  fetchedAt: string;
  changes: GitChange[];
  error?: string;
}

const STATE_FILE = 'git-sync-state.json';
const FETCH_TIMEOUT_MS = 60_000;

function runGit(args: string[], cwd: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout: FETCH_TIMEOUT_MS, encoding: 'utf-8' }, (error, stdout, stderr) => {
      if (error) {
        resolve({ code: typeof error.code === 'number' ? error.code : 1, stdout, stderr: stderr || String(error) });
        return;
      }
      resolve({ code: 0, stdout, stderr });
    });
  });
}

async function readRemoteRefs(cwd: string): Promise<Map<string, string>> {
  const { code, stdout } = await runGit(['for-each-ref', '--format=%(refname) %(objectname)', 'refs/remotes/origin/'], cwd);
  const refs = new Map<string, string>();
  if (code !== 0) return refs;
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const sp = trimmed.indexOf(' ');
    if (sp <= 0) continue;
    refs.set(trimmed.slice(0, sp), trimmed.slice(sp + 1).trim());
  }
  return refs;
}

function loadState(dataPath: string): Record<string, GitRefState> {
  try {
    const raw = fs.readFileSync(path.join(dataPath, STATE_FILE), 'utf8');
    const parsed = JSON.parse(raw) as Record<string, GitRefState>;
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    /* fresh state */
  }
  return {};
}

function saveState(dataPath: string, state: Record<string, GitRefState>): void {
  const fp = path.join(dataPath, STATE_FILE);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  const tmp = fp + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state), 'utf8');
  fs.renameSync(tmp, fp);
}

function refLabel(ref: string): string {
  const base = ref.replace(/^refs\/remotes\/origin\//, '');
  const prMatch = base.match(/^pr\/(\d+)$/);
  if (prMatch) return 'PR #' + prMatch[1];
  return base;
}

export class GitSyncService {
  private readonly cwd: string;
  private readonly dataPath: string;
  private readonly log: (msg: string) => void;

  constructor(opts: { cwd: string; dataPath: string; log?: (msg: string) => void }) {
    this.cwd = opts.cwd;
    this.dataPath = opts.dataPath;
    this.log = opts.log ?? ((m) => console.log('[GitSync]', m));
  }

  async isRepoReady(): Promise<boolean> {
    const { code } = await runGit(['rev-parse', '--is-inside-work-tree'], this.cwd);
    if (code !== 0) return false;
    const { code: remoteCode } = await runGit(['remote', 'get-url', 'origin'], this.cwd);
    return remoteCode === 0;
  }

  async sync(): Promise<GitSyncResult> {
    const before = await readRemoteRefs(this.cwd);

    const fetchArgs = [
      'fetch', 'origin',
      '+refs/heads/*:refs/remotes/origin/*',
      '+refs/pull/*/head:refs/remotes/origin/pr/*',
      '--prune', '--quiet',
    ];
    const fetch = await runGit(fetchArgs, this.cwd);
    if (fetch.code !== 0) {
      const plain = await runGit(['fetch', 'origin', '--prune', '--quiet'], this.cwd);
      if (plain.code !== 0) {
        return {
          ok: false,
          fetchedAt: new Date().toISOString(),
          changes: [],
          error: fetch.stderr.trim() || plain.stderr.trim() || 'git fetch failed',
        };
      }
    }

    const after = await readRemoteRefs(this.cwd);
    const state = loadState(this.dataPath);
    const changes: GitChange[] = [];

    for (const [ref, sha] of after) {
      const prev = state[ref];
      if (!prev) {
        changes.push({ ref, label: refLabel(ref), newSha: sha, kind: ref.includes('/pr/') ? 'pr' : 'branch' });
      } else if (prev.sha !== sha) {
        changes.push({ ref, label: refLabel(ref), oldSha: prev.sha, newSha: sha, kind: ref.includes('/pr/') ? 'pr' : 'branch' });
      }
    }
    const nowIso = new Date().toISOString();
    for (const [ref, sha] of after) {
      state[ref] = { ref, label: refLabel(ref), sha, fetchedAt: nowIso };
    }
    saveState(this.dataPath, state);

    this.log('sync done: ' + changes.length + ' change(s)');
    return { ok: true, fetchedAt: nowIso, changes };
  }
}
