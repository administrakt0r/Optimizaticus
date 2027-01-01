export type PlatformId = 'win32' | 'linux';
export type RiskLevel = 'safe' | 'caution' | 'risky';
export type TweakCategory =
  | 'performance'
  | 'privacy'
  | 'power'
  | 'network'
  | 'ui'
  | 'repair';

export type PresetId =
  | 'recommended'
  | 'laptop_battery'
  | 'gaming_latency'
  | 'enterprise_hardened'
  | 'minimal';

export interface TweakDefinition {
  id: string;
  category: TweakCategory;
  platforms: PlatformId[];
  risk: RiskLevel;
  requiresAdmin: boolean;
  title: string;
  summary: string;
  technicalDetails: string;
  sideEffects: string;
  mitigation: string;
  presets: PresetId[];
  reversible: boolean;
}

export interface TweakState extends TweakDefinition {
  applied: boolean;
  supported: boolean;
  currentValue?: string;
  targetValue?: string;
}

export interface DryRunChange {
  tweakId: string;
  title: string;
  risk: RiskLevel;
  requiresAdmin: boolean;
  operations: string[];
  sideEffects: string;
}

export type SoftwareSource =
  | 'dpkg'
  | 'flatpak'
  | 'snap'
  | 'appimage'
  | 'win32_reg'
  | 'appx'
  | 'winget';

export type SafetyRating = 'protected' | 'caution' | 'safe' | 'bloatware';

export interface SoftwareItem {
  id: string;
  name: string;
  version: string;
  publisher: string;
  source: SoftwareSource;
  sizeBytes: number;
  installDate?: string;
  quietSupported: boolean;
  protected: boolean;
  protectionReason?: string;
  rating: SafetyRating;
  uninstallTarget: string;
  installLocation?: string;
}

export interface LeftoverItem {
  id: string;
  appName: string;
  path: string;
  kind: 'directory' | 'file' | 'config_residue' | 'registry_key';
  sizeBytes: number;
  safeToDelete: boolean;
  reason: string;
}

export type StartupSource =
  | 'xdg_user'
  | 'xdg_system'
  | 'systemd_user'
  | 'cron_reboot'
  | 'win_reg_hkcu'
  | 'win_reg_hklm'
  | 'win_startup_folder'
  | 'win_scheduled_task';

export interface StartupItem {
  id: string;
  name: string;
  command: string;
  source: StartupSource;
  enabled: boolean;
  impact: 'low' | 'medium' | 'high' | 'unknown';
  location: string;
  publisher?: string;
  protected: boolean;
}

export interface ServiceItem {
  name: string;
  displayName: string;
  state: 'running' | 'stopped' | 'other';
  startupType: 'enabled' | 'disabled' | 'manual' | 'static' | 'masked' | 'unknown';
  description: string;
  protected: boolean;
  recommendation?: 'keep' | 'optional_disable' | 'safe_manual';
  risk: RiskLevel;
}

export type CleanupCategory =
  | 'system'
  | 'package_manager'
  | 'dev_cache'
  | 'toolchain'
  | 'shader_gpu'
  | 'logs';

export interface CleanupTarget {
  id: string;
  title: string;
  description: string;
  path: string;
  sizeBytes: number;
  risk: RiskLevel;
  requiresAdmin: boolean;
  category?: CleanupCategory;
  explanation?: string;
  commandBacked?: boolean;
  docId?: string;
}

export type ContainerRuntimeId = 'docker' | 'podman' | 'nerdctl';

export type ContainerCleanupKind =
  | 'build_cache'
  | 'build_cache_all'
  | 'dangling_images'
  | 'unused_images'
  | 'stopped_containers'
  | 'unused_volumes'
  | 'unused_networks'
  | 'storage_info';

export interface ContainerCleanupTarget {
  id: string;
  runtime: ContainerRuntimeId;
  kind: ContainerCleanupKind;
  title: string;
  description: string;
  totalCount: number;
  totalBytes: number;
  reclaimableBytes: number;
  risk: RiskLevel;
  canPurge: boolean;
  commandPreview: string;
}

export interface ContainerRuntimeStatus {
  runtime: ContainerRuntimeId;
  version: string;
  daemonRunning: boolean;
  note?: string;
}

export interface ContainerScanResult {
  detectedRuntimes: ContainerRuntimeStatus[];
  targets: ContainerCleanupTarget[];
}

export interface ProjectArtifactItem {
  id: string;
  path: string;
  projectName: string;
  projectRoot: string;
  artifactType: string;
  manifestFile: string;
  sizeBytes: number;
  modifiedAtMs: number;
  staleDays: number;
  risk: RiskLevel;
}

export type LargeFileCategory =
  | 'disk_vm'
  | 'archive'
  | 'container_model'
  | 'installer'
  | 'log_dump'
  | 'media'
  | 'other';

export interface LargeFileEntry {
  path: string;
  name: string;
  extension: string;
  sizeBytes: number;
  modifiedAtMs: number;
  category: LargeFileCategory;
  protectedReason?: string;
}

export interface LargeFilesScanResult {
  rootDir: string;
  scannedFiles: number;
  scannedDirs: number;
  truncated: boolean;
  files: LargeFileEntry[];
}

export interface GitHubReleaseAssetInfo {
  name: string;
  sizeBytes: number;
  downloadUrl: string;
  sha256?: string;
  contentType?: string;
}

export interface GitHubUpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  repo: string;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
  releasePageUrl?: string;
  recommendedAsset?: GitHubReleaseAssetInfo;
  assets: GitHubReleaseAssetInfo[];
  error?: string;
}

export interface UpdateDownloadResult {
  ok: boolean;
  filePath?: string;
  sha256?: string;
  sha256Verified?: boolean;
  bytesDownloaded?: number;
  message: string;
}

export interface FeatureDocEntry {
  id: string;
  title: string;
  section: string;
  shortSummary: string;
  whatItDoes: string;
  howItWorksLinux: string;
  howItWorksWindows: string;
  safetyNotes: string;
  riskLevel: RiskLevel | 'info';
  githubUrl: string;
}

export interface SnapshotRecord {
  id: string;
  createdAt: string;
  platform: PlatformId;
  reason: string;
  tweakIds: string[];
  checksum: string;
  itemCount: number;
  restoredAt?: string;
  artifacts: SnapshotArtifact[];
}

export interface SnapshotArtifact {
  kind: 'tweak_state' | 'startup_file' | 'sysctl' | 'service' | 'registry' | 'package_list';
  key: string;
  previousValue: string;
  targetPath?: string;
}

export interface AuditEntry {
  seq: number;
  timestamp: string;
  user: string;
  platform: PlatformId;
  action: string;
  target: string;
  risk: RiskLevel | 'info';
  snapshotId?: string;
  status: 'success' | 'failed' | 'blocked' | 'dry_run';
  details: string;
  prevHash: string;
  entryHash: string;
}

export interface SystemTelemetry {
  platform: PlatformId;
  osName: string;
  osVersion: string;
  hostname: string;
  arch: string;
  isAdmin: boolean;
  cpuModel: string;
  cpuCores: number;
  cpuLoadPercent: number;
  memTotalBytes: number;
  memUsedBytes: number;
  diskTotalBytes: number;
  diskUsedBytes: number;
  uptimeSeconds: number;
  isLaptop: boolean;
  batteryPercent?: number;
  batteryCharging?: boolean;
  batteryHealthPercent?: number;
  powerProfile?: string;
  postureScore: number;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  verifiedSignature: boolean;
  sha256?: string;
  releaseNotes?: string;
  downloadUrl?: string;
  error?: string;
}

export interface PolicyProfile {
  schemaVersion: 1;
  name: string;
  exportedAt: string;
  platform: PlatformId | 'all';
  enabledTweakIds: string[];
  disabledStartupNames: string[];
  disabledServiceNames: string[];
  allowRiskyTweaks: boolean;
}

export interface DriftReportItem {
  tweakId: string;
  title: string;
  expectedApplied: boolean;
  actualApplied: boolean;
  status: 'compliant' | 'drift' | 'unsupported';
}

export interface ExecutionProgressEvent {
  taskId: string;
  stage: 'snapshot' | 'running' | 'completed' | 'failed';
  message: string;
  progress: number;
  line?: string;
}

export interface UpdateState {
  mode: 'source' | 'packaged';
  phase: 'idle' | 'checking' | 'current' | 'available' | 'installing' | 'ready' | 'blocked' | 'error';
  version: string;
  revision: string;
  changes: string[];
  message: string;
  lastCheckedAt?: string;
  autoCheck: boolean;
  autoInstall: boolean;
  asset?: GitHubReleaseAssetInfo;
}
