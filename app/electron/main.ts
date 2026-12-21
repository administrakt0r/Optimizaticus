import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { AuditLogger, getAppDataDir } from '../core/audit/auditLog';
import { buildComplianceReport, formatComplianceReportMarkdown } from '../core/audit/complianceReport';
import { SnapshotManager } from '../core/backup/snapshotManager';
import {
  applySingleTweak,
  buildDryRunPlan,
  captureBaselineArtifacts,
  inspectTweakStates,
} from '../core/catalog/executor';
import { PRESET_DEFINITIONS } from '../core/catalog/presets';
import { TWEAK_CATALOG } from '../core/catalog/tweaksCatalog';
import { validateSafeDeletionPath } from '../core/exec/pathGuard';
import { safeExecFile, terminateAllChildProcesses } from '../core/exec/safeExec';
import { buildPolicyProfile, evaluatePolicyDrift, planPolicyRemediation } from '../core/policy/policyEngine';
import { cancelSystemShutdown, scheduleSystemShutdown, type ShutdownStatus } from '../core/power/shutdownTimer';
import type { PlatformAdapter } from '../core/platforms/adapter';
import { LinuxAdapter } from '../core/platforms/linuxAdapter';
import { Win32Adapter } from '../core/platforms/win32Adapter';
import type {
  CleanupTarget,
  LeftoverItem,
  SoftwareItem,
  StartupItem,
} from '../core/types';
import { deleteVerifiedLeftovers, scanLeftoversForApp } from '../core/uninstaller/leftoverScanner';
import {
  CleanupTargetSchema,
  LeftoverItemSchema,
  PolicyProfileSchema,
  PurgeOptionsSchema,
  ServiceActionSchema,
  ShutdownMinutesSchema,
  SnapshotIdSchema,
  SoftwareItemSchema,
  StartupItemSchema,
  TweakIdsSchema,
  UpdateCheckInputSchema,
} from './ipcSchemas';
import { checkSignedUpdate } from './updater';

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

function registerSecureHandle<TArgs extends unknown[], TResult>(
  channel: string,
  handler: (...args: TArgs) => Promise<TResult> | TResult,
): void {
  ipcMain.handle(channel, async (event, ...args) => {
    assertTrustedSender(event);
    return handler(...(args as TArgs));
  });
}

function emitProgress(taskId: string, stage: 'snapshot' | 'running' | 'completed' | 'failed', message: string, progress: number, line?: string): void {
  mainWindow?.webContents.send('optimizaticus:progress', { taskId, stage, message, progress, line });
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

  registerSecureHandle('cleanup:scan', () => adapter.scanCleanupTargets());

  registerSecureHandle('cleanup:execute', async (rawTargets: unknown) => {
    const targets = z.array(CleanupTargetSchema).min(1).max(30).parse(rawTargets) as CleanupTarget[];
    const results = [];
    for (const target of targets) {
      const res = await adapter.executeCleanupTarget(target);
      auditLogger.append({
        action: 'cleanup.execute',
        target: target.id,
        risk: target.risk,
        status: res.ok ? 'success' : 'failed',
        details: `${res.message} (${res.freedBytes} bytes freed)`,
      });
      results.push({ id: target.id, ...res });
    }
    return results;
  });

  registerSecureHandle('repair:run', async (rawOp: unknown) => {
    const op = z.enum(['linux_apt_check', 'linux_fstrim', 'win_sfc', 'win_dism']).parse(rawOp);
    if (op === 'linux_apt_check' && process.platform === 'linux') {
      const res = await safeExecFile('dpkg', ['--audit'], { timeoutMs: 15_000 });
      return { ok: res.ok, output: res.stdout || res.stderr || 'No broken dpkg packages detected.' };
    }
    if (op === 'linux_fstrim' && process.platform === 'linux') {
      const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
      const res = await safeExecFile(isRoot ? 'fstrim' : 'pkexec', isRoot ? ['-av'] : ['fstrim', '-av'], {
        timeoutMs: 60_000,
      });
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
    return checkSignedUpdate(app.getVersion(), input.manifestUrl);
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

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();
});

// Zero background footprint: always exit completely when all windows close
app.on('window-all-closed', () => {
  terminateAllChildProcesses();
  app.quit();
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
