import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeDirectoryUsage, findDuplicateFiles } from '../core/disk/diskAnalyzer';

const tmpDirs: string[] = [];
function makeTmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-disk-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('diskAnalyzer', () => {
  it('maps top directory/file usage and identifies duplicate files by SHA-256', async () => {
    const root = makeTmp();
    const subA = path.join(root, 'a');
    const subB = path.join(root, 'b');
    fs.mkdirSync(subA);
    fs.mkdirSync(subB);

    const dupContent = Buffer.alloc(2048, 'X');
    const uniqueContent = Buffer.alloc(4096, 'Y');

    fs.writeFileSync(path.join(subA, 'copy1.bin'), dupContent);
    fs.writeFileSync(path.join(subB, 'copy2.bin'), dupContent);
    fs.writeFileSync(path.join(subA, 'big.bin'), uniqueContent);

    const analysis = analyzeDirectoryUsage(root);
    expect(analysis.scannedFiles).toBe(3);
    expect(analysis.totalBytes).toBe(2048 + 2048 + 4096);
    expect(analysis.topEntries[0].name).toBe('a');

    const dupes = await findDuplicateFiles(root, { minSizeBytes: 1024 });
    expect(dupes.groups).toHaveLength(1);
    expect(dupes.groups[0].files).toHaveLength(2);
    expect(dupes.totalReclaimableBytes).toBe(2048);
  });
});
