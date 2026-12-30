import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { classifyLargeFileCategory, findLargestFiles } from '../core/disk/diskAnalyzer';
import { isProtectedLargeFilePath } from '../core/exec/pathGuard';

const tmpDirs: string[] = [];

function makeTmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-largest-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('largestFiles & pathGuard', () => {
  it('classifies file categories accurately', () => {
    expect(classifyLargeFileCategory('/home/u/ubuntu.iso')).toBe('disk_vm');
    expect(classifyLargeFileCategory('/home/u/backup.tar.gz')).toBe('archive');
    expect(classifyLargeFileCategory('/home/u/model.gguf')).toBe('container_model');
    expect(classifyLargeFileCategory('/home/u/Optimizaticus.AppImage')).toBe('installer');
    expect(classifyLargeFileCategory('/home/u/app.log')).toBe('log_dump');
    expect(classifyLargeFileCategory('/home/u/video.mkv')).toBe('media');
    expect(classifyLargeFileCategory('/home/u/notes.txt')).toBe('other');
  });

  it('sorts largest files descending and respects minSizeBytes', async () => {
    const root = makeTmp();
    fs.writeFileSync(path.join(root, 'small.txt'), Buffer.alloc(100));
    fs.writeFileSync(path.join(root, 'medium.zip'), Buffer.alloc(4096));
    fs.writeFileSync(path.join(root, 'large.iso'), Buffer.alloc(16384));

    const res = await findLargestFiles(root, { minSizeBytes: 1024, limit: 10 });
    expect(res.files).toHaveLength(2);
    expect(res.files[0].name).toBe('large.iso');
    expect(res.files[0].category).toBe('disk_vm');
    expect(res.files[1].name).toBe('medium.zip');
    expect(res.files[1].category).toBe('archive');
  });

  it('blocks protected OS and sensitive user credential paths', () => {
    expect(isProtectedLargeFilePath('/etc/passwd', 'linux').protected).toBe(true);
    expect(isProtectedLargeFilePath('/swapfile', 'linux').protected).toBe(true);
    expect(isProtectedLargeFilePath(path.join(os.homedir(), '.ssh', 'id_rsa'), 'linux').protected).toBe(true);
    expect(isProtectedLargeFilePath(path.join(os.homedir(), '.gnupg', 'secring.gpg'), 'linux').protected).toBe(true);
    expect(isProtectedLargeFilePath('C:\\Windows\\System32\\kernel32.dll', 'win32').protected).toBe(true);
    expect(isProtectedLargeFilePath('C:\\pagefile.sys', 'win32').protected).toBe(true);
  });
});
