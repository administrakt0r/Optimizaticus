import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateSafeDeletionPath } from '../exec/pathGuard';
import { safeExecFile } from '../exec/safeExec';
import type { PlatformId, RiskLevel } from '../types';

export interface BrowserExtensionItem {
  id: string;
  browser: 'Chrome' | 'Chromium' | 'Brave' | 'Edge' | 'Firefox';
  profile: string;
  name: string;
  version: string;
  permissionsCount: number;
  path: string;
  risk: RiskLevel;
}

export interface ContextMenuItem {
  id: string;
  name: string;
  location: string;
  scope: 'file' | 'directory' | 'general';
  source: 'nautilus_script' | 'kio_servicemenu' | 'file_manager_action' | 'win_hkcu_shell';
  removable: boolean;
}

function getChromiumRoots(platform: PlatformId): Array<{ browser: BrowserExtensionItem['browser']; root: string }> {
  const home = os.homedir();
  if (platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return [
      { browser: 'Chrome', root: path.join(local, 'Google', 'Chrome', 'User Data') },
      { browser: 'Edge', root: path.join(local, 'Microsoft', 'Edge', 'User Data') },
      { browser: 'Brave', root: path.join(local, 'BraveSoftware', 'Brave-Browser', 'User Data') },
      { browser: 'Chromium', root: path.join(local, 'Chromium', 'User Data') },
    ];
  }
  const config = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  return [
    { browser: 'Chrome', root: path.join(config, 'google-chrome') },
    { browser: 'Chromium', root: path.join(config, 'chromium') },
    { browser: 'Brave', root: path.join(config, 'BraveSoftware', 'Brave-Browser') },
    { browser: 'Edge', root: path.join(config, 'microsoft-edge') },
  ];
}

function getFirefoxRoots(platform: PlatformId): string[] {
  const home = os.homedir();
  if (platform === 'win32') {
    const roaming = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return [path.join(roaming, 'Mozilla', 'Firefox', 'Profiles')];
  }
  return [
    path.join(home, '.mozilla', 'firefox'),
    path.join(home, 'snap', 'firefox', 'common', '.mozilla', 'firefox'),
  ];
}

export function scoreExtensionRisk(permissions: string[]): RiskLevel {
  const lower = permissions.map((p) => p.toLowerCase());
  const highRisk = ['<all_urls>', '*://*/*', 'webrequestblocking', 'debugger', 'proxy', 'cookies', 'nativeMessaging'.toLowerCase()];
  if (lower.some((p) => highRisk.includes(p)) || lower.length >= 8) {
    return 'caution';
  }
  return 'safe';
}

export function scanBrowserExtensions(
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): BrowserExtensionItem[] {
  const items: BrowserExtensionItem[] = [];

  for (const { browser, root } of getChromiumRoots(platform)) {
    if (!fs.existsSync(root)) continue;
    let profiles: string[];
    try {
      profiles = fs
        .readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && (d.name === 'Default' || d.name.startsWith('Profile ')))
        .map((d) => d.name);
    } catch {
      continue;
    }

    for (const profile of profiles) {
      const extRoot = path.join(root, profile, 'Extensions');
      if (!fs.existsSync(extRoot)) continue;
      let extIds: string[];
      try {
        extIds = fs.readdirSync(extRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
      } catch {
        continue;
      }

      for (const extId of extIds) {
        const extDir = path.join(extRoot, extId);
        let versions: string[];
        try {
          versions = fs.readdirSync(extDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
        } catch {
          continue;
        }
        const latestVer = versions[versions.length - 1];
        if (!latestVer) continue;
        const manifestPath = path.join(extDir, latestVer, 'manifest.json');
        if (!fs.existsSync(manifestPath)) continue;
        try {
          const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
            name?: string;
            version?: string;
            permissions?: unknown[];
            host_permissions?: unknown[];
          };
          const perms = [
            ...(Array.isArray(manifest.permissions) ? manifest.permissions : []),
            ...(Array.isArray(manifest.host_permissions) ? manifest.host_permissions : []),
          ].filter((p): p is string => typeof p === 'string');
          const rawName = manifest.name && !manifest.name.startsWith('__MSG_') ? manifest.name : extId;
          items.push({
            id: `${browser.toLowerCase()}:${profile}:${extId}`,
            browser,
            profile,
            name: rawName,
            version: manifest.version ?? latestVer,
            permissionsCount: perms.length,
            path: extDir,
            risk: scoreExtensionRisk(perms),
          });
        } catch {
          // skip unreadable manifest
        }
      }
    }
  }

  for (const ffRoot of getFirefoxRoots(platform)) {
    if (!fs.existsSync(ffRoot)) continue;
    let profiles: string[];
    try {
      profiles = fs.readdirSync(ffRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    } catch {
      continue;
    }

    for (const profile of profiles) {
      const addonsPath = path.join(ffRoot, profile, 'extensions.json');
      if (!fs.existsSync(addonsPath)) continue;
      try {
        const data = JSON.parse(fs.readFileSync(addonsPath, 'utf8')) as {
          addons?: Array<{
            id?: string;
            type?: string;
            version?: string;
            path?: string;
            defaultLocale?: { name?: string };
            userPermissions?: { permissions?: string[]; origins?: string[] };
          }>;
        };
        for (const addon of data.addons ?? []) {
          if (addon.type !== 'extension' || !addon.id) continue;
          const perms = [
            ...(addon.userPermissions?.permissions ?? []),
            ...(addon.userPermissions?.origins ?? []),
          ];
          items.push({
            id: `firefox:${profile}:${addon.id}`,
            browser: 'Firefox',
            profile,
            name: addon.defaultLocale?.name || addon.id,
            version: addon.version || 'unknown',
            permissionsCount: perms.length,
            path: addon.path || path.join(ffRoot, profile, 'extensions'),
            risk: scoreExtensionRisk(perms),
          });
        }
      } catch {
        // skip unreadable extensions.json
      }
    }
  }

  return items;
}

export async function scanContextMenuEntries(
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<ContextMenuItem[]> {
  const items: ContextMenuItem[] = [];

  if (platform === 'win32') {
    const keys: Array<{ key: string; scope: ContextMenuItem['scope'] }> = [
      { key: 'HKCU\\Software\\Classes\\*\\shell', scope: 'file' },
      { key: 'HKCU\\Software\\Classes\\Directory\\shell', scope: 'directory' },
    ];
    for (const { key, scope } of keys) {
      const res = await safeExecFile('reg.exe', ['query', key], { timeoutMs: 8_000 });
      if (!res.ok) continue;
      for (const line of res.stdout.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('HKEY_CURRENT_USER\\')) continue;
        const name = trimmed.split('\\').pop() || trimmed;
        items.push({
          id: `win:${scope}:${name}`,
          name,
          location: trimmed,
          scope,
          source: 'win_hkcu_shell',
          removable: true,
        });
      }
    }
    return items;
  }

  const home = os.homedir();
  const dirs: Array<{ dir: string; source: ContextMenuItem['source']; scope: ContextMenuItem['scope'] }> = [
    { dir: path.join(home, '.local', 'share', 'nautilus', 'scripts'), source: 'nautilus_script', scope: 'general' },
    { dir: path.join(home, '.local', 'share', 'kio', 'servicemenus'), source: 'kio_servicemenu', scope: 'general' },
    { dir: path.join(home, '.local', 'share', 'file-manager', 'actions'), source: 'file_manager_action', scope: 'general' },
  ];

  for (const { dir, source, scope } of dirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) continue;
        items.push({
          id: `${source}:${entry.name}`,
          name: entry.name,
          location: path.join(dir, entry.name),
          scope,
          source,
          removable: true,
        });
      }
    } catch {
      // ignore unreadable dir
    }
  }

  return items;
}

export function removeUserExtensionOrMenuPath(targetPath: string): { ok: boolean; message: string } {
  const check = validateSafeDeletionPath(targetPath);
  if (!check.allowed || !check.canonicalPath) {
    return { ok: false, message: `Blocked by pathGuard: ${check.reason ?? 'unsafe path'}` };
  }
  try {
    fs.rmSync(check.canonicalPath, { recursive: true, force: false });
    return { ok: true, message: `Removed ${check.canonicalPath}` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Failed to remove item.' };
  }
}
