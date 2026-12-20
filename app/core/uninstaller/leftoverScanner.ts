import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getSafeDirectorySizeBytes, validateSafeDeletionPath } from '../exec/pathGuard';
import { safeExecFile } from '../exec/safeExec';
import type { LeftoverItem } from '../types';

/**
 * BCU-style dry-run leftover/orphan scanner.
 * Scans only well-scoped user/system app-data directories and validates every candidate
 * through `validateSafeDeletionPath` before returning it to the UI.
 */
export async function scanLeftoversForApp(appName: string): Promise<LeftoverItem[]> {
  const sanitized = appName.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (sanitized.length < 2) return [];

  const results: LeftoverItem[] = [];
  const home = os.homedir();

  const candidateRoots =
    process.platform === 'win32'
      ? [
          process.env.APPDATA || path.join(home, 'AppData', 'Roaming'),
          process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'),
        ]
      : [
          path.join(home, '.config'),
          path.join(home, '.local', 'share'),
          path.join(home, '.cache'),
        ];

  for (const root of candidateRoots) {
    if (!fs.existsSync(root)) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const lower = entry.name.toLowerCase();
      const matches =
        sanitized.length < 4
          ? lower === sanitized ||
            lower.startsWith(`${sanitized}-`) ||
            lower.startsWith(`${sanitized}_`) ||
            lower.startsWith(`${sanitized}.`)
          : lower === sanitized || lower.startsWith(`${sanitized}-`) || lower.includes(sanitized);
      if (matches) {
        const fullPath = path.join(root, entry.name);
        const check = validateSafeDeletionPath(fullPath);
        if (!check.allowed || !check.canonicalPath) continue;

        results.push({
          id: `leftover:${fullPath}`,
          appName,
          path: check.canonicalPath,
          kind: entry.isDirectory() ? 'directory' : 'file',
          sizeBytes: getSafeDirectorySizeBytes(check.canonicalPath),
          safeToDelete: true,
          reason: `Matches uninstalled app "${appName}" in ${path.basename(root)}`,
        });
      }
    }
  }

  // On Linux, also detect residual `rc` (removed-but-config-remains) dpkg packages
  if (process.platform === 'linux') {
    const dpkg = await safeExecFile('dpkg-query', ['-W', '-f=${Package}\t${db:Status-Abbrev}\n'], { timeoutMs: 5000 });
    if (dpkg.ok) {
      for (const line of dpkg.stdout.split(/\r?\n/)) {
        const [pkg, status] = line.split('\t');
        if (pkg && status?.startsWith('rc') && pkg.toLowerCase().includes(sanitized)) {
          results.push({
            id: `dpkg-rc:${pkg}`,
            appName: pkg,
            path: `/etc/${pkg} (dpkg rc state)`,
            kind: 'config_residue',
            sizeBytes: 0,
            safeToDelete: true,
            reason: 'Residual dpkg configuration files (package removed, configs left behind)',
          });
        }
      }
    }
  }

  return results;
}

export function deleteVerifiedLeftovers(items: LeftoverItem[]): {
  deletedIds: string[];
  errors: string[];
  freedBytes: number;
} {
  const deletedIds: string[] = [];
  const errors: string[] = [];
  let freedBytes = 0;

  for (const item of items) {
    if (item.kind === 'config_residue' || item.kind === 'registry_key') {
      continue;
    }
    if (!item.safeToDelete) {
      errors.push(`Blocked ${item.path}: marked unsafe to delete.`);
      continue;
    }
    const check = validateSafeDeletionPath(item.path);
    if (!check.allowed || !check.canonicalPath) {
      errors.push(`Blocked ${item.path}: ${check.reason}`);
      continue;
    }
    try {
      const size = getSafeDirectorySizeBytes(check.canonicalPath);
      fs.rmSync(check.canonicalPath, { recursive: true, force: true });
      deletedIds.push(item.id);
      freedBytes += size;
    } catch (err) {
      errors.push(`Failed ${item.path}: ${String(err)}`);
    }
  }

  return { deletedIds, errors, freedBytes };
}
