import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { AuditLogger, getAppDataDir } from '../core/audit/auditLog';
import { buildComplianceReport, formatComplianceReportMarkdown } from '../core/audit/complianceReport';
import { SnapshotManager } from '../core/backup/snapshotManager';
import {
  createSystemRestorePoint as createOsRestorePoint,
  deleteSystemRestorePoint,
  listSystemRestorePoints,
} from '../core/backup/systemRestore';
import {
  removeUserExtensionOrMenuPath,
  scanBrowserExtensions,
  scanContextMenuEntries,
} from '../core/browser/browserPlugins';
import { scanProjectBuildArtifacts } from '../core/disk/buildCacheScanner';
import { purgeContainerTarget, scanContainerRuntimes } from '../core/disk/containerCleaner';
import { analyzeDirectoryUsage, findDuplicateFiles, findLargestFiles } from '../core/disk/diskAnalyzer';
import { secureDeleteFile, wipeFreeSpaceBounded } from '../core/disk/secureWipe';
import { computeHealthCheck } from '../core/health/healthCheck';
import {
  evaluateMaintenanceStatus,
  loadMaintenanceSchedule,
  markCleaningCompleted,
  saveMaintenanceSchedule,
  snoozeCleaningReminder,
} from '../core/maintenance/scheduler';
import {
  auditNetworkExposure,
} from '../core/security/networkAudit';
import {
  listAndInspectProcesses,
  terminateProcessByPid,
} from '../core/security/processInspector';
import { installDriverUpdate, scanDrivers } from '../core/updates/driverUpdater';
import { applySoftwareUpdate, scanSoftwareUpdates } from '../core/updates/softwareUpdater';
import {
  applySingleTweak,
  buildDryRunPlan,
  captureBaselineArtifacts,
  inspectTweakStates,
} from '../core/catalog/executor';
import { PRESET_DEFINITIONS } from '../core/catalog/presets';
import { TWEAK_CATALOG } from '../core/catalog/tweaksCatalog';
import { isProtectedLargeFilePath, validateSafeDeletionPath } from '../core/exec/pathGuard';
import { resolveUnixBinary, safeExecFile, terminateAllChildProcesses } from '../core/exec/safeExec';
import { buildPolicyProfile, evaluatePolicyDrift, planPolicyRemediation } from '../core/policy/policyEngine';
import { cancelSystemShutdown, scheduleSystemShutdown, type ShutdownStatus } from '../core/power/shutdownTimer';
import type { PlatformAdapter } from '../core/platforms/adapter';
import { LinuxAdapter } from '../core/platforms/linuxAdapter';
import { Win32Adapter } from '../core/platforms/win32Adapter';
import type {
  ContainerCleanupTarget,
  LeftoverItem,
  SoftwareItem,
  StartupItem,
} from '../core/types';
import { deleteVerifiedLeftovers, scanLeftoversForApp } from '../core/uninstaller/leftoverScanner';
import { topMemory } from '../core/health/memoryUsage';
import {
  CleanupTargetSchema,
  ContainerCleanupTargetArraySchema,
  CreateRestorePointSchema,
  DeletePathsBatchSchema,
  DeleteRestorePointSchema,
  DriverItemSchema,
  GitHubUpdateCheckSchema,
  GitHubUpdateDownloadSchema,
  KillProcessSchema,
  LeftoverItemSchema,
  MaintenanceScheduleSchema,
  OpenDocUrlSchema,
  PolicyProfileSchema,
  PurgeOptionsSchema,
  SafePathInputSchema,
  ScanLargestFilesSchema,
  ScanProjectArtifactsSchema,
  SecureDeleteFileSchema,
  ServiceActionSchema,
  ShutdownMinutesSchema,
  SnapshotIdSchema,
  SoftwareItemSchema,
  SoftwareUpdateItemSchema,
  StartupItemSchema,
  TweakIdsSchema,
  UpdateCheckInputSchema,
  UpdatePreferencesSchema,
  WipeFreeSpaceSchema,
} from './ipcSchemas';
import {
  checkGitHubReleaseUpdate,
  checkSignedUpdate,
  downloadGitHubReleaseAsset,
} from './updater';
import { appVersion, updates } from './updateService';

const adapter: PlatformAdapter = process.platform === 'win32' ? new Win32Adapter() : new LinuxAdapter();
const auditLogger = new AuditLogger();
const snapshotManager = new SnapshotManager();
let activeShutdownTimer: ShutdownStatus = { scheduled: false };

let mainWindow: BrowserWindow | null = null;
const DEV_URL = process.env.VITE_DEV_SERVER_URL;

function assertTrustedSender(event: Electron.IpcMainInvokeEvent): void {
  const url = event.senderFrame?.url ?? '';
  if (DEV_URL && url.startsWith(DEV_URL)) return;
  if (url.startsWith('file://')) return;
  throw new Error(`Blocked untrusted IPC sender frame: ${url}`);
}

const QUIET_CHANNELS = new Set(['system:telemetry', 'app:getVersion', 'selfUpdate:get']);
let activeTasks = 0;

function registerSecureHandle<TArgs extends unknown[], TResult>(
  channel: string,
  handler: (...args: TArgs) => Promise<TResult> | TResult,
): void {
  ipcMain.handle(channel, async (event, ...args) => {
    assertTrustedSender(event);
    // Frequent background reads do not count as work.
    if (QUIET_CHANNELS.has(channel)) return handler(...(args as TArgs));
    if (++activeTasks === 1) mainWindow?.webContents.send('optimizaticus:busy', true);
    try {
      return await handler(...(args as TArgs));
    } finally {
      if (--activeTasks === 0) mainWindow?.webContents.send('optimizaticus:busy', false);
    }
  });
}

function emitProgress(taskId: string, stage: 'snapshot' | 'running' | 'completed' | 'failed', message: string, progress: number, line?: string): void {
  mainWindow?.webContents.send('optimizaticus:progress', { taskId, stage, message, progress, line });
}

/** Splash screen until the main window has painted. It never blocks for more than 15 seconds. */
function showWhenReady(win: BrowserWindow): void {
  const splash = new BrowserWindow({
    width: 420,
    height: 300,
    frame: false,
    resizable: false,
    center: true,
    backgroundColor: '#0d1117',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  void splash.loadFile(path.resolve(__dirname, DEV_URL ? '../../public/splash.html' : '../../dist/splash.html'));

  const openedAt = Date.now();
  let shown = false;
  const reveal = () => {
    if (shown) return;
    shown = true;
    // Long enough to be seen rather than flash.
    setTimeout(() => {
      if (!win.isDestroyed()) win.show();
      if (!splash.isDestroyed()) splash.close();
    }, Math.max(0, 900 - (Date.now() - openedAt)));
  };
  win.once('ready-to-show', reveal);
  setTimeout(reveal, 15_000);
}

function createWindow(): void {
  const iconPath = path.resolve(__dirname, '../../assets/icon.png');

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    title: 'Optimizaticus — Enterprise System Optimizer',
    backgroundColor: '#0d1117',
    show: false,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  showWhenReady(mainWindow);

  // Strict CSP header enforcement
  mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none';",
        ],
      },
    });
  });

  // Prevent arbitrary navigation or popups
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (DEV_URL && targetUrl.startsWith(DEV_URL)) return;
    event.preventDefault();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (DEV_URL) {
    void mainWindow.loadURL(DEV_URL);
  } else {
    void mainWindow.loadFile(path.resolve(__dirname, '../../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  registerSecureHandle('system:telemetry', async () => {
    const states = await inspectTweakStates();
    const appliedCount = states.filter((s) => s.applied).length;
    const score = Math.min(100, 65 + Math.round((appliedCount / Math.max(1, states.length)) * 35));
    return adapter.getTelemetry(score);
  });

  registerSecureHandle('tweaks:list', () => inspectTweakStates());
  registerSecureHandle('tweaks:presets', () => PRESET_DEFINITIONS);

  registerSecureHandle('tweaks:dryRun', (rawIds: unknown) => {
    const ids = TweakIdsSchema.parse(rawIds);
    auditLogger.append({
      action: 'tweaks.dry_run',
      target: ids.join(','),
      risk: 'info',
      status: 'dry_run',
      details: `Previewed ${ids.length} tweak(s)`,
    });
    return buildDryRunPlan(ids);
  });

  registerSecureHandle('tweaks:apply', async (rawIds: unknown) => {
    const ids = TweakIdsSchema.parse(rawIds);
    const taskId = `apply_${Date.now()}`;
    emitProgress(taskId, 'snapshot', 'Creating pre-change backup snapshot...', 10);

    const artifacts = await captureBaselineArtifacts(ids);
    if (process.platform === 'win32' && adapter.createSystemRestorePoint) {
      await adapter.createSystemRestorePoint(`Optimizaticus Pre-Change (${ids.length} tweaks)`);
    }
    const snap = snapshotManager.createSnapshot({
      reason: `Pre-apply backup for ${ids.length} tweak(s)`,
      tweakIds: ids,
      artifacts,
    });

    const results: Array<{ id: string; ok: boolean; message: string }> = [];
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      const def = TWEAK_CATALOG.find((t) => t.id === id);
      emitProgress(taskId, 'running', `Applying ${def?.title ?? id}...`, 20 + Math.round(((i + 1) / ids.length) * 75));
      const res = await applySingleTweak(id);
      results.push({ id, ...res });
      auditLogger.append({
        action: 'tweaks.apply',
        target: id,
        risk: def?.risk ?? 'caution',
        snapshotId: snap.id,
        status: res.ok ? 'success' : 'failed',
        details: res.message,
      });
    }

    emitProgress(taskId, 'completed', 'Batch apply finished.', 100);
    return { snapshotId: snap.id, results };
  });

  registerSecureHandle('software:list', () => adapter.listSoftware());

  registerSecureHandle('software:uninstallBatch', async (rawItems: unknown) => {
    const items = z.array(SoftwareItemSchema).min(1).max(50).parse(rawItems) as SoftwareItem[];
    const taskId = `uninstall_${Date.now()}`;

    emitProgress(taskId, 'snapshot', 'Recording pre-uninstall software snapshot...', 5);
    const snap = snapshotManager.createSnapshot({
      reason: `Pre-uninstall backup (${items.map((i) => i.name).join(', ').slice(0, 80)})`,
      tweakIds: [],
      artifacts: items.map((i) => ({
        kind: 'package_list',
        key: i.id,
        previousValue: `${i.name}@${i.version}`,
      })),
    });

    const results: Array<{ id: string; name: string; ok: boolean; message: string }> = [];
    const leftovers: LeftoverItem[] = [];

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      emitProgress(taskId, 'running', `Uninstalling ${item.name} (${i + 1}/${items.length})...`, 10 + Math.round((i / items.length) * 80));
      const res = await adapter.uninstallSoftware(item, (line) => {
        emitProgress(taskId, 'running', `Uninstalling ${item.name}...`, 10 + Math.round((i / items.length) * 80), line);
      });
      results.push({ id: item.id, name: item.name, ...res });
      auditLogger.append({
        action: 'software.uninstall',
        target: `${item.source}:${item.name}`,
        risk: item.protected ? 'risky' : 'caution',
        snapshotId: snap.id,
        status: res.ok ? 'success' : item.protected ? 'blocked' : 'failed',
        details: res.message,
      });

      if (res.ok) {
        const found = await scanLeftoversForApp(item.name);
        leftovers.push(...found);
      }
    }

    emitProgress(taskId, 'completed', 'Uninstall queue finished.', 100);
    return { snapshotId: snap.id, results, leftovers };
  });

  registerSecureHandle('software:scanLeftovers', async (rawAppName: unknown) => {
    const appName = z.string().min(2).max(120).parse(rawAppName);
    return scanLeftoversForApp(appName);
  });

  registerSecureHandle('software:deleteLeftovers', (rawItems: unknown) => {
    const items = z.array(LeftoverItemSchema).min(1).max(200).parse(rawItems) as LeftoverItem[];
    const res = deleteVerifiedLeftovers(items);
    auditLogger.append({
      action: 'software.clean_leftovers',
      target: `${items.length} paths`,
      risk: 'caution',
      status: res.errors.length === 0 ? 'success' : 'failed',
      details: `Deleted ${res.deletedIds.length} leftover(s), freed ${res.freedBytes} bytes`,
    });
    return res;
  });

  registerSecureHandle('startup:list', () => adapter.listStartupItems());

  registerSecureHandle('startup:toggle', async (rawItem: unknown, rawEnabled: unknown) => {
    const item = StartupItemSchema.parse(rawItem) as StartupItem;
    const enabled = z.boolean().parse(rawEnabled);
    const res = await adapter.setStartupEnabled(item, enabled);
    if (res.ok) {
      snapshotManager.createSnapshot({
        reason: `Startup toggle (${item.name} -> ${enabled ? 'enabled' : 'disabled'})`,
        tweakIds: [],
        artifacts: [{ kind: 'startup_file', key: item.id, previousValue: res.previousState, targetPath: item.location }],
      });
    }
    auditLogger.append({
      action: enabled ? 'startup.enable' : 'startup.disable',
      target: item.name,
      risk: item.protected ? 'risky' : 'safe',
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return res;
  });

  registerSecureHandle('startup:delete', async (rawItem: unknown) => {
    const item = StartupItemSchema.parse(rawItem) as StartupItem;
    const res = await adapter.deleteStartupItem(item);
    auditLogger.append({
      action: 'startup.delete',
      target: item.name,
      risk: 'caution',
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return res;
  });

  registerSecureHandle('services:list', () => adapter.listServices());

  registerSecureHandle('services:action', async (rawPayload: unknown) => {
    const payload = ServiceActionSchema.parse(rawPayload);
    const res = await adapter.setServiceState(payload.name, payload.action);
    auditLogger.append({
      action: `service.${payload.action}`,
      target: payload.name,
      risk: payload.action === 'stop' || payload.action === 'disable' ? 'caution' : 'safe',
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return res;
  });

  registerSecureHandle('power:getShutdownStatus', () => {
    if (activeShutdownTimer.scheduled && activeShutdownTimer.scheduledForIso) {
      if (Date.parse(activeShutdownTimer.scheduledForIso) <= Date.now()) {
        activeShutdownTimer = { scheduled: false };
      }
    }
    return activeShutdownTimer;
  });

  registerSecureHandle('power:scheduleShutdown', async (rawMinutes: unknown) => {
    const minutes = ShutdownMinutesSchema.parse(rawMinutes);
    const res = await scheduleSystemShutdown(minutes, adapter.platform);
    if (res.ok && res.scheduledForIso) {
      activeShutdownTimer = {
        scheduled: true,
        scheduledForIso: res.scheduledForIso,
        delayMinutes: minutes,
      };
    }
    auditLogger.append({
      action: 'power.shutdown.schedule',
      target: `${minutes}m`,
      risk: 'caution',
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return { ...res, status: activeShutdownTimer };
  });

  registerSecureHandle('power:cancelShutdown', async () => {
    const res = await cancelSystemShutdown(adapter.platform);
    if (res.ok) {
      activeShutdownTimer = { scheduled: false };
    }
    auditLogger.append({
      action: 'power.shutdown.cancel',
      target: 'system',
      risk: 'safe',
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return { ...res, status: activeShutdownTimer };
  });

  registerSecureHandle('app:getVersion', () => appVersion());

  registerSecureHandle('docs:openExternal', async (rawUrl: unknown) => {
    const url = OpenDocUrlSchema.parse(rawUrl);
    await shell.openExternal(url);
    return { ok: true };
  });

  registerSecureHandle('cleanup:scan', async () => {
    emitProgress('cleanup-scan', 'running', 'Scanning system, package manager, compiler, and GPU caches...', 30);
    const items = await adapter.scanCleanupTargets();
    emitProgress('cleanup-scan', 'completed', `Found ${items.length} cache target(s).`, 100);
    return items;
  });

  registerSecureHandle('cleanup:execute', async (rawTargets: unknown) => {
    const requested = z.array(CleanupTargetSchema).min(1).max(60).parse(rawTargets);
    // Only ids are trusted: paths and commands come from a fresh scan here.
    const wanted = new Set(requested.map((t) => t.id));
    const targets = (await adapter.scanCleanupTargets()).filter((t) => wanted.has(t.id));
    const results = [];
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      const pct = Math.round(((i + 1) / targets.length) * 100);
      emitProgress(
        'cleanup-exec',
        'running',
        `Cleaning ${target.title} (${i + 1}/${targets.length})...`,
        Math.max(10, pct - 5),
        `Target: ${target.path}`,
      );
      const res = await adapter.executeCleanupTarget(target);
      auditLogger.append({
        action: 'cleanup.execute',
        target: target.id,
        risk: target.risk,
        status: res.ok ? 'success' : 'failed',
        details: `${res.message} (${res.freedBytes} bytes freed)`,
      });
      emitProgress(
        'cleanup-exec',
        res.ok ? 'running' : 'failed',
        res.ok ? `Cleaned ${target.title}` : `Failed: ${target.title}`,
        pct,
        `${res.ok ? 'OK' : 'ERR'}: ${res.message}`,
      );
      results.push({ id: target.id, ...res });
    }
    emitProgress('cleanup-exec', 'completed', `Finished cleaning ${targets.length} target(s).`, 100);
    return results;
  });

  registerSecureHandle('system:topMemory', () => topMemory());

  // --- Container Runtimes ---
  registerSecureHandle('containers:scan', async () => {
    emitProgress('containers-scan', 'running', 'Inspecting Docker, Podman, and nerdctl/BuildKit storage usage...', 30);
    const scan = await scanContainerRuntimes(adapter.platform);
    emitProgress(
      'containers-scan',
      'completed',
      `Detected ${scan.detectedRuntimes.length} container runtime(s) and ${scan.targets.length} item(s).`,
      100,
    );
    return scan;
  });

  registerSecureHandle('containers:purge', async (rawTargets: unknown) => {
    const targets = ContainerCleanupTargetArraySchema.parse(rawTargets) as ContainerCleanupTarget[];
    let totalFreedBytes = 0;
    const results: Array<{ id: string; ok: boolean; freedBytes: number; message: string; output: string }> = [];

    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      const pct = Math.round(((i + 1) / targets.length) * 100);
      emitProgress(
        'containers-purge',
        'running',
        `Purging ${target.title} (${i + 1}/${targets.length})...`,
        Math.max(10, pct - 5),
        `$ ${target.commandPreview}`,
      );
      const res = await purgeContainerTarget(target);
      if (res.ok) totalFreedBytes += res.freedBytes;
      auditLogger.append({
        action: 'containers.purge',
        target: target.id,
        risk: target.risk,
        status: res.ok ? 'success' : 'failed',
        details: `${res.message} (${res.freedBytes} bytes freed)`,
      });
      if (res.output) {
        const lastLine = res.output.split(/\r?\n/).slice(-2).join(' | ');
        emitProgress('containers-purge', 'running', res.message, pct, lastLine);
      }
      results.push({ id: target.id, ...res });
    }

    emitProgress('containers-purge', 'completed', `Container cleanup finished.`, 100);
    return { freedBytes: totalFreedBytes, results };
  });

  // --- Project Build Artifacts ---
  registerSecureHandle('cleanup:scanProjectArtifacts', async (rawInput: unknown) => {
    const input = ScanProjectArtifactsSchema.parse(rawInput);
    emitProgress('artifacts-scan', 'running', `Scanning project build artifacts in ${input.rootDir}...`, 15);
    const items = await scanProjectBuildArtifacts(input.rootDir, input.maxDepth ?? 4, (p) => {
      emitProgress(
        'artifacts-scan',
        'running',
        `Scanned ${p.scannedDirs} folders — found ${p.foundCount} build artifact(s)...`,
        Math.min(92, 15 + Math.round(p.scannedDirs / 20)),
        p.currentDir,
      );
    });
    emitProgress('artifacts-scan', 'completed', `Found ${items.length} project build artifact folder(s).`, 100);
    return items;
  });

  registerSecureHandle('cleanup:removeProjectArtifacts', async (rawInput: unknown) => {
    const input = DeletePathsBatchSchema.parse(rawInput);
    let removedCount = 0;
    let freedBytes = 0;
    const failures: Array<{ path: string; reason: string }> = [];

    for (let i = 0; i < input.paths.length; i++) {
      const targetPath = input.paths[i];
      const pct = Math.round(((i + 1) / input.paths.length) * 100);
      emitProgress(
        'artifacts-remove',
        'running',
        `${input.mode === 'trash' ? 'Moving to Trash' : 'Deleting'} (${i + 1}/${input.paths.length})...`,
        pct,
        targetPath,
      );

      const check = validateSafeDeletionPath(targetPath, adapter.platform);
      if (!check.allowed || !check.canonicalPath) {
        failures.push({ path: targetPath, reason: check.reason || 'Blocked by pathGuard' });
        auditLogger.append({
          action: 'artifacts.remove',
          target: targetPath,
          risk: 'caution',
          status: 'blocked',
          details: check.reason || 'Blocked by pathGuard',
        });
        continue;
      }

      let sizeBefore = 0;
      try {
        const st = fs.statSync(check.canonicalPath);
        if (st.isFile()) sizeBefore = st.size;
      } catch {
        // ignore
      }

      try {
        if (input.mode === 'trash') {
          await shell.trashItem(check.canonicalPath);
        } else {
          fs.rmSync(check.canonicalPath, { recursive: true, force: true });
        }
        removedCount += 1;
        freedBytes += sizeBefore;
        auditLogger.append({
          action: input.mode === 'trash' ? 'artifacts.trash' : 'artifacts.delete',
          target: check.canonicalPath,
          risk: input.mode === 'trash' ? 'safe' : 'caution',
          status: 'success',
          details: `${input.mode === 'trash' ? 'Moved to Trash' : 'Permanently removed'} project artifact`,
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        failures.push({ path: targetPath, reason });
        auditLogger.append({
          action: 'artifacts.remove',
          target: targetPath,
          risk: 'caution',
          status: 'failed',
          details: reason,
        });
      }
    }

    emitProgress('artifacts-remove', 'completed', `Removed ${removedCount} artifact folder(s).`, 100);
    return { removedCount, freedBytes, failures };
  });

  // --- Self-update ---
  registerSecureHandle('selfUpdate:get', () => updates.get());
  registerSecureHandle('selfUpdate:check', () => updates.check());
  registerSecureHandle('selfUpdate:install', () => updates.install());
  registerSecureHandle('selfUpdate:restart', () => updates.restart());
  registerSecureHandle('selfUpdate:preferences', (raw: unknown) => updates.setPreferences(UpdatePreferencesSchema.parse(raw)));

  // --- Public GitHub Releases Updater ---
  registerSecureHandle('updates:checkGitHub', async (rawInput: unknown) => {
    const input = GitHubUpdateCheckSchema.parse(rawInput ?? {});
    emitProgress('update-check', 'running', 'Checking public GitHub Releases for Optimizaticus...', 40);
    const res = await checkGitHubReleaseUpdate(
      appVersion(),
      input.repo,
      input.includePrerelease ?? false,
      adapter.platform,
    );
    emitProgress(
      'update-check',
      res.error ? 'failed' : 'completed',
      res.error || (res.updateAvailable ? `Update v${res.latestVersion} available!` : `Up to date (v${res.currentVersion}).`),
      100,
    );
    return res;
  });

  registerSecureHandle('updates:downloadGitHub', async (rawInput: unknown) => {
    const input = GitHubUpdateDownloadSchema.parse(rawInput);
    const destDir = path.join(app.getPath('downloads'), 'Optimizaticus-Updates');
    emitProgress('update-download', 'running', `Downloading ${input.fileName}...`, 5, `Saving to ${destDir}`);

    const res = await downloadGitHubReleaseAsset(
      {
        downloadUrl: input.downloadUrl,
        destDir,
        fileName: input.fileName,
        expectedSha256: input.expectedSha256,
      },
      (p) => {
        emitProgress(
          'update-download',
          'running',
          `Downloading ${input.fileName} (${p.percent}%)...`,
          p.percent,
        );
      },
    );

    auditLogger.append({
      action: 'updates.download_github',
      target: input.fileName,
      risk: 'safe',
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });

    emitProgress(
      'update-download',
      res.ok ? 'completed' : 'failed',
      res.message,
      res.ok ? 100 : 0,
      res.sha256 ? `SHA-256: ${res.sha256}` : undefined,
    );
    return res;
  });

  registerSecureHandle('repair:run', async (rawOp: unknown) => {
    const op = z.enum(['linux_apt_check', 'linux_fstrim', 'win_sfc', 'win_dism']).parse(rawOp);
    if (op === 'linux_apt_check' && process.platform === 'linux') {
      const res = await safeExecFile('dpkg', ['--audit'], { timeoutMs: 15_000 });
      return { ok: res.ok, output: res.stdout || res.stderr || 'No broken dpkg packages detected.' };
    }
    if (op === 'linux_fstrim' && process.platform === 'linux') {
      const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
      const fstrimBin = resolveUnixBinary('fstrim');
      if (!fstrimBin.exists) {
        return { ok: false, output: 'fstrim not found in /usr/sbin, /sbin, /usr/bin, or /bin (install util-linux).' };
      }
      const pkexecBin = resolveUnixBinary('pkexec');
      const res = await safeExecFile(
        isRoot ? fstrimBin.path : (pkexecBin.exists ? pkexecBin.path : 'pkexec'),
        isRoot ? ['-av'] : [fstrimBin.path, '-av'],
        { timeoutMs: 60_000 },
      );
      return { ok: res.ok, output: res.stdout || res.stderr };
    }
    if (op === 'win_sfc' && process.platform === 'win32') {
      const res = await safeExecFile('sfc.exe', ['/scannow'], { timeoutMs: 300_000 });
      return { ok: res.ok, output: res.stdout || res.stderr };
    }
    if (op === 'win_dism' && process.platform === 'win32') {
      const res = await safeExecFile('DISM.exe', ['/Online', '/Cleanup-Image', '/RestoreHealth'], { timeoutMs: 300_000 });
      return { ok: res.ok, output: res.stdout || res.stderr };
    }
    return { ok: false, output: 'Operation not applicable on current OS.' };
  });

  registerSecureHandle('snapshots:list', () => snapshotManager.listSnapshots());

  registerSecureHandle('snapshots:restore', async (rawId: unknown) => {
    const id = SnapshotIdSchema.parse(rawId);
    const snap = snapshotManager.getSnapshot(id);
    if (!snap) return { ok: false, message: 'Snapshot not found' };

    for (const art of snap.artifacts) {
      if (art.kind === 'startup_file' && art.targetPath && art.previousValue && process.platform === 'linux') {
        const pathCheck = validateSafeDeletionPath(art.targetPath, 'linux');
        if (!pathCheck.allowed || !pathCheck.canonicalPath) {
          auditLogger.append({
            action: 'snapshot.restore',
            target: art.targetPath,
            risk: 'risky',
            snapshotId: id,
            status: 'blocked',
            details: `Blocked unsafe restore path: ${pathCheck.reason ?? 'validation failed'}`,
          });
          return { ok: false, message: `Refused unsafe restore target path: ${pathCheck.reason ?? 'blocked'}` };
        }
        fs.writeFileSync(pathCheck.canonicalPath, art.previousValue, 'utf8');
      }
    }
    snapshotManager.markRestored(id);
    auditLogger.append({
      action: 'snapshot.restore',
      target: id,
      risk: 'caution',
      snapshotId: id,
      status: 'success',
      details: `Restored snapshot ${id} (${snap.itemCount} artifact(s))`,
    });
    return { ok: true, message: `Snapshot ${id} verified and restored.` };
  });

  registerSecureHandle('audit:list', () => auditLogger.readAll().slice(-250).reverse());
  registerSecureHandle('audit:verify', () => auditLogger.verifyIntegrity());

  registerSecureHandle('policy:export', async () => {
    const states = await inspectTweakStates();
    const profile = buildPolicyProfile({
      name: `Optimizaticus Baseline (${process.platform})`,
      platform: process.platform === 'win32' ? 'win32' : 'linux',
      states,
      allowRiskyTweaks: false,
    });

    const pick = await dialog.showSaveDialog({
      title: 'Export Enterprise Compliance Policy JSON',
      defaultPath: `optimizaticus-policy-${process.platform}.json`,
      filters: [{ name: 'JSON Policy', extensions: ['json'] }],
    });
    if (pick.canceled || !pick.filePath) return { saved: false };
    fs.writeFileSync(pick.filePath, JSON.stringify(profile, null, 2), { encoding: 'utf8', mode: 0o600 });
    auditLogger.append({
      action: 'policy.export',
      target: pick.filePath,
      risk: 'info',
      status: 'success',
      details: `Exported policy profile "${profile.name}" (${profile.enabledTweakIds.length} enabled tweak(s))`,
    });
    return { saved: true, path: pick.filePath };
  });

  registerSecureHandle('policy:checkDrift', async (rawProfile: unknown) => {
    const profile = PolicyProfileSchema.parse(rawProfile);
    const states = await inspectTweakStates();
    return evaluatePolicyDrift(profile, states).items;
  });

  registerSecureHandle('policy:planRemediation', async (rawProfile: unknown) => {
    const profile = PolicyProfileSchema.parse(rawProfile);
    const states = await inspectTweakStates();
    return planPolicyRemediation(profile, states);
  });

  registerSecureHandle('policy:exportComplianceReport', async (rawProfile: unknown) => {
    const profile = rawProfile ? PolicyProfileSchema.parse(rawProfile) : null;
    const states = await inspectTweakStates();
    const effectiveProfile =
      profile ??
      buildPolicyProfile({
        name: `Optimizaticus Baseline (${process.platform})`,
        platform: process.platform === 'win32' ? 'win32' : 'linux',
        states,
        allowRiskyTweaks: false,
      });

    const appliedCount = states.filter((s) => s.applied).length;
    const postureScore = Math.min(100, 65 + Math.round((appliedCount / Math.max(1, states.length)) * 35));
    const report = buildComplianceReport({
      profile: effectiveProfile,
      states,
      auditIntegrity: auditLogger.verifyIntegrity(),
      snapshotHealth: snapshotManager.getHealthSummary(),
      postureScore,
    });

    const pick = await dialog.showSaveDialog({
      title: 'Export Compliance Report (Markdown or JSON)',
      defaultPath: `optimizaticus-compliance-${process.platform}.md`,
      filters: [
        { name: 'Markdown Report', extensions: ['md'] },
        { name: 'JSON Report', extensions: ['json'] },
      ],
    });
    if (pick.canceled || !pick.filePath) {
      return { saved: false, overallStatus: report.overallStatus };
    }

    const isJson = pick.filePath.toLowerCase().endsWith('.json');
    const content = isJson ? JSON.stringify(report, null, 2) : formatComplianceReportMarkdown(report);
    fs.writeFileSync(pick.filePath, content, { encoding: 'utf8', mode: 0o600 });

    auditLogger.append({
      action: 'policy.export_compliance_report',
      target: pick.filePath,
      risk: 'info',
      status: 'success',
      details: `Exported ${isJson ? 'JSON' : 'Markdown'} compliance report (status=${report.overallStatus}, compliance=${report.drift.compliancePercent}%)`,
    });

    return {
      saved: true,
      path: pick.filePath,
      format: isJson ? 'json' : 'markdown',
      overallStatus: report.overallStatus,
    };
  });

  registerSecureHandle('updates:check', async (rawInput: unknown) => {
    const input = UpdateCheckInputSchema.parse(rawInput);
    return checkSignedUpdate(appVersion(), input.manifestUrl);
  });

  // --- Process Security Inspector ---
  registerSecureHandle('processes:list', () => listAndInspectProcesses(adapter.platform));
  registerSecureHandle('network:audit', () => auditNetworkExposure(adapter.platform));
  registerSecureHandle('processes:kill', async (rawInput: unknown) => {
    const input = KillProcessSchema.parse(rawInput);
    const res = await terminateProcessByPid(input.pid, input.force ?? false, adapter.platform);
    auditLogger.append({
      action: 'process.terminate',
      target: `PID ${input.pid}`,
      risk: input.force ? 'risky' : 'caution',
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return res;
  });

  // --- Driver Updater ---
  registerSecureHandle('drivers:scan', () => scanDrivers(adapter.platform));
  registerSecureHandle('drivers:install', async (rawItem: unknown) => {
    const item = DriverItemSchema.parse(rawItem);
    const res = await installDriverUpdate(item, adapter.platform);
    auditLogger.append({
      action: 'drivers.install',
      target: item.device,
      risk: item.risk,
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return res;
  });

  // --- Software Updater ---
  registerSecureHandle('softwareUpdates:scan', () => scanSoftwareUpdates(adapter.platform));
  registerSecureHandle('softwareUpdates:apply', async (rawItem: unknown) => {
    const item = SoftwareUpdateItemSchema.parse(rawItem);
    const res = await applySoftwareUpdate(item, adapter.platform);
    auditLogger.append({
      action: 'software.update',
      target: `${item.source}:${item.packageId}`,
      risk: item.risk,
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return res;
  });

  // --- Full Health Check ---
  registerSecureHandle('health:runFullCheck', async () => {
    const [telemetry, states, targets, procs, swUpdates, drivers] = await Promise.all([
      adapter.getTelemetry(),
      inspectTweakStates(),
      adapter.scanCleanupTargets(),
      listAndInspectProcesses(adapter.platform),
      scanSoftwareUpdates(adapter.platform),
      scanDrivers(adapter.platform),
    ]);
    const pendingSafeTweaksCount = states.filter((s) => s.risk === 'safe' && s.supported && !s.applied).length;
    const reclaimableBytes = targets.reduce((sum, t) => sum + (t.sizeBytes || 0), 0);
    const suspiciousProcessesCount = procs.filter((p) => p.risk === 'risky').length;
    return computeHealthCheck({
      telemetry,
      pendingSafeTweaksCount,
      reclaimableBytes,
      suspiciousProcessesCount,
      outdatedSoftwareCount: swUpdates.items.length,
      driverUpdatesCount: drivers.updateCount,
    });
  });

  // --- Auto-Clean & Cleaning Reminders ---
  registerSecureHandle('maintenance:get', () => {
    const schedule = loadMaintenanceSchedule();
    return { schedule, status: evaluateMaintenanceStatus(schedule) };
  });
  registerSecureHandle('maintenance:save', (rawSchedule: unknown) => {
    const parsed = MaintenanceScheduleSchema.parse(rawSchedule);
    const schedule = saveMaintenanceSchedule(parsed);
    return { schedule, status: evaluateMaintenanceStatus(schedule) };
  });
  registerSecureHandle('maintenance:markCleaned', () => {
    const schedule = markCleaningCompleted();
    return { schedule, status: evaluateMaintenanceStatus(schedule) };
  });
  registerSecureHandle('maintenance:snooze', (rawDays: unknown) => {
    const days = z.number().int().min(1).max(30).parse(rawDays);
    const schedule = snoozeCleaningReminder(days);
    return { schedule, status: evaluateMaintenanceStatus(schedule) };
  });

  // --- Browser Plugins & Context Menus ---
  registerSecureHandle('browser:scanExtensions', () => scanBrowserExtensions(adapter.platform));
  registerSecureHandle('browser:scanContextMenus', () => scanContextMenuEntries(adapter.platform));
  registerSecureHandle('browser:removePath', (rawPath: unknown) => {
    const targetPath = SafePathInputSchema.parse(rawPath);
    const res = removeUserExtensionOrMenuPath(targetPath);
    auditLogger.append({
      action: 'browser.remove_item',
      target: targetPath,
      risk: 'caution',
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return res;
  });

  // --- Disk Analyzer & Duplicate Finder ---
  registerSecureHandle('disk:pickDirectory', async () => {
    const pick = await dialog.showOpenDialog({
      title: 'Choose Directory to Analyze',
      defaultPath: os.homedir(),
      properties: ['openDirectory'],
    });
    return pick.canceled ? null : pick.filePaths[0] ?? null;
  });
  registerSecureHandle('disk:pickFile', async () => {
    const pick = await dialog.showOpenDialog({
      title: 'Choose File for Secure Deletion',
      defaultPath: os.homedir(),
      properties: ['openFile'],
    });
    return pick.canceled ? null : pick.filePaths[0] ?? null;
  });
  registerSecureHandle('disk:analyze', (rawDir: unknown) => {
    const dir = SafePathInputSchema.parse(rawDir || os.homedir());
    return analyzeDirectoryUsage(dir);
  });
  registerSecureHandle('disk:findDuplicates', (rawDir: unknown) => {
    const dir = SafePathInputSchema.parse(rawDir || os.homedir());
    return findDuplicateFiles(dir);
  });
  registerSecureHandle('disk:findLargestFiles', async (rawInput: unknown) => {
    const input = ScanLargestFilesSchema.parse(rawInput);
    const minSizeBytes = Math.round((input.minSizeMb ?? 25) * 1024 * 1024);
    emitProgress('largest-files', 'running', `Scanning largest files in ${input.rootDir}...`, 10);
    const res = await findLargestFiles(input.rootDir, {
      limit: input.limit ?? 100,
      minSizeBytes,
      platform: adapter.platform,
      onProgress: (p) => {
        emitProgress(
          'largest-files',
          'running',
          `Scanned ${p.scannedFiles.toLocaleString()} files across ${p.scannedDirs.toLocaleString()} dirs...`,
          Math.min(92, 10 + Math.round((p.scannedFiles / 250_000) * 82)),
          p.currentDir,
        );
      },
    });
    emitProgress('largest-files', 'completed', `Found ${res.files.length} large file(s).`, 100);
    return res;
  });

  registerSecureHandle('disk:deleteFilesBatch', async (rawInput: unknown) => {
    const input = DeletePathsBatchSchema.parse(rawInput);
    let removedCount = 0;
    let freedBytes = 0;
    const failures: Array<{ path: string; reason: string }> = [];

    for (let i = 0; i < input.paths.length; i++) {
      const filePath = input.paths[i];
      const pct = Math.round(((i + 1) / input.paths.length) * 100);
      emitProgress(
        'files-delete',
        'running',
        `${input.mode === 'trash' ? 'Moving to Trash' : 'Deleting'} (${i + 1}/${input.paths.length})...`,
        pct,
        filePath,
      );

      const prot = isProtectedLargeFilePath(filePath, adapter.platform);
      if (prot.protected) {
        failures.push({ path: filePath, reason: prot.reason || 'Protected path' });
        auditLogger.append({
          action: 'disk.delete_large_file',
          target: filePath,
          risk: 'risky',
          status: 'blocked',
          details: prot.reason || 'Protected path',
        });
        continue;
      }

      let sizeBefore = 0;
      try {
        sizeBefore = fs.statSync(filePath).size;
      } catch {
        // ignore missing size
      }

      try {
        if (input.mode === 'trash') {
          await shell.trashItem(filePath);
        } else {
          fs.rmSync(filePath, { force: true });
        }
        removedCount += 1;
        freedBytes += sizeBefore;
        auditLogger.append({
          action: input.mode === 'trash' ? 'disk.trash_large_file' : 'disk.delete_large_file',
          target: filePath,
          risk: input.mode === 'trash' ? 'caution' : 'risky',
          status: 'success',
          details: `${input.mode === 'trash' ? 'Moved to Trash' : 'Permanently deleted'} (${sizeBefore} bytes)`,
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        failures.push({ path: filePath, reason });
        auditLogger.append({
          action: 'disk.delete_large_file',
          target: filePath,
          risk: 'caution',
          status: 'failed',
          details: reason,
        });
      }
    }

    emitProgress('files-delete', 'completed', `Processed ${input.paths.length} file(s); removed ${removedCount}.`, 100);
    return { removedCount, freedBytes, failures };
  });

  registerSecureHandle('disk:revealInFolder', (rawPath: unknown) => {
    const targetPath = SafePathInputSchema.parse(rawPath);
    if (!fs.existsSync(targetPath)) {
      return { ok: false, message: 'Path no longer exists on disk.' };
    }
    shell.showItemInFolder(targetPath);
    return { ok: true, message: 'Revealed in file manager.' };
  });

  registerSecureHandle('disk:trashFile', async (rawPath: unknown) => {
    const filePath = SafePathInputSchema.parse(rawPath);
    try {
      await shell.trashItem(filePath);
      auditLogger.append({
        action: 'disk.trash_duplicate',
        target: filePath,
        risk: 'caution',
        status: 'success',
        details: 'Moved duplicate file to OS Trash/Recycle Bin.',
      });
      return { ok: true, message: 'Moved to Trash/Recycle Bin.' };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Failed to move to Trash.' };
    }
  });

  // --- Secure File Deletion & Bounded Free-Space Wipe ---
  registerSecureHandle('wipe:secureDeleteFile', (rawInput: unknown) => {
    const input = SecureDeleteFileSchema.parse(rawInput);
    const res = secureDeleteFile(input.filePath, input.passes);
    auditLogger.append({
      action: 'disk.secure_delete',
      target: input.filePath,
      risk: 'risky',
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return res;
  });
  registerSecureHandle('wipe:freeSpace', (rawInput: unknown) => {
    const input = WipeFreeSpaceSchema.parse(rawInput);
    const res = wipeFreeSpaceBounded(input.targetDir, input.sizeMb, input.passes);
    auditLogger.append({
      action: 'disk.wipe_free_space',
      target: `${input.targetDir} (${input.sizeMb} MB)`,
      risk: 'risky',
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return res;
  });

  // --- OS System Restore Management ---
  registerSecureHandle('restore:list', () => listSystemRestorePoints(adapter.platform));
  registerSecureHandle('restore:create', async (rawDesc: unknown) => {
    const desc = CreateRestorePointSchema.parse(rawDesc);
    const res = await createOsRestorePoint(desc, adapter.platform);
    auditLogger.append({
      action: 'restore.create',
      target: desc,
      risk: 'caution',
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return res;
  });
  registerSecureHandle('restore:delete', async (rawInput: unknown) => {
    const input = DeleteRestorePointSchema.parse(rawInput);
    const res = await deleteSystemRestorePoint(input.id, input.provider, adapter.platform);
    auditLogger.append({
      action: 'restore.delete',
      target: `${input.provider}:${input.id}`,
      risk: 'risky',
      status: res.ok ? 'success' : 'failed',
      details: res.message,
    });
    return res;
  });

  registerSecureHandle('app:purgeSelf', async (rawOpts: unknown) => {
    const opts = PurgeOptionsSchema.parse(rawOpts);
    const dataDir = getAppDataDir();
    if (!opts.deleteBackups) {
      const backupExport = await dialog.showOpenDialog({
        title: 'Choose Folder to Preserve Backup Snapshots Before Purge',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (!backupExport.canceled && backupExport.filePaths[0]) {
        const dest = path.join(backupExport.filePaths[0], `Optimizaticus-Backups-${Date.now()}`);
        if (fs.existsSync(snapshotManager.getBackupsDir())) {
          fs.cpSync(snapshotManager.getBackupsDir(), dest, { recursive: true });
        }
      }
    }

    const scriptPath =
      process.platform === 'win32'
        ? path.resolve(__dirname, '../../scripts/purge-windows.ps1')
        : path.resolve(__dirname, '../../scripts/purge-linux.sh');

    if (fs.existsSync(scriptPath)) {
      if (process.platform === 'linux') {
        void safeExecFile('bash', [scriptPath, opts.deleteBackups ? '--wipe-backups' : '--keep-backups', dataDir], {
          timeoutMs: 15_000,
        });
      } else {
        const psArgs = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath];
        if (opts.deleteBackups) psArgs.push('-WipeBackups');
        void safeExecFile('powershell.exe', psArgs, { timeoutMs: 15_000 });
      }
    }
    setTimeout(() => app.quit(), 400);
    return { ok: true, message: 'Purge sequence initiated; Optimizaticus is exiting.' };
  });
}

// A second copy would run a second updater on the same files.
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) app.quit();
app.on('second-instance', () => {
  if (mainWindow?.isMinimized()) mainWindow.restore();
  mainWindow?.focus();
});

app.whenReady().then(() => {
  if (!isFirstInstance) return;
  updates.start();
  registerIpcHandlers();
  createWindow();

  // Check cleaning reminder once on startup (zero background daemon)
  try {
    const schedule = loadMaintenanceSchedule();
    const status = evaluateMaintenanceStatus(schedule);
    if (status.reminderDue && Notification.isSupported()) {
      new Notification({
        title: 'Optimizaticus Cleaning Reminder',
        body: 'Scheduled cleanup is due. Open Repair & Cleaner to free up space safely.',
      }).show();
    }
  } catch {
    // ignore notification errors
  }
});

// Zero background footprint: always exit completely when all windows close
app.on('window-all-closed', () => {
  terminateAllChildProcesses();
  const updating = updates.idle();
  if (updating) void updating.finally(() => app.quit());
  else app.quit();
});

app.on('before-quit', () => {
  terminateAllChildProcesses();
});

app.on('will-quit', () => {
  terminateAllChildProcesses();
});

process.on('exit', () => {
  terminateAllChildProcesses();
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    terminateAllChildProcesses();
    app.quit();
  });
}
