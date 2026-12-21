import { safeExecFile } from '../exec/safeExec';
import type { PlatformId } from '../types';

export type SystemRestoreProvider = 'windows_vss' | 'timeshift' | 'snapper' | 'none';

export interface SystemRestorePoint {
  id: string;
  description: string;
  createdAt: string;
  provider: SystemRestoreProvider;
  kind?: string;
}

export interface SystemRestoreListResult {
  platform: PlatformId;
  provider: SystemRestoreProvider;
  points: SystemRestorePoint[];
  notes: string[];
}

const SAFE_RESTORE_ID_RE = /^[a-zA-Z0-9._:{}-]{1,100}$/;

export function parseWindowsRestorePointsJson(jsonText: string): SystemRestorePoint[] {
  if (!jsonText.trim()) return [];
  try {
    const parsed = JSON.parse(jsonText) as unknown;
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    const points: SystemRestorePoint[] = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      const seq = String(r.SequenceNumber ?? '').trim();
      if (!seq) continue;
      points.push({
        id: seq,
        description: String(r.Description ?? 'Windows Restore Point'),
        createdAt: String(r.CreationTime ?? ''),
        provider: 'windows_vss',
        kind: String(r.RestorePointType ?? 'SYSTEM'),
      });
    }
    return points;
  } catch {
    return [];
  }
}

export function parseTimeshiftList(output: string): SystemRestorePoint[] {
  const points: SystemRestorePoint[] = [];
  for (const raw of output.split(/\r?\n/)) {
    // Example row: 0    >  2026-12-20_18-00-00  O  Before update
    const match = raw.trim().match(/^\d+\s+>\s+([0-9_-]+)\s+(\S+)\s*(.*)$/);
    if (!match) continue;
    points.push({
      id: match[1],
      createdAt: match[1],
      kind: match[2],
      description: match[3]?.trim() || 'Timeshift snapshot',
      provider: 'timeshift',
    });
  }
  return points;
}

export function parseSnapperList(output: string): SystemRestorePoint[] {
  const points: SystemRestorePoint[] = [];
  for (const raw of output.split(/\r?\n/)) {
    const match = raw.trim().match(/^(\d+)\s*\|\s*(\S+)\s*\|\s*\S*\s*\|\s*([^|]+)\|\s*\S+\s*\|\s*\S*\s*\|\s*(.*)$/);
    if (!match || match[1] === '0') continue;
    points.push({
      id: match[1],
      kind: match[2],
      createdAt: match[3].trim(),
      description: match[4].trim() || 'Snapper snapshot',
      provider: 'snapper',
    });
  }
  return points;
}

export async function listSystemRestorePoints(
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<SystemRestoreListResult> {
  if (platform === 'win32') {
    const res = await safeExecFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-ComputerRestorePoint -ErrorAction Stop | Select-Object SequenceNumber,Description,CreationTime,RestorePointType | ConvertTo-Json -Compress',
      ],
      { timeoutMs: 20_000 },
    );
    if (res.ok && res.stdout.trim()) {
      return {
        platform,
        provider: 'windows_vss',
        points: parseWindowsRestorePointsJson(res.stdout),
        notes: [],
      };
    }
    return {
      platform,
      provider: 'windows_vss',
      points: [],
      notes: [res.stderr || 'Administrator privileges or System Restore enabled are required to list restore points.'],
    };
  }

  const ts = await safeExecFile('timeshift', ['--list'], { timeoutMs: 12_000 });
  if (ts.ok && ts.stdout) {
    return {
      platform,
      provider: 'timeshift',
      points: parseTimeshiftList(ts.stdout),
      notes: [],
    };
  }

  const sn = await safeExecFile('snapper', ['list'], { timeoutMs: 12_000 });
  if (sn.ok && sn.stdout) {
    return {
      platform,
      provider: 'snapper',
      points: parseSnapperList(sn.stdout),
      notes: [],
    };
  }

  return {
    platform,
    provider: 'none',
    points: [],
    notes: [
      'No OS-level restore manager (Timeshift or Snapper) was detected. Use Backups & Rollback for Optimizaticus snapshots.',
    ],
  };
}

export async function createSystemRestorePoint(
  description: string,
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<{ ok: boolean; message: string }> {
  const cleanDesc = description.replace(/[^\w .:-]/g, '').trim().slice(0, 80) || 'Optimizaticus Restore Point';
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

  if (platform === 'win32') {
    const res = await safeExecFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Checkpoint-Computer -Description '${cleanDesc}' -RestorePointType MODIFY_SETTINGS -ErrorAction Stop`,
      ],
      { timeoutMs: 60_000 },
    );
    return res.ok
      ? { ok: true, message: `Created Windows restore point "${cleanDesc}".` }
      : { ok: false, message: res.stderr || res.stdout || 'Failed to create restore point (requires Admin).' };
  }

  const cmd = isRoot ? 'timeshift' : 'pkexec';
  const args = isRoot
    ? ['--create', '--comments', cleanDesc]
    : ['timeshift', '--create', '--comments', cleanDesc];
  const res = await safeExecFile(cmd, args, { timeoutMs: 120_000 });
  return res.ok
    ? { ok: true, message: `Created Timeshift snapshot "${cleanDesc}".` }
    : { ok: false, message: res.stderr || res.stdout || 'Timeshift is unavailable or elevation was cancelled.' };
}

export async function deleteSystemRestorePoint(
  id: string,
  provider: SystemRestoreProvider,
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<{ ok: boolean; message: string }> {
  if (!SAFE_RESTORE_ID_RE.test(id)) {
    return { ok: false, message: 'Invalid restore point identifier.' };
  }

  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

  if (platform === 'win32' || provider === 'windows_vss') {
    if (!/^\{?[0-9a-fA-F-]+\}?$/.test(id) && !/^\d+$/.test(id)) {
      return { ok: false, message: 'Invalid Windows shadow/restore identifier.' };
    }
    const res = await safeExecFile('vssadmin.exe', ['delete', 'shadows', `/Shadow=${id}`, '/quiet'], {
      timeoutMs: 30_000,
    });
    return res.ok
      ? { ok: true, message: `Deleted restore point/shadow ${id}.` }
      : { ok: false, message: res.stderr || res.stdout || 'Deleting Windows restore points requires Administrator privileges and a VSS shadow GUID.' };
  }

  if (provider === 'timeshift') {
    const cmd = isRoot ? 'timeshift' : 'pkexec';
    const args = isRoot ? ['--delete', '--snapshot', id] : ['timeshift', '--delete', '--snapshot', id];
    const res = await safeExecFile(cmd, args, { timeoutMs: 60_000 });
    return res.ok
      ? { ok: true, message: `Deleted Timeshift snapshot ${id}.` }
      : { ok: false, message: res.stderr || res.stdout || 'Failed to delete Timeshift snapshot.' };
  }

  if (provider === 'snapper') {
    const cmd = isRoot ? 'snapper' : 'pkexec';
    const args = isRoot ? ['delete', id] : ['snapper', 'delete', id];
    const res = await safeExecFile(cmd, args, { timeoutMs: 60_000 });
    return res.ok
      ? { ok: true, message: `Deleted Snapper snapshot ${id}.` }
      : { ok: false, message: res.stderr || res.stdout || 'Failed to delete Snapper snapshot.' };
  }

  return { ok: false, message: 'No supported restore provider available.' };
}
