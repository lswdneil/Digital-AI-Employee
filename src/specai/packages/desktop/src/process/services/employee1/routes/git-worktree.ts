/**
 * Git Worktree Management for Multi-Agent Orchestration.
 *
 * Each agent gets its own git worktree (isolated directory + branch),
 * so multiple agents can work on the same repository simultaneously
 * without conflicts.
 *
 * Worktree lifecycle:
 *   1. Create worktree with a feature branch → agent works here
 *   2. Agent commits changes
 *   3. Merge worktree branch back to main (or create PR)
 *   4. Remove worktree
 */
import { execFileSync } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';

// ── Types ──────────────────────────────────────────────

export interface WorktreeInfo {
  /** Absolute path to the worktree directory. */
  path: string;
  /** Branch name this worktree is on. */
  branch: string;
  /** Agent identifier that owns this worktree. */
  agentId: string;
  /** Agent display name. */
  agentName: string;
  /** Unix timestamp when created. */
  createdAt: number;
}

export interface WorktreeResult {
  success: boolean;
  worktree?: WorktreeInfo;
  error?: string;
  output?: string;
}

// ── Constants ──────────────────────────────────────────

const WORKTREES_ROOT = '.e1-worktrees';

// ── Helpers ────────────────────────────────────────────

function runGit(args: string[], cwd?: string): string {
  const opts: { cwd?: string; stdio?: 'pipe'; timeout?: number; encoding?: 'utf-8' } = {
    stdio: 'pipe',
    timeout: 30_000,
    encoding: 'utf-8',
  };
  if (cwd) opts.cwd = cwd;
  // execFileSync (no shell) so user-controlled args like branch names, commit
  // messages and repo paths can never be interpreted as shell commands.
  return execFileSync('git', args, opts).toString().trim();
}

/** Sanitize a string for use as a git branch name. */
function sanitizeBranchName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9._\/-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .substring(0, 80) || 'agent-task';
}

/**
 * Create a git worktree for an agent.
 *
 * 1. Creates a feature branch off the current HEAD
 * 2. Adds a worktree at {repoRoot}/.e1-worktrees/{agentId}/
 * 3. Returns the worktree path and branch name
 */
export function createAgentWorktree(
  repoRoot: string,
  agentId: string,
  agentName: string,
  taskSummary: string,
): WorktreeResult {
  try {
    // Ensure we're in a git repository
    if (!fs.existsSync(path.join(repoRoot, '.git'))) {
      return { success: false, error: `Not a git repository: ${repoRoot}` };
    }

    const worktreesDir = path.join(repoRoot, WORKTREES_ROOT);
    const agentDir = path.join(worktreesDir, agentId);
    const branchName = `e1-orch/${sanitizeBranchName(agentId)}/${sanitizeBranchName(taskSummary.substring(0, 30))}`;

    // Create worktrees root if needed
    if (!fs.existsSync(worktreesDir)) {
      fs.mkdirSync(worktreesDir, { recursive: true });
    }

    // Check if worktree already exists
    if (fs.existsSync(agentDir)) {
      return {
        success: true,
        worktree: { path: agentDir, branch: branchName, agentId, agentName, createdAt: Date.now() },
        output: 'Worktree already exists, reusing',
      };
    }

    // Create branch if it doesn't exist
    try {
      runGit(['rev-parse', '--verify', branchName], repoRoot);
      // Branch exists — do nothing
    } catch {
      // Branch doesn't exist — create it off HEAD
      runGit(['checkout', '-b', branchName], repoRoot);
    }

    // Add worktree
    runGit(['worktree', 'add', agentDir, branchName], repoRoot);

    // Switch back to original branch
    const currentBranch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], repoRoot);
    if (currentBranch === branchName) {
      runGit(['checkout', '-'], repoRoot); // switch back to previous branch
    }

    return {
      success: true,
      worktree: { path: agentDir, branch: branchName, agentId, agentName, createdAt: Date.now() },
      output: `Worktree created at ${agentDir} on branch ${branchName}`,
    };
  } catch (err: any) {
    return { success: false, error: `Worktree creation failed: ${err.message}` };
  }
}

/**
 * Agent has completed work — commit all changes in the worktree.
 */
export function commitWorktreeChanges(
  worktree: WorktreeInfo,
  message: string,
): WorktreeResult {
  try {
    runGit(['add', '-A'], worktree.path);
    const status = runGit(['status', '--porcelain'], worktree.path);
    if (!status) {
      return { success: true, output: 'No changes to commit', worktree };
    }
    // Use exec (non-blocking) for the commit message to handle multi-line
    const commitMsg = message || `[e1-orch] Work from ${worktree.agentName}`;
    runGit(['commit', '-m', commitMsg], worktree.path);
    return { success: true, output: `Committed changes for ${worktree.agentName}`, worktree };
  } catch (err: any) {
    return { success: false, error: `Commit failed: ${err.message}`, worktree };
  }
}

/**
 * Merge an agent's worktree branch back to the main branch.
 * Then removes the worktree.
 */
export function mergeWorktreeBranch(
  repoRoot: string,
  worktree: WorktreeInfo,
  targetBranch = 'main',
): WorktreeResult {
  try {
    // Fetch latest target branch
    runGit(['fetch', 'origin', targetBranch], repoRoot);

    // Switch to target branch
    runGit(['checkout', targetBranch], repoRoot);

    // Pull latest
    try { runGit(['pull', 'origin', targetBranch], repoRoot); } catch { /* no remote */ }

    // Merge the agent's branch
    const mergeResult = runGit(['merge', '--no-ff', '-m', `Merge ${worktree.branch} from ${worktree.agentName}`, worktree.branch], repoRoot);

    // Remove worktree
    runGit(['worktree', 'remove', worktree.path], repoRoot);

    // Remove the worktree directory if git didn't
    if (fs.existsSync(worktree.path)) {
      fs.rmSync(worktree.path, { recursive: true, force: true });
    }

    // Optionally delete the feature branch
    try {
      runGit(['branch', '-d', worktree.branch], repoRoot);
    } catch { /* branch may have merge conflicts, leave it */ }

    return { success: true, output: `Merged and cleaned up ${worktree.branch}`, worktree };
  } catch (err: any) {
    return { success: false, error: `Merge failed: ${err.message}`, worktree };
  }
}

/**
 * List all active worktrees managed by Employee #1.
 */
export function listAgentWorktrees(repoRoot: string): WorktreeInfo[] {
  const worktreesDir = path.join(repoRoot, WORKTREES_ROOT);
  if (!fs.existsSync(worktreesDir)) return [];

  const results: WorktreeInfo[] = [];
  try {
    const entries = fs.readdirSync(worktreesDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const metaPath = path.join(worktreesDir, entry.name, '.e1-agent-meta.json');
        if (fs.existsSync(metaPath)) {
          try {
            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
            results.push({
              path: path.join(worktreesDir, entry.name),
              branch: meta.branch || 'unknown',
              agentId: meta.agentId || entry.name,
              agentName: meta.agentName || entry.name,
              createdAt: meta.createdAt || 0,
            });
          } catch { /* skip unreadable */ }
        }
      }
    }
  } catch { /* no worktrees */ }
  return results;
}

/**
 * Save agent metadata into the worktree directory for tracking.
 */
export function saveAgentMeta(worktree: WorktreeInfo): void {
  const metaPath = path.join(worktree.path, '.e1-agent-meta.json');
  fs.writeFileSync(metaPath, JSON.stringify(worktree, null, 2), 'utf-8');
}
