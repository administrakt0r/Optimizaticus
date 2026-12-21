import { contextBridge, ipcRenderer } from 'electron';
import type {
  AuditEntry,
  CleanupTarget,
  DriftReportItem,
  DryRunChange,
  ExecutionProgressEvent,
  LeftoverItem,
  PolicyProfile,
  ServiceItem,
  SnapshotRecord,
  SoftwareItem,
  StartupItem,
  SystemTelemetry,
  TweakState,
  UpdateCheckResult,
} from '../core/types';
import type { PresetDefinition } from '../core/catalog/presets';
import type { RemediationCandidate } from '../core/policy/policyEngine';
import type { ShutdownStatus } from '../core/power/shutdownTimer';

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

  scanCleanup: (): Promise<CleanupTarget[]> => ipcRenderer.invoke('cleanup:scan'),
  executeCleanup: (targets: CleanupTarget[]): Promise<Array<{ id: string; ok: boolean; freedBytes: number; message: string }>> =>
    ipcRenderer.invoke('cleanup:execute', targets),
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

  checkUpdates: (manifestUrl: string): Promise<UpdateCheckResult> => ipcRenderer.invoke('updates:check', { manifestUrl }),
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
