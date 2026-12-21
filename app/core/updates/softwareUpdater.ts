import { safeExecFile } from '../exec/safeExec';
import type { PlatformId, RiskLevel } from '../types';

export type UpdateManagerSource = 'apt' | 'flatpak' | 'snap' | 'winget';

export interface SoftwareUpdateItem {
  id: string;
  name: string;
  packageId: string;
  currentVersion: string;
  availableVersion: string;
  source: UpdateManagerSource;
  risk: RiskLevel;
}

export interface SoftwareUpdateScanResult {
  platform: PlatformId;
  items: SoftwareUpdateItem[];
  sourcesChecked: UpdateManagerSource[];
  notes: string[];
}

const SAFE_PKG_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._+:\/-]{0,160}$/;

export function parseAptUpgradable(output: string): SoftwareUpdateItem[] {
  const items: SoftwareUpdateItem[] = [];
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim();
    // Example: curl/noble-updates 8.5.0-2ubuntu10.6 amd64 [upgradable from: 8.5.0-2ubuntu10.5]
    const match = line.match(/^([^\s/]+)\/\S+\s+(\S+)\s+\S+\s+\[upgradable from:\s*([^\]]+)\]/i);
    if (!match) continue;
    const pkg = match[1];
    const available = match[2];
    const current = match[3].trim();
    items.push({
      id: `apt:${pkg}`,
      name: pkg,
      packageId: pkg,
      currentVersion: current,
      availableVersion: available,
      source: 'apt',
      risk: /linux-|systemd|openssl|glibc|sudo|kernel/i.test(pkg) ? 'caution' : 'safe',
    });
  }
  return items;
}

export function parseFlatpakUpdates(output: string): SoftwareUpdateItem[] {
  const items: SoftwareUpdateItem[] = [];
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/\t+/).map((p) => p.trim());
    if (parts.length < 2) continue;
    const name = parts[0];
    const appId = parts[1];
    const version = parts[2] || 'latest';
    items.push({
      id: `flatpak:${appId}`,
      name,
      packageId: appId,
      currentVersion: 'installed',
      availableVersion: version,
      source: 'flatpak',
      risk: 'safe',
    });
  }
  return items;
}

export function parseSnapUpdates(output: string): SoftwareUpdateItem[] {
  const items: SoftwareUpdateItem[] = [];
  const lines = output.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || /^Name\s+Version/i.test(line) || /^All snaps up to date/i.test(line)) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    items.push({
      id: `snap:${parts[0]}`,
      name: parts[0],
      packageId: parts[0],
      currentVersion: 'installed',
      availableVersion: parts[1],
      source: 'snap',
      risk: 'safe',
    });
  }
  return items;
}

export function parseWingetUpgrades(output: string): SoftwareUpdateItem[] {
  const items: SoftwareUpdateItem[] = [];
  const lines = output.split(/\r?\n/);
  let inTable = false;
  for (const raw of lines) {
    if (/^-{5,}/.test(raw.trim())) {
      inTable = true;
      continue;
    }
    if (!inTable) continue;
    const trimmed = raw.trim();
    if (!trimmed || /^\d+\s+upgrades?\s+available/i.test(trimmed)) break;
    const cols = trimmed.split(/\s{2,}/).map((c) => c.trim());
    if (cols.length < 4) continue;
    const [name, id, current, available] = cols;
    if (!SAFE_PKG_ID_RE.test(id)) continue;
    items.push({
      id: `winget:${id}`,
      name,
      packageId: id,
      currentVersion: current,
      availableVersion: available,
      source: 'winget',
      risk: 'safe',
    });
  }
  return items;
}

export async function scanSoftwareUpdates(
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<SoftwareUpdateScanResult> {
  const items: SoftwareUpdateItem[] = [];
  const sourcesChecked: UpdateManagerSource[] = [];
  const notes: string[] = [];

  if (platform === 'win32') {
    const res = await safeExecFile('winget', ['upgrade', '--accept-source-agreements'], { timeoutMs: 25_000 });
    sourcesChecked.push('winget');
    if (res.ok && res.stdout) {
      items.push(...parseWingetUpgrades(res.stdout));
    } else {
      notes.push('winget is not available or returned no results.');
    }
    return { platform, items, sourcesChecked, notes };
  }

  const apt = await safeExecFile('apt', ['list', '--upgradable'], { timeoutMs: 15_000 });
  if (apt.ok || apt.stdout.includes('upgradable')) {
    sourcesChecked.push('apt');
    items.push(...parseAptUpgradable(apt.stdout));
  }

  const flatpak = await safeExecFile(
    'flatpak',
    ['remote-ls', '--updates', '--columns=name,application,version'],
    { timeoutMs: 15_000 },
  );
  if (flatpak.ok) {
    sourcesChecked.push('flatpak');
    items.push(...parseFlatpakUpdates(flatpak.stdout));
  }

  const snap = await safeExecFile('snap', ['refresh', '--list'], { timeoutMs: 15_000 });
  if (snap.ok) {
    sourcesChecked.push('snap');
    items.push(...parseSnapUpdates(snap.stdout));
  }

  if (sourcesChecked.length === 0) {
    notes.push('No supported package manager (apt, flatpak, snap) responded.');
  }

  return { platform, items, sourcesChecked, notes };
}

export async function applySoftwareUpdate(
  item: SoftwareUpdateItem,
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<{ ok: boolean; message: string }> {
  if (!SAFE_PKG_ID_RE.test(item.packageId)) {
    return { ok: false, message: 'Rejected unsafe package identifier.' };
  }

  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

  if (platform === 'win32' || item.source === 'winget') {
    const res = await safeExecFile(
      'winget',
      ['upgrade', '--id', item.packageId, '--exact', '--accept-package-agreements', '--accept-source-agreements'],
      { timeoutMs: 120_000 },
    );
    return res.ok
      ? { ok: true, message: `Updated ${item.name} via winget.` }
      : { ok: false, message: res.stderr || res.stdout || `Failed to update ${item.name}.` };
  }

  if (item.source === 'apt') {
    const cmd = isRoot ? 'apt-get' : 'pkexec';
    const args = isRoot
      ? ['install', '--only-upgrade', '-y', item.packageId]
      : ['apt-get', 'install', '--only-upgrade', '-y', item.packageId];
    const res = await safeExecFile(cmd, args, { timeoutMs: 120_000 });
    return res.ok
      ? { ok: true, message: `Updated ${item.name} via apt.` }
      : { ok: false, message: res.stderr || res.stdout || `Failed to update ${item.name}.` };
  }

  if (item.source === 'flatpak') {
    const res = await safeExecFile('flatpak', ['update', '-y', item.packageId], { timeoutMs: 120_000 });
    return res.ok
      ? { ok: true, message: `Updated ${item.name} via flatpak.` }
      : { ok: false, message: res.stderr || res.stdout || `Failed to update ${item.name}.` };
  }

  if (item.source === 'snap') {
    const cmd = isRoot ? 'snap' : 'pkexec';
    const args = isRoot ? ['refresh', item.packageId] : ['snap', 'refresh', item.packageId];
    const res = await safeExecFile(cmd, args, { timeoutMs: 120_000 });
    return res.ok
      ? { ok: true, message: `Updated ${item.name} via snap.` }
      : { ok: false, message: res.stderr || res.stdout || `Failed to update ${item.name}.` };
  }

  return { ok: false, message: 'Unsupported update source.' };
}
