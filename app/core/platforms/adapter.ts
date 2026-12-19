import type {
  CleanupTarget,
  PlatformId,
  ServiceItem,
  SoftwareItem,
  StartupItem,
  SystemTelemetry,
} from '../types';

export interface PlatformAdapter {
  readonly platform: PlatformId;
  getTelemetry(postureScore?: number): Promise<SystemTelemetry>;
  listSoftware(): Promise<SoftwareItem[]>;
  uninstallSoftware(
    item: SoftwareItem,
    onLine: (line: string) => void,
  ): Promise<{ ok: boolean; message: string }>;
  listStartupItems(): Promise<StartupItem[]>;
  setStartupEnabled(item: StartupItem, enabled: boolean): Promise<{ ok: boolean; previousState: string; message: string }>;
  deleteStartupItem(item: StartupItem): Promise<{ ok: boolean; previousState: string; message: string }>;
  listServices(): Promise<ServiceItem[]>;
  setServiceState(name: string, action: 'start' | 'stop' | 'enable' | 'disable'): Promise<{ ok: boolean; message: string }>;
  scanCleanupTargets(): Promise<CleanupTarget[]>;
  executeCleanupTarget(target: CleanupTarget): Promise<{ ok: boolean; freedBytes: number; message: string }>;
  createSystemRestorePoint?(description: string): Promise<{ ok: boolean; message: string }>;
}
