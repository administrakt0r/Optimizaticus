import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applySource, checkSource, readBuiltCommit, runCommand, type Run } from '../core/updates/selfUpdater';

let tmp: string;
let origin: string;
let copy: string;
const calls: string[] = [];
let failBuild = false;

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim();

// Real git, faked npm. The remote is reported as the official one.
const run: Run = async (cmd, args, cwd) => {
  if (cmd === 'git' && args[0] === 'remote') return 'https://github.com/administrakt0r/Optimizaticus.git';
  if (cmd === 'git') return runCommand(cmd, args, cwd);
  calls.push(`${cmd} ${args[0]}`);
  if (failBuild && args[1] === 'build') {
    failBuild = false;
    throw new Error('build broke');
  }
  return '';
};

function push(file: string, text: string): void {
  fs.writeFileSync(path.join(origin, file), text);
  git(origin, 'add', '-A');
  git(origin, 'commit', '-qm', `change ${file}`);
}

beforeEach(() => {
  calls.length = 0;
  failBuild = false;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'optz-update-'));
  origin = path.join(tmp, 'origin');
  copy = path.join(tmp, 'copy');
  fs.mkdirSync(path.join(origin, 'app', 'dist'), { recursive: true });
  git(origin, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(origin, '.gitignore'), 'app/dist/\n');
  push('app/package-lock.json', '{}');
  git(tmp, 'clone', '-q', origin, copy);
  fs.mkdirSync(path.join(copy, 'app', 'dist'), { recursive: true });
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('self updater', () => {
  it('reports nothing when current', async () => {
    expect((await checkSource(copy, run)).updateAvailable).toBe(false);
  });

  it('pulls and rebuilds without reinstalling when packages are unchanged', async () => {
    push('app/feature.txt', 'new');
    expect((await checkSource(copy, run)).changes).toEqual(['change app/feature.txt']);
    await applySource(copy, () => undefined, run);
    expect(git(copy, 'rev-parse', 'HEAD')).toBe(git(origin, 'rev-parse', 'HEAD'));
    expect(readBuiltCommit(copy)).toBe(git(origin, 'rev-parse', 'HEAD'));
    expect(calls).toEqual(['npm run']);
  });

  it('reinstalls when the lock file changed', async () => {
    push('app/package-lock.json', '{"a":1}');
    await applySource(copy, () => undefined, run);
    expect(calls).toEqual(['npm ci', 'node node_modules/electron/install.js', 'npm run']);
  });

  it('restores the previous version when the build fails', async () => {
    const before = git(copy, 'rev-parse', 'HEAD');
    push('app/feature.txt', 'broken');
    failBuild = true;
    await expect(applySource(copy, () => undefined, run)).rejects.toThrow('build broke');
    expect(git(copy, 'rev-parse', 'HEAD')).toBe(before);
    expect((await checkSource(copy, run)).updateAvailable).toBe(true);
  });

  it('leaves local changes alone', async () => {
    push('app/feature.txt', 'new');
    fs.writeFileSync(path.join(copy, 'app', 'package-lock.json'), 'mine');
    await expect(applySource(copy, () => undefined, run)).rejects.toThrow('local changes');
    expect(fs.readFileSync(path.join(copy, 'app', 'package-lock.json'), 'utf8')).toBe('mine');
  });

  it('refuses another remote', async () => {
    expect((await checkSource(copy, runCommand)).blocked).toMatch('official');
  });
});
