import { contextBridge, ipcRenderer } from 'electron';
import type {
  AuditEntry,
  CleanupTarget,
  ContainerCleanupTarget,
  ContainerScanResult,
  DriftReportItem,
  DryRunChange,
  ExecutionProgressEvent,
  GitHubUpdateCheckResult,
  LargeFilesScanResult,
  LeftoverItem,
  PolicyProfile,
  ProjectArtifactItem,
  ServiceItem,
  SnapshotRecord,
  SoftwareItem,
  StartupItem,
  SystemTelemetry,
  TweakState,
  UpdateCheckResult,
  UpdateDownloadResult,
  UpdateState,
} from '../core/types';
import type { PresetDefinition } from '../core/catalog/presets';
import type { SystemRestoreListResult, SystemRestoreProvider } from '../core/backup/systemRestore';
import type { BrowserExtensionItem, ContextMenuItem } from '../core/browser/browserPlugins';
import type { DiskAnalysisResult, DuplicateScanResult } from '../core/disk/diskAnalyzer';
import type { HealthCheckReport } from '../core/health/healthCheck';
import type { MaintenanceSchedule, MaintenanceStatus } from '../core/maintenance/scheduler';
import type { RemediationCandidate } from '../core/policy/policyEngine';
import type { ShutdownStatus } from '../core/power/shutdownTimer';
import type { NetworkAuditReport } from '../core/security/networkAudit';
import type { ProcessInspectionItem } from '../core/security/processInspector';
import type { DriverItem, DriverScanResult } from '../core/updates/driverUpdater';
import type { SoftwareUpdateItem, SoftwareUpdateScanResult } from '../core/updates/softwareUpdater';

const api = {
  getTelemetry: (): Promise<SystemTelemetry> => ipcRenderer.invoke('system:telemetry'),
  listTweaks: (): Promise<TweakState[]> => ipcRenderer.invoke('tweaks:list'),
  listPresets: (): Promise<PresetDefinition[]> => ipcRenderer.invoke('tweaks:presets'),
  dryRunTweaks: (ids: string[]): Promise<DryRunChange[]> => ipcRenderer.invoke('tweaks:dryRun', ids),
  applyTweaks: (ids: string[]): Promise<{ snapshotId: string; results: Array<{ id: string; ok: boolean; message: string }> }> =>
    ipcRenderer.invoke('tweaks:apply', ids),

  listSoftware: (): Promise<SoftwareItem[]> => ipcRenderer.invoke('software:list'),
  uninstallBatch: (
    items: SoftwareItem[],
  ): Promise<{
    snapshotId: string;
    results: Array<{ id: string; name: string; ok: boolean; message: string }>;
    leftovers: LeftoverItem[];
  }> => ipcRenderer.invoke('software:uninstallBatch', items),
  scanLeftovers: (appName: string): Promise<LeftoverItem[]> => ipcRenderer.invoke('software:scanLeftovers', appName),
  deleteLeftovers: (items: LeftoverItem[]): Promise<{ deletedIds: string[]; errors: string[]; freedBytes: number }> =>
    ipcRenderer.invoke('software:deleteLeftovers', items),

  listStartup: (): Promise<StartupItem[]> => ipcRenderer.invoke('startup:list'),
  toggleStartup: (item: StartupItem, enabled: boolean): Promise<{ ok: boolean; previousState: string; message: string }> =>
    ipcRenderer.invoke('startup:toggle', item, enabled),
  deleteStartup: (item: StartupItem): Promise<{ ok: boolean; previousState: string; message: string }> =>
    ipcRenderer.invoke('startup:delete', item),

  listServices: (): Promise<ServiceItem[]> => ipcRenderer.invoke('services:list'),
  serviceAction: (name: string, action: 'start' | 'stop' | 'enable' | 'disable'): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('services:action', { name, action }),

  getShutdownStatus: (): Promise<ShutdownStatus> => ipcRenderer.invoke('power:getShutdownStatus'),
  scheduleShutdown: (
    minutes: number,
  ): Promise<{ ok: boolean; scheduledForIso?: string; message: string; status: ShutdownStatus }> =>
    ipcRenderer.invoke('power:scheduleShutdown', minutes),
  cancelShutdown: (): Promise<{ ok: boolean; message: string; status: ShutdownStatus }> =>
    ipcRenderer.invoke('power:cancelShutdown'),

  getAppVersion: (): Promise<string> => ipcRenderer.invoke('app:getVersion'),
  openDocUrl: (url: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('docs:openExternal', url),

  scanCleanup: (): Promise<CleanupTarget[]> => ipcRenderer.invoke('cleanup:scan'),
  executeCleanup: (targets: CleanupTarget[]): Promise<Array<{ id: string; ok: boolean; freedBytes: number; message: string }>> =>
    ipcRenderer.invoke('cleanup:execute', targets),
  scanContainers: (): Promise<ContainerScanResult> => ipcRenderer.invoke('containers:scan'),
  purgeContainers: (
    targets: ContainerCleanupTarget[],
  ): Promise<{ freedBytes: number; results: Array<{ id: string; ok: boolean; freedBytes: number; message: string; output: string }> }> =>
    ipcRenderer.invoke('containers:purge', targets),
  scanProjectArtifacts: (rootDir: string, maxDepth = 4): Promise<ProjectArtifactItem[]> =>
    ipcRenderer.invoke('cleanup:scanProjectArtifacts', { rootDir, maxDepth }),
  removeProjectArtifacts: (
    paths: string[],
    mode: 'trash' | 'permanent',
  ): Promise<{ removedCount: number; freedBytes: number; failures: Array<{ path: string; reason: string }> }> =>
    ipcRenderer.invoke('cleanup:removeProjectArtifacts', { paths, mode }),
  runRepair: (op: 'linux_apt_check' | 'linux_fstrim' | 'win_sfc' | 'win_dism'): Promise<{ ok: boolean; output: string }> =>
    ipcRenderer.invoke('repair:run', op),

  listSnapshots: (): Promise<SnapshotRecord[]> => ipcRenderer.invoke('snapshots:list'),
  restoreSnapshot: (id: string): Promise<{ ok: boolean; message: string }> => ipcRenderer.invoke('snapshots:restore', id),

  listAudit: (): Promise<AuditEntry[]> => ipcRenderer.invoke('audit:list'),
  verifyAuditIntegrity: (): Promise<{ valid: boolean; totalEntries: number; brokenAtSeq?: number; reason?: string }> =>
    ipcRenderer.invoke('audit:verify'),
  exportPolicy: (): Promise<{ saved: boolean; path?: string }> => ipcRenderer.invoke('policy:export'),
  checkDrift: (profile: PolicyProfile): Promise<DriftReportItem[]> => ipcRenderer.invoke('policy:checkDrift', profile),
  planPolicyRemediation: (profile: PolicyProfile): Promise<RemediationCandidate[]> =>
    ipcRenderer.invoke('policy:planRemediation', profile),
  exportComplianceReport: (
    profile?: PolicyProfile,
  ): Promise<{ saved: boolean; path?: string; format?: 'json' | 'markdown'; overallStatus: 'compliant' | 'attention_required' | 'critical' }> =>
    ipcRenderer.invoke('policy:exportComplianceReport', profile),

  topMemory: (): Promise<Array<{ name: string; bytes: number; count: number }>> => ipcRenderer.invoke('system:topMemory'),
  onBusy: (listener: (busy: boolean) => void): (() => void) => {
    const handler = (_event: unknown, busy: boolean) => listener(busy);
    ipcRenderer.on('optimizaticus:busy', handler);
    return () => {
      ipcRenderer.removeListener('optimizaticus:busy', handler);
    };
  },

  getUpdateState: (): Promise<UpdateState> => ipcRenderer.invoke('selfUpdate:get'),
  checkForUpdate: (): Promise<UpdateState> => ipcRenderer.invoke('selfUpdate:check'),
  installUpdate: (): Promise<UpdateState> => ipcRenderer.invoke('selfUpdate:install'),
  restartForUpdate: (): Promise<void> => ipcRenderer.invoke('selfUpdate:restart'),
  setUpdatePreferences: (prefs: { autoCheck: boolean; autoInstall: boolean }): Promise<UpdateState> =>
    ipcRenderer.invoke('selfUpdate:preferences', prefs),
  onUpdateState: (listener: (state: UpdateState) => void): (() => void) => {
    const handler = (_event: unknown, state: UpdateState) => listener(state);
    ipcRenderer.on('optimizaticus:updateState', handler);
    return () => {
      ipcRenderer.removeListener('optimizaticus:updateState', handler);
    };
  },

  checkUpdates: (manifestUrl: string): Promise<UpdateCheckResult> => ipcRenderer.invoke('updates:check', { manifestUrl }),
  checkGitHubUpdates: (repo?: string, includePrerelease?: boolean): Promise<GitHubUpdateCheckResult> =>
    ipcRenderer.invoke('updates:checkGitHub', { repo, includePrerelease }),
  downloadGitHubUpdate: (
    downloadUrl: string,
    fileName: string,
    expectedSha256?: string,
  ): Promise<UpdateDownloadResult> =>
    ipcRenderer.invoke('updates:downloadGitHub', { downloadUrl, fileName, expectedSha256 }),

  listProcesses: (): Promise<ProcessInspectionItem[]> => ipcRenderer.invoke('processes:list'),
  auditNetwork: (): Promise<NetworkAuditReport> => ipcRenderer.invoke('network:audit'),
  killProcess: (pid: number, force?: boolean): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('processes:kill', { pid, force }),

  scanDrivers: (): Promise<DriverScanResult> => ipcRenderer.invoke('drivers:scan'),
  installDriver: (item: DriverItem): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('drivers:install', item),

  scanSoftwareUpdates: (): Promise<SoftwareUpdateScanResult> => ipcRenderer.invoke('softwareUpdates:scan'),
  applySoftwareUpdate: (item: SoftwareUpdateItem): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('softwareUpdates:apply', item),

  runFullHealthCheck: (): Promise<HealthCheckReport> => ipcRenderer.invoke('health:runFullCheck'),

  getMaintenanceSchedule: (): Promise<{ schedule: MaintenanceSchedule; status: MaintenanceStatus }> =>
    ipcRenderer.invoke('maintenance:get'),
  saveMaintenanceSchedule: (
    schedule: MaintenanceSchedule,
  ): Promise<{ schedule: MaintenanceSchedule; status: MaintenanceStatus }> =>
    ipcRenderer.invoke('maintenance:save', schedule),
  markCleaningCompleted: (): Promise<{ schedule: MaintenanceSchedule; status: MaintenanceStatus }> =>
    ipcRenderer.invoke('maintenance:markCleaned'),
  snoozeCleaningReminder: (days: number): Promise<{ schedule: MaintenanceSchedule; status: MaintenanceStatus }> =>
    ipcRenderer.invoke('maintenance:snooze', days),

  scanBrowserExtensions: (): Promise<BrowserExtensionItem[]> => ipcRenderer.invoke('browser:scanExtensions'),
  scanContextMenus: (): Promise<ContextMenuItem[]> => ipcRenderer.invoke('browser:scanContextMenus'),
  removeBrowserOrMenuPath: (targetPath: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('browser:removePath', targetPath),

  pickDirectory: (): Promise<string | null> => ipcRenderer.invoke('disk:pickDirectory'),
  pickFile: (): Promise<string | null> => ipcRenderer.invoke('disk:pickFile'),
  analyzeDisk: (dir: string): Promise<DiskAnalysisResult> => ipcRenderer.invoke('disk:analyze', dir),
  findDuplicates: (dir: string): Promise<DuplicateScanResult> => ipcRenderer.invoke('disk:findDuplicates', dir),
  findLargestFiles: (rootDir: string, limit = 100, minSizeMb = 25): Promise<LargeFilesScanResult> =>
    ipcRenderer.invoke('disk:findLargestFiles', { rootDir, limit, minSizeMb }),
  deleteFilesBatch: (
    paths: string[],
    mode: 'trash' | 'permanent',
  ): Promise<{ removedCount: number; freedBytes: number; failures: Array<{ path: string; reason: string }> }> =>
    ipcRenderer.invoke('disk:deleteFilesBatch', { paths, mode }),
  revealInFolder: (targetPath: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('disk:revealInFolder', targetPath),
  trashFile: (filePath: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('disk:trashFile', filePath),

  secureDeleteFile: (
    filePath: string,
    passes: 1 | 3,
  ): Promise<{ ok: boolean; passes: number; bytesOverwritten: number; message: string }> =>
    ipcRenderer.invoke('wipe:secureDeleteFile', { filePath, passes, confirmPhrase: 'SECURE DELETE' }),
  wipeFreeSpace: (
    targetDir: string,
    sizeMb: number,
    passes: 1 | 3,
  ): Promise<{ ok: boolean; bytesWritten: number; message: string }> =>
    ipcRenderer.invoke('wipe:freeSpace', { targetDir, sizeMb, passes, confirmPhrase: 'WIPE FREE SPACE' }),

  listRestorePoints: (): Promise<SystemRestoreListResult> => ipcRenderer.invoke('restore:list'),
  createRestorePoint: (description: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('restore:create', description),
  deleteRestorePoint: (id: string, provider: SystemRestoreProvider): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('restore:delete', { id, provider, confirmPhrase: 'DELETE RESTORE POINT' }),

  purgeSelf: (deleteBackups: boolean): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke('app:purgeSelf', { deleteBackups, confirmPhrase: 'PURGE OPTIMIZATICUS' }),

  onProgress: (cb: (evt: ExecutionProgressEvent) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: ExecutionProgressEvent) => cb(data);
    ipcRenderer.on('optimizaticus:progress', listener);
    return () => ipcRenderer.removeListener('optimizaticus:progress', listener);
  },
};

contextBridge.exposeInMainWorld('optimizaticus', api);

export type OptimizaticusBridge = typeof api;
