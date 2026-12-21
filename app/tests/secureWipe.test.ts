import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  MAX_FREE_SPACE_WIPE_MB,
  secureDeleteFile,
  wipeFreeSpaceBounded,
} from '../core/disk/secureWipe';

const tmpDirs: string[] = [];
function makeTmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-wipe-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('secureWipe', () => {
  it('blocks protected system paths', () => {
    const res = secureDeleteFile('/etc/hosts', 1);
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/pathGuard/i);
  });

  it('overwrites and removes a regular temp file (3-pass)', () => {
    const dir = makeTmp();
    const target = path.join(dir, 'secret.txt');
    const payload = Buffer.alloc(4096, 'S');
    fs.writeFileSync(target, payload);

    const res = secureDeleteFile(target, 3);
    expect(res.ok).toBe(true);
    expect(res.passes).toBe(3);
    expect(res.bytesOverwritten).toBe(4096 * 3);
    expect(fs.existsSync(target)).toBe(false);
  });

  it('refuses invalid free-space wipe bounds and cleans up temp file on success', () => {
    const dir = makeTmp();
    expect(wipeFreeSpaceBounded(dir, 0, 1).ok).toBe(false);
    expect(wipeFreeSpaceBounded(dir, MAX_FREE_SPACE_WIPE_MB + 1, 1).ok).toBe(false);

    const ok = wipeFreeSpaceBounded(dir, 1, 1);
    expect(ok.ok).toBe(true);
    expect(ok.bytesWritten).toBe(1024 * 1024);
    expect(fs.readdirSync(dir)).toHaveLength(0);
  });
});
