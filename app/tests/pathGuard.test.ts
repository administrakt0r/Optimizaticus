import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { validateSafeDeletionPath } from '../core/exec/pathGuard';

const tempDirs: string[] = [];

afterEach(() => {
  for (const d of tempDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('pathGuard security boundary', () => {
  it('rejects root and critical Linux system paths', () => {
    for (const p of ['/', '/bin', '/etc', '/usr', '/usr/bin', '/var', '/home']) {
      expect(validateSafeDeletionPath(p, 'linux').allowed).toBe(false);
    }
  });

  it('rejects user home and XDG root directories', () => {
    const home = os.homedir();
    expect(validateSafeDeletionPath(home, 'linux').allowed).toBe(false);
    expect(validateSafeDeletionPath(path.join(home, '.config'), 'linux').allowed).toBe(false);
    expect(validateSafeDeletionPath(path.join(home, '.cache'), 'linux').allowed).toBe(false);
  });

  it('rejects parent traversal, null bytes, and UNC paths', () => {
    expect(validateSafeDeletionPath('/home/alice/.config/../.ssh', 'linux').allowed).toBe(false);
    expect(validateSafeDeletionPath('/tmp/app\0evil', 'linux').allowed).toBe(false);
    expect(validateSafeDeletionPath('\\\\evil-server\\share\\foo', 'win32').allowed).toBe(false);
  });

  it('rejects Windows system roots', () => {
    expect(validateSafeDeletionPath('C:\\Windows', 'win32').allowed).toBe(false);
    expect(validateSafeDeletionPath('C:\\Program Files', 'win32').allowed).toBe(false);
  });

  it('rejects symbolic links on disk', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-pg-'));
    tempDirs.push(tmp);
    const target = path.join(tmp, 'real-dir');
    const link = path.join(tmp, 'sym-dir');
    fs.mkdirSync(target);
    fs.symlinkSync(target, link);
    const res = validateSafeDeletionPath(link, 'linux');
    expect(res.allowed).toBe(false);
    expect(res.reason).toMatch(/symbolic link/i);
  });

  it('allows legitimate deep app leftover directory', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-pg-'));
    tempDirs.push(tmp);
    const appCache = path.join(tmp, 'some-uninstalled-app-cache');
    fs.mkdirSync(appCache);
    const res = validateSafeDeletionPath(appCache, 'linux');
    expect(res.allowed).toBe(true);
  });
});
