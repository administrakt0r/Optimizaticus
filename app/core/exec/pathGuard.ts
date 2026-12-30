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

const SENSITIVE_USER_SUBDIRS = [
  '.ssh',
  '.gnupg',
  '.aws',
  '.kube',
  '.password-store',
  '.local/share/keyrings',
  '.config/optimizaticus',
  '.local/share/optimizaticus',
];

function isSensitiveUserPath(normalized: string, home: string, platform: NodeJS.Platform): boolean {
  const sep = platform === 'win32' ? '\\' : '/';
  const normHome = (platform === 'win32' ? home.toLowerCase() : home).replace(/[\\/]+$/, '');
  for (const rel of SENSITIVE_USER_SUBDIRS) {
    const relNorm = platform === 'win32' ? rel.replace(/\//g, '\\').toLowerCase() : rel;
    const prefix = `${normHome}${sep}${relNorm}`;
    if (normalized === prefix || normalized.startsWith(`${prefix}${sep}`)) {
      return true;
    }
  }
  if (platform === 'win32') {
    const winAppData = `${normHome}\\appdata\\roaming\\optimizaticus`;
    const winLocalData = `${normHome}\\appdata\\local\\optimizaticus`;
    if (
      normalized === winAppData ||
      normalized.startsWith(`${winAppData}\\`) ||
      normalized === winLocalData ||
      normalized.startsWith(`${winLocalData}\\`)
    ) {
      return true;
    }
  }
  return false;
}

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

    if (isSensitiveUserPath(normalized, os.homedir(), 'win32')) {
      return { allowed: false, reason: 'Protected sensitive user credential or app data directory' };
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
    if (isSensitiveUserPath(normalized, home, 'linux')) {
      return { allowed: false, reason: 'Protected sensitive user credential or app data directory' };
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

const PROTECTED_LARGE_FILE_UNIX_DIRS = [
  '/usr',
  '/bin',
  '/sbin',
  '/lib',
  '/lib32',
  '/lib64',
  '/boot',
  '/etc',
  '/proc',
  '/sys',
  '/dev',
  '/var/lib',
];

const PROTECTED_LARGE_FILE_WIN_DIRS = [
  'c:\\windows',
  'c:\\program files',
  'c:\\program files (x86)',
];

const PROTECTED_SWAP_BASENAMES = new Set([
  'swapfile',
  'swapfile.img',
  'pagefile.sys',
  'hiberfil.sys',
  'swapfile.sys',
]);

/**
 * Checks whether an individual file is protected from large-file purging.
 * Blocks OS system directories, active swap/hibernation files, sensitive user
 * credential folders (.ssh, .gnupg, .aws, .kube, keyrings), and Optimizaticus
 * data while allowing user-owned files (e.g. ~/Downloads/ubuntu.iso).
 */
export function isProtectedLargeFilePath(
  candidatePath: string,
  platform: NodeJS.Platform = process.platform,
): { protected: boolean; reason?: string } {
  if (!candidatePath || typeof candidatePath !== 'string') {
    return { protected: true, reason: 'Empty or invalid path' };
  }
  const trimmed = candidatePath.trim();
  if (trimmed.includes('\0')) {
    return { protected: true, reason: 'Null byte detected in path' };
  }
  if (trimmed.startsWith('\\\\') || trimmed.startsWith('//')) {
    return { protected: true, reason: 'UNC/network paths are protected' };
  }
  if (trimmed.split(/[\\/]+/).includes('..')) {
    return { protected: true, reason: 'Parent traversal (..) is forbidden' };
  }

  const baseCheck = validateSafeDeletionPath(trimmed, platform);
  if (!baseCheck.allowed) {
    return { protected: true, reason: baseCheck.reason ?? 'Blocked by pathGuard' };
  }

  if (platform === 'win32') {
    const normalized = path.win32.normalize(trimmed).replace(/\\+$/, '').toLowerCase();
    const base = path.win32.basename(normalized);
    if (PROTECTED_SWAP_BASENAMES.has(base)) {
      return { protected: true, reason: 'System swap or hibernation file' };
    }
    for (const dir of PROTECTED_LARGE_FILE_WIN_DIRS) {
      if (normalized === dir || normalized.startsWith(`${dir}\\`)) {
        return { protected: true, reason: `System directory (${dir})` };
      }
    }
    if (isSensitiveUserPath(normalized, os.homedir(), 'win32')) {
      return { protected: true, reason: 'Sensitive user credential or app data file' };
    }
  } else {
    const normalized = path.posix.normalize(trimmed).replace(/\/+$/, '') || '/';
    const base = path.posix.basename(normalized).toLowerCase();
    if (PROTECTED_SWAP_BASENAMES.has(base) && path.posix.dirname(normalized) === '/') {
      return { protected: true, reason: 'System swap file' };
    }
    for (const dir of PROTECTED_LARGE_FILE_UNIX_DIRS) {
      if (normalized === dir || normalized.startsWith(`${dir}/`)) {
        return { protected: true, reason: `System directory (${dir})` };
      }
    }
    if (isSensitiveUserPath(normalized, os.homedir(), 'linux')) {
      return { protected: true, reason: 'Sensitive user credential or app data file' };
    }
  }

  return { protected: false };
}
