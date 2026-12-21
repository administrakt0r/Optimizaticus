import { safeExecFile } from '../exec/safeExec';
import type { PlatformId, RiskLevel } from '../types';

export type DriverSource = 'ubuntu_drivers' | 'fwupd' | 'lspci' | 'win32_pnp' | 'win32_pnputil';

export interface DriverItem {
  id: string;
  device: string;
  vendor: string;
  currentVersion: string;
  availableVersion?: string;
  source: DriverSource;
  status: 'update_available' | 'installed' | 'problem';
  risk: RiskLevel;
  installPackage?: string;
}

export interface DriverScanResult {
  platform: PlatformId;
  items: DriverItem[];
  updateCount: number;
  notes: string[];
}

const SAFE_DRIVER_PKG_RE = /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,120}$/;

export function parseUbuntuDriversOutput(output: string): DriverItem[] {
  const items: DriverItem[] = [];
  let currentDevice = 'Unknown Hardware';
  let currentVendor = '';
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const modelMatch = line.match(/^model\s*:\s*(.+)$/i);
    if (modelMatch) {
      currentDevice = modelMatch[1].trim();
      continue;
    }
    const vendorMatch = line.match(/^vendor\s*:\s*(.+)$/i);
    if (vendorMatch) {
      currentVendor = vendorMatch[1].trim();
      continue;
    }
    const driverMatch = line.match(/^driver\s*:\s*(\S+)\s*-\s*(.+)$/i);
    if (driverMatch) {
      const pkg = driverMatch[1];
      const desc = driverMatch[2];
      const recommended = /recommended/i.test(desc);
      items.push({
        id: `udrv:${pkg}`,
        device: currentDevice,
        vendor: currentVendor || 'Hardware Vendor',
        currentVersion: /distro|builtin/i.test(desc) ? 'distro' : 'available',
        availableVersion: recommended ? 'recommended' : pkg,
        source: 'ubuntu_drivers',
        status: recommended ? 'update_available' : 'installed',
        risk: 'caution',
        installPackage: pkg,
      });
    }
  }
  return items;
}

export function parseFwupdmgrJson(jsonText: string): DriverItem[] {
  if (!jsonText.trim()) return [];
  try {
    const parsed = JSON.parse(jsonText) as { Devices?: Array<Record<string, unknown>> };
    const devices = Array.isArray(parsed.Devices) ? parsed.Devices : [];
    const items: DriverItem[] = [];
    for (const dev of devices) {
      const releases = Array.isArray(dev.Releases) ? (dev.Releases as Array<Record<string, unknown>>) : [];
      if (releases.length === 0) continue;
      const latest = releases[0];
      const id = String(dev.DeviceId ?? dev.Guid ?? dev.Name ?? 'fw-device');
      items.push({
        id: `fwupd:${id}`,
        device: String(dev.Name ?? 'Firmware Device'),
        vendor: String(dev.Vendor ?? 'OEM'),
        currentVersion: String(dev.Version ?? 'unknown'),
        availableVersion: String(latest.Version ?? 'newer'),
        source: 'fwupd',
        status: 'update_available',
        risk: 'risky',
      });
    }
    return items;
  } catch {
    return [];
  }
}

export function parseWin32PnpJson(jsonText: string): DriverItem[] {
  if (!jsonText.trim()) return [];
  try {
    const parsed = JSON.parse(jsonText) as unknown;
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    const items: DriverItem[] = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      const statusStr = String(r.Status ?? 'OK').toUpperCase();
      const problem = statusStr !== 'OK' && statusStr !== 'UNKNOWN';
      const id = String(r.InstanceId ?? r.FriendlyName ?? Math.random());
      items.push({
        id: `pnp:${id}`,
        device: String(r.FriendlyName ?? r.Class ?? 'Hardware Device'),
        vendor: String(r.Manufacturer ?? 'Microsoft / OEM'),
        currentVersion: String(r.DriverVersion ?? 'installed'),
        source: 'win32_pnp',
        status: problem ? 'problem' : 'installed',
        risk: problem ? 'caution' : 'safe',
      });
    }
    return items;
  } catch {
    return [];
  }
}

export async function scanDrivers(
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<DriverScanResult> {
  const items: DriverItem[] = [];
  const notes: string[] = [];

  if (platform === 'win32') {
    const res = await safeExecFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-PnpDevice -Class Display,Net,Media,System -ErrorAction SilentlyContinue | Select-Object Status,Class,FriendlyName,InstanceId | ConvertTo-Json -Compress',
      ],
      { timeoutMs: 20_000 },
    );
    if (res.ok && res.stdout.trim()) {
      items.push(...parseWin32PnpJson(res.stdout));
    } else {
      notes.push('Could not enumerate PnP devices via PowerShell.');
    }
    notes.push('Windows driver updates are safely installed through Windows Update / Optional Updates.');
  } else {
    const udrv = await safeExecFile('ubuntu-drivers', ['devices'], { timeoutMs: 15_000 });
    if (udrv.ok && udrv.stdout.trim()) {
      items.push(...parseUbuntuDriversOutput(udrv.stdout));
    }

    const fw = await safeExecFile('fwupdmgr', ['get-updates', '--json'], { timeoutMs: 15_000 });
    if (fw.ok && fw.stdout.trim()) {
      items.push(...parseFwupdmgrJson(fw.stdout));
    } else {
      notes.push('fwupd reported no pending firmware updates or is not installed.');
    }

    if (items.length === 0) {
      const lspci = await safeExecFile('lspci', ['-k'], { timeoutMs: 10_000 });
      if (lspci.ok && lspci.stdout) {
        let currentDev = '';
        for (const raw of lspci.stdout.split(/\r?\n/)) {
          if (/^[0-9a-f]{2}:[0-9a-f]{2}\.[0-9a-f]/i.test(raw)) {
            currentDev = raw.replace(/^[0-9a-f:.]+\s+/i, '').trim();
          } else if (/Kernel driver in use:/i.test(raw) && currentDev) {
            const drv = raw.split(':')[1]?.trim() || 'kernel';
            if (/vga|network|ethernet|audio|wireless|nvme/i.test(currentDev)) {
              items.push({
                id: `lspci:${currentDev}`,
                device: currentDev,
                vendor: 'Kernel Driver',
                currentVersion: drv,
                source: 'lspci',
                status: 'installed',
                risk: 'safe',
              });
            }
          }
        }
      }
    }
  }

  return {
    platform,
    items,
    updateCount: items.filter((i) => i.status === 'update_available' || i.status === 'problem').length,
    notes,
  };
}

export async function installDriverUpdate(
  item: DriverItem,
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<{ ok: boolean; message: string }> {
  if (platform === 'win32') {
    const res = await safeExecFile('UsoClient.exe', ['StartInteractiveScan'], { timeoutMs: 15_000 });
    return res.ok
      ? { ok: true, message: 'Triggered Windows Update driver scan.' }
      : { ok: false, message: 'Open Windows Update → Advanced options → Optional updates to install drivers.' };
  }

  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  if (item.source === 'ubuntu_drivers' && item.installPackage) {
    if (!SAFE_DRIVER_PKG_RE.test(item.installPackage)) {
      return { ok: false, message: 'Invalid driver package identifier.' };
    }
    const cmd = isRoot ? 'apt-get' : 'pkexec';
    const args = isRoot
      ? ['install', '-y', item.installPackage]
      : ['apt-get', 'install', '-y', item.installPackage];
    const res = await safeExecFile(cmd, args, { timeoutMs: 120_000 });
    return res.ok
      ? { ok: true, message: `Installed driver package ${item.installPackage}. Reboot may be required.` }
      : { ok: false, message: res.stderr || res.stdout || 'Driver installation failed or elevation was cancelled.' };
  }

  if (item.source === 'fwupd') {
    const cmd = isRoot ? 'fwupdmgr' : 'pkexec';
    const args = isRoot ? ['update', '-y'] : ['fwupdmgr', 'update', '-y'];
    const res = await safeExecFile(cmd, args, { timeoutMs: 120_000 });
    return res.ok
      ? { ok: true, message: 'Firmware update command completed.' }
      : { ok: false, message: res.stderr || res.stdout || 'Firmware update failed or elevation was cancelled.' };
  }

  return { ok: false, message: 'This driver entry is informational and already managed by the kernel.' };
}
