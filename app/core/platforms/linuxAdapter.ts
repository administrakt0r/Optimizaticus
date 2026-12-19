import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getSafeDirectorySizeBytes, validateSafeDeletionPath } from '../exec/pathGuard';
import { commandExists, safeExecFile, safeSpawnStream } from '../exec/safeExec';
import type {
  CleanupTarget,
  ServiceItem,
  SoftwareItem,
  StartupItem,
  SystemTelemetry,
} from '../types';
import type { PlatformAdapter } from './adapter';

export const PROTECTED_LINUX_PACKAGES = new Set([
  'systemd',
  'systemd-sysv',
  'dpkg',
  'apt',
  'apt-utils',
  'libc6',
  'bash',
  'dash',
  'coreutils',
  'util-linux',
  'sudo',
  'policykit-1',
  'polkitd',
  'pkexec',
  'login',
  'passwd',
  'init',
  'linux-image-amd64',
  'grub-pc',
  'grub-efi-amd64',
  'network-manager',
  'openssh-client',
  'xserver-xorg-core',
  'xorg',
  'dbus',
  'dbus-user-session',
  'ca-certificates',
]);

export const PROTECTED_LINUX_SERVICES = new Set([
  'systemd-journald.service',
  'systemd-udevd.service',
  'systemd-logind.service',
  'dbus.service',
  'NetworkManager.service',
  'polkit.service',
  'display-manager.service',
  'lightdm.service',
  'gdm.service',
  'sddm.service',
  'ssh.service',
  'sshd.service',
]);

const BLOAT_HINTS = [
  'telemetry',
  'popularity-contest',
  'apport',
  'whoopsie',
  'aisleriot',
  'gnome-mines',
  'gnome-sudoku',
  'mahjongg',
  'thunderbird',
  'hexchat',
  'rhythmbox',
  'cheese',
];

function parseDesktopFile(filePath: string): Record<string, string> {
  const result: Record<string, string> = {};
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    let inDesktopEntry = false;
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      if (line.startsWith('[')) {
        inDesktopEntry = line === '[Desktop Entry]';
        continue;
      }
      if (!inDesktopEntry) continue;
      const eq = line.indexOf('=');
      if (eq > 0) {
        const key = line.slice(0, eq).trim();
        const val = line.slice(eq + 1).trim();
        result[key] = val;
      }
    }
  } catch {
    // unreadable desktop file
  }
  return result;
}

export class LinuxAdapter implements PlatformAdapter {
  readonly platform = 'linux' as const;

  private async runPrivileged(binary: string, args: string[], onLine?: (line: string) => void): Promise<{ ok: boolean; stdout: string; stderr: string }> {
    const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
    const cmd = isRoot ? binary : (await commandExists('pkexec')) ? 'pkexec' : 'sudo';
    const cmdArgs = isRoot ? args : [binary, ...args];

    if (onLine) {
      const res = await safeSpawnStream(cmd, cmdArgs, onLine, 300_000);
      return { ok: res.ok, stdout: res.stdout, stderr: res.stderr };
    }
    const res = await safeExecFile(cmd, cmdArgs, { timeoutMs: 120_000 });
    return { ok: res.ok, stdout: res.stdout, stderr: res.stderr };
  }

  async getTelemetry(postureScore = 78): Promise<SystemTelemetry> {
    let osName = 'Linux';
    let osVersion = os.release();
    try {
      const release = fs.readFileSync('/etc/os-release', 'utf8');
      const pretty = release.match(/^PRETTY_NAME="?([^"\n]+)"?/m);
      if (pretty) osName = pretty[1];
      const ver = release.match(/^VERSION_ID="?([^"\n]+)"?/m);
      if (ver) osVersion = ver[1];
    } catch {
      // fallback
    }

    const cpus = os.cpus();
    const load1 = os.loadavg()[0] ?? 0;
    const cpuLoadPercent = Math.min(100, Math.round((load1 / Math.max(1, cpus.length)) * 100));
    const memTotalBytes = os.totalmem();
    const memUsedBytes = memTotalBytes - os.freemem();

    let diskTotalBytes = 0;
    let diskUsedBytes = 0;
    try {
      const df = await safeExecFile('df', ['-B1', '/'], { timeoutMs: 3000 });
      if (df.ok) {
        const lines = df.stdout.trim().split(/\r?\n/);
        if (lines.length >= 2) {
          const cols = lines[1].trim().split(/\s+/);
          diskTotalBytes = Number(cols[1]) || 0;
          diskUsedBytes = Number(cols[2]) || 0;
        }
      }
    } catch {
      // ignore
    }

    let isLaptop = false;
    let batteryPercent: number | undefined;
    let batteryCharging: boolean | undefined;
    let batteryHealthPercent: number | undefined;

    try {
      const psDir = '/sys/class/power_supply';
      if (fs.existsSync(psDir)) {
        const entries = fs.readdirSync(psDir);
        const bat = entries.find((e) => e.startsWith('BAT'));
        if (bat) {
          isLaptop = true;
          const base = path.join(psDir, bat);
          const cap = path.join(base, 'capacity');
          const status = path.join(base, 'status');
          const full = path.join(base, 'energy_full');
          const fullDesign = path.join(base, 'energy_full_design');
          if (fs.existsSync(cap)) batteryPercent = Number(fs.readFileSync(cap, 'utf8').trim());
          if (fs.existsSync(status)) {
            const st = fs.readFileSync(status, 'utf8').trim().toLowerCase();
            batteryCharging = st === 'charging' || st === 'full';
          }
          if (fs.existsSync(full) && fs.existsSync(fullDesign)) {
            const f = Number(fs.readFileSync(full, 'utf8').trim());
            const fd = Number(fs.readFileSync(fullDesign, 'utf8').trim());
            if (fd > 0) batteryHealthPercent = Math.min(100, Math.round((f / fd) * 100));
          }
        }
      }
    } catch {
      // ignore
    }

    let powerProfile: string | undefined;
    if (await commandExists('powerprofilesctl')) {
      const pp = await safeExecFile('powerprofilesctl', ['get'], { timeoutMs: 2500 });
      if (pp.ok) powerProfile = pp.stdout.trim();
    }

    return {
      platform: 'linux',
      osName,
      osVersion,
      hostname: os.hostname(),
      arch: os.arch(),
      isAdmin: typeof process.getuid === 'function' && process.getuid() === 0,
      cpuModel: cpus[0]?.model ?? 'Unknown CPU',
      cpuCores: cpus.length,
      cpuLoadPercent,
      memTotalBytes,
      memUsedBytes,
      diskTotalBytes,
      diskUsedBytes,
      uptimeSeconds: os.uptime(),
      isLaptop,
      batteryPercent,
      batteryCharging,
      batteryHealthPercent,
      powerProfile,
      postureScore,
    };
  }

  async listSoftware(): Promise<SoftwareItem[]> {
    const items: SoftwareItem[] = [];

    if (await commandExists('dpkg-query')) {
      let manualSet = new Set<string>();
      if (await commandExists('apt-mark')) {
        const man = await safeExecFile('apt-mark', ['showmanual'], { timeoutMs: 8000 });
        if (man.ok) {
          manualSet = new Set(man.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
        }
      }

      const res = await safeExecFile(
        'dpkg-query',
        ['-W', '-f=${Package}\t${Version}\t${Installed-Size}\t${Essential}\t${Priority}\t${Maintainer}\t${db:Status-Abbrev}\n'],
        { timeoutMs: 12_000 },
      );

      if (res.ok) {
        for (const line of res.stdout.split(/\r?\n/)) {
          if (!line.trim()) continue;
          const [pkg, version, sizeKbStr, essential, priority, maintainer, statusAbbrev] = line.split('\t');
          if (!pkg || !statusAbbrev?.startsWith('ii')) continue;
          const isProtected =
            PROTECTED_LINUX_PACKAGES.has(pkg) ||
            essential === 'yes' ||
            priority === 'required' ||
            priority === 'important';
          const isBloat = BLOAT_HINTS.some((h) => pkg.toLowerCase().includes(h));
          const isManual = manualSet.has(pkg);
          items.push({
            id: `dpkg:${pkg}`,
            name: pkg,
            version: version || 'unknown',
            publisher: (maintainer || 'Debian/Ubuntu').replace(/<[^>]+>/g, '').trim(),
            source: 'dpkg',
            sizeBytes: (Number(sizeKbStr) || 0) * 1024,
            quietSupported: true,
            protected: isProtected,
            protectionReason: isProtected ? 'Core OS / Required / Essential package' : undefined,
            rating: isProtected ? 'protected' : isBloat ? 'bloatware' : isManual ? 'safe' : 'caution',
            uninstallTarget: pkg,
          });
        }
      }
    }

    if (await commandExists('flatpak')) {
      const fp = await safeExecFile('flatpak', ['list', '--app', '--columns=application,name,version,size'], { timeoutMs: 8000 });
      if (fp.ok) {
        for (const line of fp.stdout.split(/\r?\n/)) {
          if (!line.trim()) continue;
          const [appId, name, version] = line.split('\t');
          if (!appId) continue;
          items.push({
            id: `flatpak:${appId}`,
            name: name || appId,
            version: version || 'latest',
            publisher: 'Flathub / Flatpak',
            source: 'flatpak',
            sizeBytes: 0,
            quietSupported: true,
            protected: false,
            rating: 'safe',
            uninstallTarget: appId,
          });
        }
      }
    }

    if (await commandExists('snap')) {
      const sn = await safeExecFile('snap', ['list'], { timeoutMs: 8000 });
      if (sn.ok) {
        const lines = sn.stdout.split(/\r?\n/).slice(1);
        for (const line of lines) {
          const cols = line.trim().split(/\s+/);
          if (cols.length < 4) continue;
          const [name, version, , , publisher] = cols;
          const isCore = name === 'core' || name.startsWith('core2') || name === 'snapd' || name === 'bare';
          items.push({
            id: `snap:${name}`,
            name,
            version,
            publisher: publisher || 'Snap Store',
            source: 'snap',
            sizeBytes: 0,
            quietSupported: true,
            protected: isCore,
            protectionReason: isCore ? 'Snap core runtime' : undefined,
            rating: isCore ? 'protected' : 'safe',
            uninstallTarget: name,
          });
        }
      }
    }

    return items.sort((a, b) => a.name.localeCompare(b.name));
  }

  async uninstallSoftware(item: SoftwareItem, onLine: (line: string) => void): Promise<{ ok: boolean; message: string }> {
    if (item.protected) {
      return { ok: false, message: `Blocked: ${item.name} is a protected system package.` };
    }
    if (!/^[a-zA-Z0-9.+_:-]+$/.test(item.uninstallTarget)) {
      return { ok: false, message: 'Invalid package identifier format.' };
    }

    if (item.source === 'dpkg') {
      const res = await this.runPrivileged('apt-get', ['purge', '-y', item.uninstallTarget], onLine);
      return {
        ok: res.ok,
        message: res.ok ? `Purged ${item.uninstallTarget}` : res.stderr || 'apt-get purge failed',
      };
    }

    if (item.source === 'flatpak') {
      const res = await safeSpawnStream('flatpak', ['uninstall', '-y', '--delete-data', item.uninstallTarget], onLine);
      return { ok: res.ok, message: res.ok ? `Removed Flatpak ${item.name}` : res.stderr };
    }

    if (item.source === 'snap') {
      const res = await this.runPrivileged('snap', ['remove', '--purge', item.uninstallTarget], onLine);
      return { ok: res.ok, message: res.ok ? `Removed Snap ${item.name}` : res.stderr };
    }

    return { ok: false, message: `Unsupported software source: ${item.source}` };
  }

  async listStartupItems(): Promise<StartupItem[]> {
    const items: StartupItem[] = [];
    const userDir = path.join(os.homedir(), '.config', 'autostart');
    const sysDir = '/etc/xdg/autostart';

    const scanDesktopDir = (dir: string, source: 'xdg_user' | 'xdg_system') => {
      if (!fs.existsSync(dir)) return;
      for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith('.desktop')) continue;
        const full = path.join(dir, file);
        const parsed = parseDesktopFile(full);
        const hidden = parsed.Hidden?.toLowerCase() === 'true';
        const gnomeEnabled = parsed['X-GNOME-Autostart-enabled']?.toLowerCase() !== 'false';
        const enabled = !hidden && gnomeEnabled;
        items.push({
          id: `${source}:${file}`,
          name: parsed.Name || file.replace(/\.desktop$/, ''),
          command: parsed.Exec || '(unknown)',
          source,
          enabled,
          impact: parsed.Exec?.includes('electron') || parsed.Exec?.includes('chrome') ? 'high' : 'medium',
          location: full,
          protected: source === 'xdg_system' && (file.includes('polkit') || file.includes('xdg-user-dirs')),
        });
      }
    };

    scanDesktopDir(userDir, 'xdg_user');
    scanDesktopDir(sysDir, 'xdg_system');

    if (await commandExists('systemctl')) {
      const res = await safeExecFile(
        'systemctl',
        ['--user', 'list-unit-files', '--type=service', '--no-pager', '--no-legend'],
        { timeoutMs: 5000 },
      );
      if (res.ok) {
        for (const line of res.stdout.split(/\r?\n/)) {
          const cols = line.trim().split(/\s+/);
          if (cols.length < 2) continue;
          const [unit, state] = cols;
          if (state !== 'enabled' && state !== 'disabled') continue;
          items.push({
            id: `systemd_user:${unit}`,
            name: unit,
            command: `systemctl --user ${unit}`,
            source: 'systemd_user',
            enabled: state === 'enabled',
            impact: 'low',
            location: `systemd-user/${unit}`,
            protected: unit.includes('dbus') || unit.includes('pipewire') || unit.includes('pulseaudio'),
          });
        }
      }
    }

    return items;
  }

  async setStartupEnabled(item: StartupItem, enabled: boolean): Promise<{ ok: boolean; previousState: string; message: string }> {
    if (item.protected) {
      return { ok: false, previousState: String(item.enabled), message: 'Protected autostart entry cannot be modified.' };
    }

    if (item.source === 'systemd_user') {
      const res = await safeExecFile('systemctl', ['--user', enabled ? 'enable' : 'disable', item.name]);
      return {
        ok: res.ok,
        previousState: String(item.enabled),
        message: res.ok ? `${enabled ? 'Enabled' : 'Disabled'} ${item.name}` : res.stderr,
      };
    }

    const userDir = path.join(os.homedir(), '.config', 'autostart');
    fs.mkdirSync(userDir, { recursive: true });
    const fileName = path.basename(item.location);
    const targetPath = path.join(userDir, fileName);

    let content = '';
    if (fs.existsSync(targetPath)) {
      content = fs.readFileSync(targetPath, 'utf8');
    } else if (fs.existsSync(item.location)) {
      content = fs.readFileSync(item.location, 'utf8');
    } else {
      return { ok: false, previousState: '', message: 'Desktop file not found' };
    }

    const previousState = content;
    const lines = content.split(/\r?\n/).filter((l) => !l.startsWith('Hidden=') && !l.startsWith('X-GNOME-Autostart-enabled='));
    lines.push(`Hidden=${enabled ? 'false' : 'true'}`);
    lines.push(`X-GNOME-Autostart-enabled=${enabled ? 'true' : 'false'}`);
    fs.writeFileSync(targetPath, `${lines.join('\n').trim()}\n`, 'utf8');

    return {
      ok: true,
      previousState,
      message: `${enabled ? 'Enabled' : 'Disabled'} ${item.name}`,
    };
  }

  async deleteStartupItem(item: StartupItem): Promise<{ ok: boolean; previousState: string; message: string }> {
    if (item.protected || item.source !== 'xdg_user') {
      return { ok: false, previousState: '', message: 'Only user XDG autostart entries can be deleted; disable system entries instead.' };
    }
    const check = validateSafeDeletionPath(item.location, 'linux');
    if (!check.allowed || !check.canonicalPath) {
      return { ok: false, previousState: '', message: check.reason || 'Blocked path' };
    }
    const prev = fs.existsSync(check.canonicalPath) ? fs.readFileSync(check.canonicalPath, 'utf8') : '';
    fs.rmSync(check.canonicalPath, { force: true });
    return { ok: true, previousState: prev, message: `Deleted ${item.name}` };
  }

  async listServices(): Promise<ServiceItem[]> {
    if (!(await commandExists('systemctl'))) return [];
    const res = await safeExecFile(
      'systemctl',
      ['list-unit-files', '--type=service', '--no-pager', '--no-legend'],
      { timeoutMs: 8000 },
    );
    if (!res.ok) return [];

    const activeRes = await safeExecFile(
      'systemctl',
      ['list-units', '--type=service', '--state=running', '--no-pager', '--no-legend'],
      { timeoutMs: 8000 },
    );
    const runningSet = new Set(
      activeRes.stdout
        .split(/\r?\n/)
        .map((l) => l.trim().split(/\s+/)[0])
        .filter(Boolean),
    );

    const services: ServiceItem[] = [];
    for (const line of res.stdout.split(/\r?\n/)) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 2) continue;
      const [name, unitFileState] = cols;
      if (!name || name.includes('@')) continue;
      const isProtected = PROTECTED_LINUX_SERVICES.has(name) || name.startsWith('systemd-');
      const isOptional = name === 'cups.service' || name === 'bluetooth.service' || name === 'avahi-daemon.service' || name === 'ModemManager.service';

      services.push({
        name,
        displayName: name.replace(/\.service$/, ''),
        state: runningSet.has(name) ? 'running' : 'stopped',
        startupType:
          unitFileState === 'enabled' || unitFileState === 'disabled' || unitFileState === 'static' || unitFileState === 'masked'
            ? unitFileState
            : 'unknown',
        description: isProtected ? 'Core Linux system service' : 'Systemd unit',
        protected: isProtected,
        recommendation: isProtected ? 'keep' : isOptional ? 'optional_disable' : undefined,
        risk: isProtected ? 'risky' : isOptional ? 'safe' : 'caution',
      });
    }
    return services.slice(0, 400);
  }

  async setServiceState(name: string, action: 'start' | 'stop' | 'enable' | 'disable'): Promise<{ ok: boolean; message: string }> {
    if (PROTECTED_LINUX_SERVICES.has(name) && (action === 'stop' || action === 'disable')) {
      return { ok: false, message: `Refused: ${name} is a critical protected service.` };
    }
    if (!/^[a-zA-Z0-9._@-]+$/.test(name)) {
      return { ok: false, message: 'Invalid systemd unit name.' };
    }
    const res = await this.runPrivileged('systemctl', [action, name]);
    return { ok: res.ok, message: res.ok ? `Executed systemctl ${action} ${name}` : res.stderr };
  }

  async scanCleanupTargets(): Promise<CleanupTarget[]> {
    const home = os.homedir();
    const candidates: Omit<CleanupTarget, 'sizeBytes'>[] = [
      {
        id: 'linux.thumbnails',
        title: 'User Thumbnail Cache',
        description: 'Cached desktop file manager thumbnails (~/.cache/thumbnails)',
        path: path.join(home, '.cache', 'thumbnails'),
        risk: 'safe',
        requiresAdmin: false,
      },
      {
        id: 'linux.pip_cache',
        title: 'Python pip Cache',
        description: 'Downloaded wheel/source archive cache (~/.cache/pip)',
        path: path.join(home, '.cache', 'pip'),
        risk: 'safe',
        requiresAdmin: false,
      },
      {
        id: 'linux.npm_cache',
        title: 'npm Package Cache',
        description: 'Cached npm tarballs (~/.npm/_cacache)',
        path: path.join(home, '.npm', '_cacache'),
        risk: 'safe',
        requiresAdmin: false,
      },
      {
        id: 'linux.apt_archives',
        title: 'APT Package Archives',
        description: 'Cached .deb installers in /var/cache/apt/archives',
        path: '/var/cache/apt/archives',
        risk: 'safe',
        requiresAdmin: true,
      },
    ];

    return candidates.map((c) => ({
      ...c,
      sizeBytes: fs.existsSync(c.path) ? getSafeDirectorySizeBytes(c.path) : 0,
    }));
  }

  async executeCleanupTarget(target: CleanupTarget): Promise<{ ok: boolean; freedBytes: number; message: string }> {
    if (target.id === 'linux.apt_archives') {
      const res = await this.runPrivileged('apt-get', ['clean']);
      return { ok: res.ok, freedBytes: res.ok ? target.sizeBytes : 0, message: res.ok ? 'Cleaned APT archive cache' : res.stderr };
    }

    const check = validateSafeDeletionPath(target.path, 'linux');
    if (!check.allowed || !check.canonicalPath) {
      return { ok: false, freedBytes: 0, message: check.reason || 'Blocked by pathGuard' };
    }
    if (!fs.existsSync(check.canonicalPath)) {
      return { ok: true, freedBytes: 0, message: 'Already clean' };
    }

    const before = getSafeDirectorySizeBytes(check.canonicalPath);
    for (const entry of fs.readdirSync(check.canonicalPath, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      fs.rmSync(path.join(check.canonicalPath, entry.name), { recursive: true, force: true });
    }
    return { ok: true, freedBytes: before, message: `Cleared ${target.title}` };
  }
}
