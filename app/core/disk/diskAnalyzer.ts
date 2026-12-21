import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface DiskEntry {
  path: string;
  name: string;
  sizeBytes: number;
  kind: 'file' | 'directory';
  percentOfTotal: number;
}

export interface DiskAnalysisResult {
  rootDir: string;
  totalBytes: number;
  scannedFiles: number;
  truncated: boolean;
  topEntries: DiskEntry[];
}

export interface DuplicateGroup {
  hash: string;
  sizeBytes: number;
  reclaimableBytes: number;
  files: string[];
}

export interface DuplicateScanResult {
  rootDir: string;
  scannedFiles: number;
  groups: DuplicateGroup[];
  totalReclaimableBytes: number;
  truncated: boolean;
}

export function analyzeDirectoryUsage(
  rootDir: string,
  options: { maxDepth?: number; maxEntries?: number; topN?: number } = {},
): DiskAnalysisResult {
  const maxDepth = options.maxDepth ?? 4;
  const maxEntries = options.maxEntries ?? 20_000;
  const topN = options.topN ?? 15;

  const childSizes = new Map<string, { name: string; sizeBytes: number; kind: 'file' | 'directory' }>();
  let totalBytes = 0;
  let scannedFiles = 0;
  let truncated = false;

  const walk = (dir: string, depth: number, topKey?: string): void => {
    if (truncated || depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (scannedFiles >= maxEntries) {
        truncated = true;
        return;
      }
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      const key = topKey ?? full;

      if (entry.isFile()) {
        try {
          const size = fs.statSync(full).size;
          scannedFiles += 1;
          totalBytes += size;
          const prev = childSizes.get(key) ?? {
            name: topKey ? path.basename(topKey) : entry.name,
            sizeBytes: 0,
            kind: topKey ? 'directory' : 'file',
          };
          prev.sizeBytes += size;
          childSizes.set(key, prev);
        } catch {
          // ignore unreadable
        }
      } else if (entry.isDirectory()) {
        if (!childSizes.has(key)) {
          childSizes.set(key, {
            name: topKey ? path.basename(topKey) : entry.name,
            sizeBytes: 0,
            kind: 'directory',
          });
        }
        walk(full, depth + 1, key);
      }
    }
  };

  walk(rootDir, 0);

  const topEntries: DiskEntry[] = Array.from(childSizes.entries())
    .map(([p, meta]) => ({
      path: p,
      name: meta.name,
      sizeBytes: meta.sizeBytes,
      kind: meta.kind,
      percentOfTotal: totalBytes > 0 ? Math.round((meta.sizeBytes / totalBytes) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
    .slice(0, topN);

  return { rootDir, totalBytes, scannedFiles, truncated, topEntries };
}

function hashFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath, { highWaterMark: 256 * 1024 });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export async function findDuplicateFiles(
  rootDir: string,
  options: { maxDepth?: number; minSizeBytes?: number; maxFiles?: number } = {},
): Promise<DuplicateScanResult> {
  const maxDepth = options.maxDepth ?? 4;
  const minSizeBytes = options.minSizeBytes ?? 1024;
  const maxFiles = options.maxFiles ?? 10_000;

  const bySize = new Map<number, string[]>();
  let scannedFiles = 0;
  let truncated = false;

  const walk = (dir: string, depth: number): void => {
    if (truncated || depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (scannedFiles >= maxFiles) {
        truncated = true;
        return;
      }
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isFile()) {
        try {
          const size = fs.statSync(full).size;
          scannedFiles += 1;
          if (size >= minSizeBytes) {
            const list = bySize.get(size) ?? [];
            list.push(full);
            bySize.set(size, list);
          }
        } catch {
          // ignore unreadable
        }
      } else if (entry.isDirectory()) {
        walk(full, depth + 1);
      }
    }
  };

  walk(rootDir, 0);

  const groups: DuplicateGroup[] = [];
  let totalReclaimableBytes = 0;

  for (const [sizeBytes, files] of bySize.entries()) {
    if (files.length < 2) continue;
    const byHash = new Map<string, string[]>();
    for (const file of files) {
      try {
        const digest = await hashFileSha256(file);
        const list = byHash.get(digest) ?? [];
        list.push(file);
        byHash.set(digest, list);
      } catch {
        // skip unreadable file
      }
    }
    for (const [hash, matched] of byHash.entries()) {
      if (matched.length < 2) continue;
      const reclaimableBytes = sizeBytes * (matched.length - 1);
      totalReclaimableBytes += reclaimableBytes;
      groups.push({ hash, sizeBytes, reclaimableBytes, files: matched.sort() });
    }
  }

  groups.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes);
  return { rootDir, scannedFiles, groups, totalReclaimableBytes, truncated };
}
