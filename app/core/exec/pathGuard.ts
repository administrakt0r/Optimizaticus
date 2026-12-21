import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PROTECTED_UNIX_PREFIXES = new Set([
  '/',
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/home',
  '/lib',
  '/lib32',
  '/lib64',
  '/media',
  '/mnt',
  '/opt',
  '/proc',
  '/root',
  '/run',
  '/sbin',
  '/snap',
  '/srv',
  '/sys',
  '/tmp',
  '/usr',
  '/usr/bin',
  '/usr/lib',
  '/usr/local',
  '/usr/share',
  '/var',
  '/var/lib',
  '/var/log',
]);

const PROTECTED_WIN_EXACT = new Set([
  'c:\\',
  'c:\\windows',
  'c:\\windows\\system32',
  'c:\\windows\\syswow64',
  'c:\\program files',
  'c:\\program files (x86)',
  'c:\\programdata',
  'c:\\users',
]);

export interface PathValidationResult {
  allowed: boolean;
  canonicalPath?: string;
  reason?: string;
}

/**
 * Validates that a candidate filesystem path is safe to inspect or delete as an
 * application leftover or cache directory. Rejects relative paths, traversal,
 * UNC paths, symlinks, OS roots, and user home roots.
 */
export function validateSafeDeletionPath(
  candidatePath: string,
  platform: NodeJS.Platform = process.platform,
): PathValidationResult {
  if (!candidatePath || typeof candidatePath !== 'string') {
    return { allowed: false, reason: 'Empty or non-string path' };
  }

  const trimmed = candidatePath.trim();
  if (trimmed.includes('\0')) {
    return { allowed: false, reason: 'Null byte detected in path' };
  }

  if (trimmed.startsWith('\\\\') || trimmed.startsWith('//')) {
    return { allowed: false, reason: 'UNC/network paths are forbidden' };
  }

  if (trimmed.split(/[\\/]+/).includes('..')) {
    return { allowed: false, reason: 'Parent traversal (..) is forbidden' };
  }

  if (platform === 'win32') {
    if (!/^[A-Za-z]:\\/.test(trimmed)) {
      return { allowed: false, reason: 'Path must be an absolute Windows drive path' };
    }
    const normalized = path.win32.normalize(trimmed).replace(/\\+$/, '').toLowerCase();
    if (PROTECTED_WIN_EXACT.has(normalized) || /^[a-z]:$/.test(normalized)) {
      return { allowed: false, reason: 'Protected Windows root or system directory' };
    }

    const userHome = os.homedir().replace(/\\+$/, '').toLowerCase();
    if (normalized === userHome || normalized === `${userHome}\\appdata` || normalized === `${userHome}\\appdata\\local` || normalized === `${userHome}\\appdata\\roaming`) {
      return { allowed: false, reason: 'Protected user profile/AppData root' };
    }

    // Must have at least 3 segments after drive letter (e.g. C:\Users\alice\AppData\Local\Foo)
    const segments = normalized.split('\\').filter(Boolean);
    if (segments.length < 4) {
      return { allowed: false, reason: 'Path depth too shallow for safe deletion' };
    }
  } else {
    if (!path.posix.isAbsolute(trimmed)) {
      return { allowed: false, reason: 'Path must be absolute' };
    }
    const normalized = path.posix.normalize(trimmed).replace(/\/+$/, '') || '/';
    if (PROTECTED_UNIX_PREFIXES.has(normalized)) {
      return { allowed: false, reason: 'Protected system root directory' };
    }

    const home = os.homedir().replace(/\/+$/, '');
    const protectedUserRoots = new Set([
      home,
      `${home}/.config`,
      `${home}/.local`,
      `${home}/.local/share`,
      `${home}/.cache`,
      `${home}/Desktop`,
      `${home}/Documents`,
      `${home}/Downloads`,
    ]);
    if (protectedUserRoots.has(normalized)) {
      return { allowed: false, reason: 'Protected user home or XDG root directory' };
    }

    const segments = normalized.split('/').filter(Boolean);
    if (segments.length < 3) {
      return { allowed: false, reason: 'Path depth too shallow for safe deletion' };
    }
  }

  // Verify on disk that it is not a symlink or junction if it exists
  try {
    const stat = fs.lstatSync(trimmed);
    if (stat.isSymbolicLink()) {
      return { allowed: false, reason: 'Refusing to follow or delete symbolic link' };
    }
    const real = fs.realpathSync(trimmed);
    const normReal =
      platform === 'win32'
        ? real.replace(/\\+$/, '').toLowerCase()
        : real.replace(/\/+$/, '') || '/';
    if (PROTECTED_UNIX_PREFIXES.has(normReal) || PROTECTED_WIN_EXACT.has(normReal)) {
      return { allowed: false, reason: 'Resolved realpath points to protected root' };
    }
    return { allowed: true, canonicalPath: real };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      // Allow validation of non-existent paths in unit tests or pre-checks
      return { allowed: true, canonicalPath: trimmed };
    }
    return { allowed: false, reason: `Filesystem check failed: ${String(err)}` };
  }
}

/**
 * Computes directory size safely without crossing symlinks or throwing on unreadable entries.
 */
export function getSafeDirectorySizeBytes(targetPath: string, maxDepth = 6): number {
  const check = validateSafeDeletionPath(targetPath);
  if (!check.allowed || !check.canonicalPath) return 0;

  let total = 0;
  const walk = (dir: string, depth: number): void => {
    if (depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          // ignore unreadable files
        }
      } else if (entry.isDirectory()) {
        walk(full, depth + 1);
      }
    }
  };

  try {
    const st = fs.lstatSync(check.canonicalPath);
    if (st.isSymbolicLink()) return 0;
    if (st.isFile()) return st.size;
    if (st.isDirectory()) walk(check.canonicalPath, 0);
  } catch {
    return 0;
  }
  return total;
}
