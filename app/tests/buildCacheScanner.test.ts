import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { scanProjectBuildArtifacts } from '../core/disk/buildCacheScanner';

const tmpDirs: string[] = [];

function makeTmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-build-scan-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('buildCacheScanner', () => {
  it('detects manifest-verified build artifacts and skips generic unverified folders', async () => {
    const root = makeTmp();

    // Real Rust project with Cargo.toml + target
    const rustProj = path.join(root, 'my-rust-app');
    fs.mkdirSync(path.join(rustProj, 'target'), { recursive: true });
    fs.writeFileSync(path.join(rustProj, 'Cargo.toml'), '[package]\nname="demo"\n');
    fs.writeFileSync(path.join(rustProj, 'target', 'debug.bin'), Buffer.alloc(4096, 1));

    // Unrelated folder named "target" WITHOUT manifest -> MUST be ignored
    const randomFolder = path.join(root, 'photos-folder');
    fs.mkdirSync(path.join(randomFolder, 'target'), { recursive: true });
    fs.writeFileSync(path.join(randomFolder, 'target', 'vacation.jpg'), Buffer.alloc(2048, 2));

    // Node project with nested node_modules -> outer detected, inner NOT double counted
    const nodeProj = path.join(root, 'my-node-app');
    fs.mkdirSync(path.join(nodeProj, 'node_modules', 'pkg', 'node_modules', 'nested'), { recursive: true });
    fs.writeFileSync(path.join(nodeProj, 'package.json'), '{"name":"demo"}');
    fs.writeFileSync(path.join(nodeProj, 'node_modules', 'lib.js'), Buffer.alloc(8192, 3));

    const found = await scanProjectBuildArtifacts(root, 4);
    const paths = found.map((f) => f.path);

    expect(paths).toContain(path.join(rustProj, 'target'));
    expect(paths).toContain(path.join(nodeProj, 'node_modules'));
    expect(paths).not.toContain(path.join(randomFolder, 'target'));
    expect(paths).not.toContain(path.join(nodeProj, 'node_modules', 'pkg', 'node_modules'));
    expect(found[0].sizeBytes).toBeGreaterThanOrEqual(8192);
  });
});
