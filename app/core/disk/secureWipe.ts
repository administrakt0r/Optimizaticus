import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { validateSafeDeletionPath } from '../exec/pathGuard';

const CHUNK_SIZE = 1024 * 1024; // 1 MB bounded buffer
export const MAX_FREE_SPACE_WIPE_MB = 4096;

export function overwriteFileDescriptor(
  fd: number,
  totalBytes: number,
  mode: 'zero' | 'random',
): void {
  const buf = Buffer.alloc(Math.min(CHUNK_SIZE, Math.max(1, totalBytes)));
  let remaining = totalBytes;
  let offset = 0;

  while (remaining > 0) {
    const chunkLen = Math.min(buf.length, remaining);
    if (mode === 'random') {
      crypto.randomFillSync(buf, 0, chunkLen);
    } else if (offset === 0) {
      buf.fill(0, 0, chunkLen);
    }
    const written = fs.writeSync(fd, buf, 0, chunkLen, offset);
    offset += written;
    remaining -= written;
  }
  fs.fsyncSync(fd);
}

/**
 * Securely overwrites and deletes a single regular file (1-pass zero or 3-pass zero/random/zero).
 * Strictly rejects directories, symlinks, and protected system/user paths.
 */
export function secureDeleteFile(
  filePath: string,
  passes: 1 | 3 = 1,
): { ok: boolean; passes: number; bytesOverwritten: number; message: string } {
  const check = validateSafeDeletionPath(filePath);
  if (!check.allowed || !check.canonicalPath) {
    return {
      ok: false,
      passes: 0,
      bytesOverwritten: 0,
      message: `Blocked by pathGuard: ${check.reason ?? 'unsafe path'}`,
    };
  }

  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(check.canonicalPath);
  } catch (err) {
    return {
      ok: false,
      passes: 0,
      bytesOverwritten: 0,
      message: err instanceof Error ? err.message : 'File not accessible.',
    };
  }

  if (stat.isSymbolicLink() || !stat.isFile()) {
    return {
      ok: false,
      passes: 0,
      bytesOverwritten: 0,
      message: 'Secure deletion only supports regular files (not directories or symlinks).',
    };
  }

  const size = stat.size;
  const passModes: Array<'zero' | 'random'> = passes === 3 ? ['zero', 'random', 'zero'] : ['zero'];
  let fd: number | null = null;
  try {
    fd = fs.openSync(check.canonicalPath, 'r+');
    for (const mode of passModes) {
      overwriteFileDescriptor(fd, size, mode);
    }
    fs.closeSync(fd);
    fd = null;

    // Rename to random name before unlink to obscure metadata
    const dir = path.dirname(check.canonicalPath);
    const obscured = path.join(dir, `.opt_wiped_${crypto.randomBytes(6).toString('hex')}`);
    fs.renameSync(check.canonicalPath, obscured);
    fs.unlinkSync(obscured);

    return {
      ok: true,
      passes: passModes.length,
      bytesOverwritten: size * passModes.length,
      message: `Securely wiped and removed file (${passModes.length}-pass).`,
    };
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
    return {
      ok: false,
      passes: 0,
      bytesOverwritten: 0,
      message: err instanceof Error ? err.message : 'Secure wipe failed.',
    };
  }
}

/**
 * Safely wipes bounded free space in a user-selected directory by writing a temporary
 * file up to `sizeMb` (capped at 4096 MB to prevent bricking the OS drive), fsyncing,
 * and removing it immediately.
 */
export function wipeFreeSpaceBounded(
  targetDir: string,
  sizeMb: number,
  passes: 1 | 3 = 1,
): { ok: boolean; bytesWritten: number; message: string } {
  if (!Number.isInteger(sizeMb) || sizeMb < 1 || sizeMb > MAX_FREE_SPACE_WIPE_MB) {
    return {
      ok: false,
      bytesWritten: 0,
      message: `Free-space wipe size must be a whole number between 1 and ${MAX_FREE_SPACE_WIPE_MB} MB.`,
    };
  }

  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(targetDir);
  } catch (err) {
    return {
      ok: false,
      bytesWritten: 0,
      message: err instanceof Error ? err.message : 'Directory is not accessible.',
    };
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    return { ok: false, bytesWritten: 0, message: 'Target must be a real directory.' };
  }

  const totalBytes = sizeMb * 1024 * 1024;
  const tempPath = path.join(targetDir, `.optimizaticus_free_wipe_${crypto.randomBytes(6).toString('hex')}.tmp`);
  const passModes: Array<'zero' | 'random'> = passes === 3 ? ['zero', 'random', 'zero'] : ['zero'];
  let fd: number | null = null;
  try {
    fd = fs.openSync(tempPath, 'w');
    for (const mode of passModes) {
      overwriteFileDescriptor(fd, totalBytes, mode);
    }
    fs.closeSync(fd);
    fd = null;
    fs.unlinkSync(tempPath);
    return {
      ok: true,
      bytesWritten: totalBytes * passModes.length,
      message: `Wiped ${sizeMb} MB of free space (${passModes.length}-pass) and cleaned up temp file.`,
    };
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // ignore cleanup error
    }
    return {
      ok: false,
      bytesWritten: 0,
      message: err instanceof Error ? err.message : 'Free-space wipe failed.',
    };
  }
}
