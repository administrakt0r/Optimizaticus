import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { getSafeDirectorySizeBytes, validateSafeDeletionPath } from '../exec/pathGuard';
import { safeExecFile, safeSpawnStream } from '../exec/safeExec';
import type {
  CleanupTarget,
  ServiceItem,
  SoftwareItem,
  StartupItem,
  SystemTelemetry,
} from '../types';
import type { PlatformAdapter } from './adapter';

export const PROTECTED_WIN_PACKAGES = new Set([
  'microsoft.windowsstore',
  'microsoft.desktopappinstaller',
  'microsoft.vclibs',
  'microsoft.net.native',
  'microsoft.ui.xaml',
  'microsoft.sechealthui',
  'microsoft.windows.shellexperiencehost',
  'microsoft.windows.startmenuexperiencehost',
  'microsoft edge webview2 runtime',
]);

export const PROTECTED_WIN_SERVICES = new Set([
  'RpcSs',
  'DcomLaunch',
  'WinDefend',
  'mpssvc',
  'EventLog',
  'PlugPlay',
  'Dhcp',
  'Dnscache',
  'NlaSvc',
  'LanmanWorkstation',
  'Power',
  'LSM',
  'SamSs',
]);

/**
 * Executes a static PowerShell script with JSON parameters passed via stdin
 * so no dynamic data is ever interpolated into a shell command line.
 */
async function runPowerShellJson<T>(scriptBody: string, inputPayload: unknown = {}): Promise<{ ok: boolean; data?: T; stderr: string }> {
  const encoded = Buffer.from(scriptBody, 'utf16le').toString('base64');
  const res = await safeExecFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { input: JSON.stringify(inputPayload), timeoutMs: 30_000 },
  );
  if (!res.ok) {
    return { ok: false, stderr: res.stderr || res.stdout };
  }
  try {
    const trimmed = res.stdout.trim();
    if (!trimmed) return { ok: true, stderr: '' };
    return { ok: true, data: JSON.parse(trimmed) as T, stderr: '' };
  } catch (err) {
    return { ok: false, stderr: `JSON parse failed: ${String(err)}` };
  }
}

export class Win32Adapter implements PlatformAdapter {
  readonly platform = 'win32' as const;

  async getTelemetry(postureScore = 75): Promise<SystemTelemetry> {
    const cpus = os.cpus();
    const memTotalBytes = os.totalmem();
    const memUsedBytes = memTotalBytes - os.freemem();

    const ps = `
$ErrorActionPreference = 'SilentlyContinue'
$os = Get-CimInstance Win32_OperatingSystem
$disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
$bat = Get-CimInstance Win32_Battery | Select-Object -First 1
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
@{
  osName = $os.Caption
  osVersion = $os.Version
  isAdmin = $isAdmin
  cpuLoad = [int]($cpu.LoadPercentage)
  diskTotal = [int64]($disk.Size)
  diskFree = [int64]($disk.FreeSpace)
  hasBat = [bool]($null -ne $bat)
  batPct = if ($bat) { [int]$bat.EstimatedChargeRemaining } else { $null }
  batCharging = if ($bat) { $bat.BatteryStatus -eq 2 } else { $false }
} | ConvertTo-Json -Compress
`;
    const res = await runPowerShellJson<{
      osName?: string;
      osVersion?: string;
      isAdmin?: boolean;
      cpuLoad?: number;
      diskTotal?: number;
      diskFree?: number;
      hasBat?: boolean;
      batPct?: number;
      batCharging?: boolean;
    }>(ps);

    const d = res.data ?? {};
    const diskTotalBytes = d.diskTotal ?? 0;
    const diskUsedBytes = diskTotalBytes > 0 ? diskTotalBytes - (d.diskFree ?? 0) : 0;

    return {
      platform: 'win32',
      osName: d.osName || 'Microsoft Windows',
      osVersion: d.osVersion || os.release(),
      hostname: os.hostname(),
      arch: os.arch(),
      isAdmin: Boolean(d.isAdmin),
      cpuModel: cpus[0]?.model ?? 'Unknown CPU',
      cpuCores: cpus.length,
      cpuLoadPercent: d.cpuLoad ?? 0,
      memTotalBytes,
      memUsedBytes,
      diskTotalBytes,
      diskUsedBytes,
      uptimeSeconds: os.uptime(),
      isLaptop: Boolean(d.hasBat),
      batteryPercent: d.batPct,
      batteryCharging: d.batCharging,
      postureScore,
    };
  }

  async listSoftware(): Promise<SoftwareItem[]> {
    const ps = `
$ErrorActionPreference = 'SilentlyContinue'
$paths = @(
  'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
)
$regApps = Get-ItemProperty $paths | Where-Object { $_.DisplayName -and -not $_.SystemComponent } | ForEach-Object {
  @{
    id = "win32:" + $_.PSChildName
    name = [string]$_.DisplayName
    version = [string]$_.DisplayVersion
    publisher = [string]$_.Publisher
    source = 'win32_reg'
    sizeBytes = ([int64]$_.EstimatedSize) * 1024
    installDate = [string]$_.InstallDate
    quietSupported = [bool]$_.QuietUninstallString
    uninstallTarget = if ($_.QuietUninstallString) { [string]$_.QuietUninstallString } else { [string]$_.UninstallString }
    installLocation = [string]$_.InstallLocation
  }
}
$appx = Get-AppxPackage | Where-Object { -not $_.IsFramework } | ForEach-Object {
  @{
    id = "appx:" + $_.PackageFullName
    name = [string]$_.Name
    version = [string]$_.Version
    publisher = [string]$_.Publisher
    source = 'appx'
    sizeBytes = 0
    quietSupported = $true
    uninstallTarget = [string]$_.PackageFullName
  }
}
@($regApps) + @($appx) | ConvertTo-Json -Compress -Depth 3
`;
    const res = await runPowerShellJson<Array<Partial<SoftwareItem>>>(ps);
    if (!res.ok || !Array.isArray(res.data)) return [];
    return res.data.map((raw) => {
      const name = raw.name || 'Unknown';
      const isProtected = PROTECTED_WIN_PACKAGES.has(name.toLowerCase());
      return {
        id: raw.id || name,
        name,
        version: raw.version || '',
        publisher: raw.publisher || 'Unknown',
        source: raw.source || 'win32_reg',
        sizeBytes: raw.sizeBytes || 0,
        installDate: raw.installDate,
        quietSupported: Boolean(raw.quietSupported),
        protected: isProtected,
        protectionReason: isProtected ? 'Core Windows component' : undefined,
        rating: isProtected ? 'protected' : 'safe',
        uninstallTarget: raw.uninstallTarget || '',
        installLocation: raw.installLocation,
      };
    });
  }

  async uninstallSoftware(item: SoftwareItem, onLine: (line: string) => void): Promise<{ ok: boolean; message: string }> {
    if (item.protected) {
      return { ok: false, message: `Blocked: ${item.name} is a protected Windows component.` };
    }
    if (item.source === 'appx') {
      if (!/^[a-zA-Z0-9._+-]+$/.test(item.uninstallTarget)) {
        return { ok: false, message: 'Invalid Appx package identifier.' };
      }
      onLine(`Removing AppxPackage ${item.name}...`);
      const res = await runPowerShellJson(
        `$raw = [Console]::In.ReadToEnd() | ConvertFrom-Json; Remove-AppxPackage -Package $raw.pkg -ErrorAction Stop`,
        { pkg: item.uninstallTarget },
      );
      return { ok: res.ok, message: res.ok ? `Removed ${item.name}` : res.stderr };
    }

    if (item.source === 'winget') {
      const res = await safeSpawnStream('winget', ['uninstall', '--id', item.uninstallTarget, '--silent', '--accept-source-agreements'], onLine);
      return { ok: res.ok, message: res.ok ? `Uninstalled ${item.name}` : res.stderr };
    }

    return {
      ok: false,
      message: `Win32 registry uninstallers require verified MSI/EXE argument parsing on Windows host (${item.uninstallTarget}).`,
    };
  }

  async listStartupItems(): Promise<StartupItem[]> {
    const ps = `
$ErrorActionPreference = 'SilentlyContinue'
$items = @()
foreach ($root in @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run')) {
  $props = Get-ItemProperty $root
  if ($props) {
    $props.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' } | ForEach-Object {
      $items += @{
        id = $root + ":" + $_.Name
        name = $_.Name
        command = [string]$_.Value
        source = if ($root -like 'HKCU*') { 'win_reg_hkcu' } else { 'win_reg_hklm' }
        enabled = $true
        impact = 'medium'
        location = $root
        protected = $false
      }
    }
  }
}
$items | ConvertTo-Json -Compress
`;
    const res = await runPowerShellJson<StartupItem[]>(ps);
    return Array.isArray(res.data) ? res.data : [];
  }

  async setStartupEnabled(item: StartupItem, enabled: boolean): Promise<{ ok: boolean; previousState: string; message: string }> {
    const ps = `
$in = [Console]::In.ReadToEnd() | ConvertFrom-Json
if (-not $in.enabled) {
  $val = (Get-ItemProperty -Path $in.location -Name $in.name -ErrorAction SilentlyContinue).($in.name)
  Remove-ItemProperty -Path $in.location -Name $in.name -ErrorAction Stop
  @{ prev = [string]$val } | ConvertTo-Json -Compress
} else {
  Set-ItemProperty -Path $in.location -Name $in.name -Value $in.command -ErrorAction Stop
  @{ prev = '' } | ConvertTo-Json -Compress
}
`;
    const res = await runPowerShellJson<{ prev: string }>(ps, {
      location: item.location,
      name: item.name,
      command: item.command,
      enabled,
    });
    return {
      ok: res.ok,
      previousState: res.data?.prev ?? item.command,
      message: res.ok ? `${enabled ? 'Enabled' : 'Disabled'} ${item.name}` : res.stderr,
    };
  }

  async deleteStartupItem(item: StartupItem): Promise<{ ok: boolean; previousState: string; message: string }> {
    return this.setStartupEnabled(item, false);
  }

  async listServices(): Promise<ServiceItem[]> {
    const ps = `
Get-Service | Select-Object Name, DisplayName, @{n='Status';e={[string]$_.Status}}, @{n='StartType';e={[string]$_.StartType}} | ConvertTo-Json -Compress
`;
    const res = await runPowerShellJson<Array<{ Name: string; DisplayName: string; Status: string; StartType: string }>>(ps);
    if (!res.ok || !Array.isArray(res.data)) return [];
    return res.data.map((s) => {
      const isProt = PROTECTED_WIN_SERVICES.has(s.Name);
      return {
        name: s.Name,
        displayName: s.DisplayName,
        state: s.Status === 'Running' ? 'running' : 'stopped',
        startupType: s.StartType === 'Automatic' ? 'enabled' : s.StartType === 'Disabled' ? 'disabled' : 'manual',
        description: isProt ? 'Core Windows system service' : 'Windows service',
        protected: isProt,
        risk: isProt ? 'risky' : 'caution',
      };
    });
  }

  async setServiceState(name: string, action: 'start' | 'stop' | 'enable' | 'disable'): Promise<{ ok: boolean; message: string }> {
    if (PROTECTED_WIN_SERVICES.has(name) && (action === 'stop' || action === 'disable')) {
      return { ok: false, message: `Refused: ${name} is a protected Windows service.` };
    }
    const ps = `
$in = [Console]::In.ReadToEnd() | ConvertFrom-Json
switch ($in.action) {
  'start'   { Start-Service -Name $in.name -ErrorAction Stop }
  'stop'    { Stop-Service -Name $in.name -ErrorAction Stop }
  'enable'  { Set-Service -Name $in.name -StartupType Automatic -ErrorAction Stop }
  'disable' { Set-Service -Name $in.name -StartupType Disabled -ErrorAction Stop }
}
`;
    const res = await runPowerShellJson(ps, { name, action });
    return { ok: res.ok, message: res.ok ? `Service ${name}: ${action}` : res.stderr };
  }

  async scanCleanupTargets(): Promise<CleanupTarget[]> {
    const tempDir = os.tmpdir();
    return [
      {
        id: 'win.user_temp',
        title: 'User Temporary Files',
        description: 'Temporary files in %TEMP%',
        path: tempDir,
        sizeBytes: fs.existsSync(tempDir) ? getSafeDirectorySizeBytes(tempDir) : 0,
        risk: 'safe',
        requiresAdmin: false,
      },
    ];
  }

  async executeCleanupTarget(target: CleanupTarget): Promise<{ ok: boolean; freedBytes: number; message: string }> {
    const check = validateSafeDeletionPath(target.path, 'win32');
    if (!check.allowed || !check.canonicalPath) {
      return { ok: false, freedBytes: 0, message: check.reason || 'Blocked' };
    }
    const before = getSafeDirectorySizeBytes(check.canonicalPath);
    for (const entry of fs.readdirSync(check.canonicalPath, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      try {
        fs.rmSync(path.join(check.canonicalPath, entry.name), { recursive: true, force: true });
      } catch {
        // skip in-use temp files
      }
    }
    return { ok: true, freedBytes: before, message: `Cleaned ${target.title}` };
  }

  async createSystemRestorePoint(description: string): Promise<{ ok: boolean; message: string }> {
    const ps = `
$in = [Console]::In.ReadToEnd() | ConvertFrom-Json
Checkpoint-Computer -Description $in.desc -RestorePointType 'MODIFY_SETTINGS' -ErrorAction Stop
`;
    const res = await runPowerShellJson(ps, { desc: description.slice(0, 120) });
    return { ok: res.ok, message: res.ok ? 'Created Windows System Restore Point' : res.stderr };
  }
}
