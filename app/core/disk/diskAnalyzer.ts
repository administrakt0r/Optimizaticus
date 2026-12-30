import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isProtectedLargeFilePath } from '../exec/pathGuard';
import type { LargeFileCategory, LargeFileEntry, LargeFilesScanResult } from '../types';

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

const DISK_VM_EXTS = new Set(['.iso', '.img', '.vhdx', '.vhd', '.vmdk', '.vdi', '.qcow2', '.ova', '.ovf']);
const ARCHIVE_EXTS = new Set(['.zip', '.tar', '.gz', '.tgz', '.xz', '.bz2', '.7z', '.rar', '.zst', '.bak', '.sql']);
const MODEL_EXTS = new Set(['.gguf', '.safetensors', '.onnx', '.pt', '.pth', '.ckpt', '.oci']);
const INSTALLER_EXTS = new Set(['.exe', '.msi', '.deb', '.rpm', '.appimage', '.dmg', '.pkg', '.flatpak', '.snap']);
const LOG_DUMP_EXTS = new Set(['.log', '.dmp', '.mdmp', '.core', '.har', '.pcap', '.pcapng', '.crash']);
const MEDIA_EXTS = new Set(['.mp4', '.mkv', '.mov', '.avi', '.webm', '.wav', '.flac', '.raw', '.psd']);

const PSEUDO_FS_PREFIXES = ['/proc', '/sys', '/dev', '/run', '/snap'];

export function classifyLargeFileCategory(filePath: string): LargeFileCategory {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tar.xz') || lower.endsWith('.tar.bz2') || lower.endsWith('.tar.zst')) {
    return 'archive';
  }
  const ext = path.extname(lower);
  if (DISK_VM_EXTS.has(ext)) return 'disk_vm';
  if (ARCHIVE_EXTS.has(ext)) return 'archive';
  if (MODEL_EXTS.has(ext)) return 'container_model';
  if (INSTALLER_EXTS.has(ext)) return 'installer';
  if (LOG_DUMP_EXTS.has(ext)) return 'log_dump';
  if (MEDIA_EXTS.has(ext)) return 'media';
  return 'other';
}

function shouldSkipPseudoFs(dirPath: string): boolean {
  if (process.platform === 'win32') return false;
  const norm = path.posix.normalize(dirPath);
  return PSEUDO_FS_PREFIXES.some((prefix) => norm === prefix || norm.startsWith(`${prefix}/`));
}

/**
 * Asynchronously scans a directory tree and returns the largest files sorted
 * descending by byte size, annotated with category and pathGuard protection flags.
 */
export async function findLargestFiles(
  rootDir: string,
  options: {
    limit?: number;
    minSizeBytes?: number;
    maxEntries?: number;
    platform?: NodeJS.Platform;
    onProgress?: (p: { scannedDirs: number; scannedFiles: number; currentDir: string }) => void;
  } = {},
): Promise<LargeFilesScanResult> {
  const limit = Math.max(1, Math.min(options.limit ?? 100, 500));
  const minSizeBytes = options.minSizeBytes ?? 25 * 1024 * 1024;
  const maxEntries = options.maxEntries ?? 250_000;
  const platform = options.platform ?? process.platform;

  const stack: string[] = [rootDir];
  const candidates: Array<{ path: string; name: string; sizeBytes: number; modifiedAtMs: number }> = [];
  let scannedDirs = 0;
  let scannedFiles = 0;
  let truncated = false;
  let lastProgressEmit = 0;

  while (stack.length > 0 && !truncated) {
    const dir = stack.pop()!;
    if (shouldSkipPseudoFs(dir)) continue;
    scannedDirs += 1;

    if (scannedDirs % 150 === 0) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }

    if (options.onProgress && (scannedDirs - lastProgressEmit >= 40 || scannedDirs === 1)) {
      lastProgressEmit = scannedDirs;
      options.onProgress({ scannedDirs, scannedFiles, currentDir: dir });
    }

    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (scannedFiles >= maxEntries) {
        truncated = true;
        break;
      }
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        if (!shouldSkipPseudoFs(full)) {
          stack.push(full);
        }
      } else if (entry.isFile()) {
        scannedFiles += 1;
        try {
          const st = await fs.promises.stat(full);
          if (st.size >= minSizeBytes) {
            candidates.push({
              path: full,
              name: entry.name,
              sizeBytes: st.size,
              modifiedAtMs: st.mtimeMs,
            });
            // Keep bounded memory if huge trees have many files above threshold
            if (candidates.length > limit * 4) {
              candidates.sort((a, b) => b.sizeBytes - a.sizeBytes);
              candidates.length = limit * 2;
            }
          }
        } catch {
          // skip unreadable file
        }
      }
    }
  }

  candidates.sort((a, b) => b.sizeBytes - a.sizeBytes);
  const top = candidates.slice(0, limit);

  const files: LargeFileEntry[] = top.map((c) => {
    const prot = isProtectedLargeFilePath(c.path, platform);
    return {
      path: c.path,
      name: c.name,
      extension: path.extname(c.name).toLowerCase(),
      sizeBytes: c.sizeBytes,
      modifiedAtMs: c.modifiedAtMs,
      category: classifyLargeFileCategory(c.path),
      protectedReason: prot.protected ? prot.reason : undefined,
    };
  });

  if (options.onProgress) {
    options.onProgress({ scannedDirs, scannedFiles, currentDir: rootDir });
  }

  return { rootDir, scannedFiles, scannedDirs, truncated, files };
}
