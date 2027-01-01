/**
 * Self-update for copies that run from a git checkout: fetch, fast-forward, rebuild.
 * Never discards local work, and goes back to the previous version if the build fails.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const OFFICIAL_REMOTE = /github\.com[:/]administrakt0r\/Optimizaticus(\.git)?\/?$/i;

export type Run = (cmd: string, args: string[], cwd: string) => Promise<string>;

export const runCommand: Run = (cmd, args, cwd) =>
  new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      { cwd, timeout: 10 * 60_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (err, stdout, stderr) => {
        if (err) reject(new Error((stderr || err.message).trim().slice(-600)));
        else resolve(stdout.trim());
      },
    );
  });

export interface SourceStatus {
  /** Short id of the checked-out commit. */
  revision: string;
  /** True when there is something to pull or an unbuilt commit. */
  updateAvailable: boolean;
  /** Subjects of the incoming commits, newest first. */
  changes: string[];
  /** Why the update cannot be installed automatically. */
  blocked?: string;
}

const markerPath = (root: string): string => path.join(root, 'app', 'dist', '.built-commit');

export function readBuiltCommit(root: string): string {
  try {
    return fs.readFileSync(markerPath(root), 'utf8').trim();
  } catch {
    return '';
  }
}

export async function checkSource(root: string, run: Run = runCommand): Promise<SourceStatus> {
  const git = (...args: string[]) => run('git', args, root);
  const remote = await git('remote', 'get-url', 'origin');
  const head = await git('rev-parse', 'HEAD');
  const status: SourceStatus = { revision: head.slice(0, 7), updateAvailable: false, changes: [] };
  if (!OFFICIAL_REMOTE.test(remote)) {
    return { ...status, blocked: 'This copy does not come from the official source.' };
  }

  await git('fetch', '--quiet', 'origin', 'main');
  const behind = Number(await git('rev-list', '--count', 'HEAD..origin/main'));
  const built = readBuiltCommit(root);
  status.updateAvailable = behind > 0 || (built !== '' && built !== head);
  if (behind > 0) {
    status.changes = (await git('log', '--format=%s', '--max-count=20', 'HEAD..origin/main')).split('\n');
  }

  if (status.updateAvailable) {
    if ((await git('rev-parse', '--abbrev-ref', 'HEAD')) !== 'main') {
      status.blocked = 'This copy is not on the main branch.';
    } else if ((await git('status', '--porcelain', '--untracked-files=no')) !== '') {
      status.blocked = 'This copy has local changes. Updating is paused so they are not lost.';
    } else if (Number(await git('rev-list', '--count', 'origin/main..HEAD')) > 0 && behind > 0) {
      status.blocked = 'This copy has its own commits. Update it by hand.';
    }
  }
  return status;
}

async function build(root: string, reinstall: boolean, run: Run): Promise<void> {
  const appDir = path.join(root, 'app');
  if (reinstall) {
    await run('npm', ['ci', '--no-audit', '--no-fund'], appDir);
    // npm ci removes the Electron binary; fetch it again so the restart can work.
    await run('node', [path.join('node_modules', 'electron', 'install.js')], appDir);
  }
  await run('npm', ['run', 'build'], appDir);
}

export async function applySource(root: string, onStep: (message: string) => void, run: Run = runCommand): Promise<string> {
  const git = (...args: string[]) => run('git', args, root);
  const status = await checkSource(root, run);
  if (status.blocked) throw new Error(status.blocked);

  const before = await git('rev-parse', 'HEAD');
  const from = readBuiltCommit(root) || before;
  onStep('Downloading the new version');
  await git('merge', '--ff-only', '--quiet', 'origin/main');
  const head = await git('rev-parse', 'HEAD');
  const reinstall = (await git('diff', '--name-only', from, head, '--', 'app/package-lock.json')) !== '';

  try {
    onStep(reinstall ? 'Installing components and rebuilding' : 'Rebuilding');
    await build(root, reinstall, run);
  } catch (err) {
    onStep('The build failed, restoring the previous version');
    // --keep refuses to overwrite local changes.
    await git('reset', '--keep', from);
    await build(root, reinstall, run);
    fs.writeFileSync(markerPath(root), `${from}\n`);
    throw err;
  }
  fs.writeFileSync(markerPath(root), `${head}\n`);
  return head.slice(0, 7);
}
