import { z } from 'zod';

export const TweakIdsSchema = z.array(z.string().regex(/^[a-z0-9._-]+$/).max(80)).min(1).max(60);

export const SoftwareItemSchema = z
  .object({
    id: z.string().min(1).max(200),
    name: z.string().min(1).max(200),
    version: z.string().max(100),
    publisher: z.string().max(200),
    source: z.enum(['dpkg', 'flatpak', 'snap', 'appimage', 'win32_reg', 'appx', 'winget']),
    sizeBytes: z.number().nonnegative(),
    installDate: z.string().optional(),
    quietSupported: z.boolean(),
    protected: z.boolean(),
    protectionReason: z.string().optional(),
    rating: z.enum(['protected', 'caution', 'safe', 'bloatware']),
    uninstallTarget: z.string().max(500),
    installLocation: z.string().optional(),
  })
  .strict();

export const StartupItemSchema = z
  .object({
    id: z.string().min(1).max(200),
    name: z.string().min(1).max(200),
    command: z.string().max(1000),
    source: z.enum([
      'xdg_user',
      'xdg_system',
      'systemd_user',
      'cron_reboot',
      'win_reg_hkcu',
      'win_reg_hklm',
      'win_startup_folder',
      'win_scheduled_task',
    ]),
    enabled: z.boolean(),
    impact: z.enum(['low', 'medium', 'high', 'unknown']),
    location: z.string().max(500),
    publisher: z.string().optional(),
    protected: z.boolean(),
  })
  .strict();

export const ServiceActionSchema = z
  .object({
    name: z.string().regex(/^[a-zA-Z0-9._@-]+$/).max(160),
    action: z.enum(['start', 'stop', 'enable', 'disable']),
  })
  .strict();

export const LeftoverItemSchema = z
  .object({
    id: z.string().min(1).max(500),
    appName: z.string().min(1).max(200),
    path: z.string().min(1).max(600),
    kind: z.enum(['directory', 'file', 'config_residue', 'registry_key']),
    sizeBytes: z.number().nonnegative(),
    safeToDelete: z.boolean(),
    reason: z.string().max(300),
  })
  .strict();

export const CleanupTargetSchema = z
  .object({
    id: z.string().min(1).max(100),
    title: z.string().max(200),
    description: z.string().max(400),
    path: z.string().min(1).max(500),
    sizeBytes: z.number().nonnegative(),
    risk: z.enum(['safe', 'caution', 'risky']),
    requiresAdmin: z.boolean(),
    category: z.enum(['system', 'package_manager', 'dev_cache', 'toolchain', 'shader_gpu', 'logs']).optional(),
    explanation: z.string().max(800).optional(),
    commandBacked: z.boolean().optional(),
    docId: z.string().max(100).optional(),
  })
  .strict();

export const ContainerCleanupTargetSchema = z
  .object({
    id: z.string().min(1).max(120),
    runtime: z.enum(['docker', 'podman', 'nerdctl']),
    kind: z.enum([
      'build_cache',
      'build_cache_all',
      'dangling_images',
      'unused_images',
      'stopped_containers',
      'unused_volumes',
      'unused_networks',
      'storage_info',
    ]),
    title: z.string().min(1).max(200),
    description: z.string().max(600),
    totalCount: z.number().int().nonnegative(),
    totalBytes: z.number().nonnegative(),
    reclaimableBytes: z.number().nonnegative(),
    risk: z.enum(['safe', 'caution', 'risky']),
    canPurge: z.boolean(),
    commandPreview: z.string().max(300),
  })
  .strict();

export const ContainerCleanupTargetArraySchema = z.array(ContainerCleanupTargetSchema).min(1).max(50);

export const ScanProjectArtifactsSchema = z
  .object({
    rootDir: z.string().min(1).max(2048),
    maxDepth: z.number().int().min(1).max(6).optional(),
  })
  .strict();

export const DeletePathsBatchSchema = z
  .object({
    paths: z.array(z.string().min(1).max(2048)).min(1).max(500),
    mode: z.enum(['trash', 'permanent']),
  })
  .strict();

export const ScanLargestFilesSchema = z
  .object({
    rootDir: z.string().min(1).max(2048),
    limit: z.number().int().min(10).max(500).optional(),
    minSizeMb: z.number().min(0).max(50000).optional(),
  })
  .strict();

export const GitHubUpdateCheckSchema = z
  .object({
    repo: z
      .string()
      .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
      .optional(),
    includePrerelease: z.boolean().optional(),
  })
  .strict();

export const GitHubUpdateDownloadSchema = z
  .object({
    downloadUrl: z.string().url().max(2048),
    fileName: z.string().min(1).max(255),
    expectedSha256: z
      .string()
      .regex(/^[a-fA-F0-9]{64}$/)
      .optional(),
  })
  .strict();

export const UpdatePreferencesSchema = z.object({ autoCheck: z.boolean(), autoInstall: z.boolean() }).strict();

export const OpenDocUrlSchema = z
  .string()
  .url()
  .max(2048)
  .refine(
    (u) => u.startsWith('https://github.com/administrakt0r/Optimizaticus'),
    'URL must point to Optimizaticus GitHub repository',
  );

export const SnapshotIdSchema = z.string().regex(/^snap_[a-zA-Z0-9_]+$/).max(80);

export const UpdateCheckInputSchema = z
  .object({
    manifestUrl: z.string().url().startsWith('https://').max(400),
  })
  .strict();

export const PolicyProfileSchema = z
  .object({
    schemaVersion: z.literal(1),
    name: z.string().min(1).max(120),
    exportedAt: z.string().max(60),
    platform: z.enum(['win32', 'linux', 'all']),
    enabledTweakIds: z.array(z.string().max(80)).max(200),
    disabledStartupNames: z.array(z.string().max(160)).max(200),
    disabledServiceNames: z.array(z.string().max(160)).max(200),
    allowRiskyTweaks: z.boolean(),
  })
  .strict();

export const ShutdownMinutesSchema = z.number().int().min(1).max(1440);

export const KillProcessSchema = z
  .object({
    pid: z.number().int().min(2).max(4_194_304),
    force: z.boolean().optional(),
  })
  .strict();

export const DriverItemSchema = z
  .object({
    id: z.string().min(1).max(240),
    device: z.string().max(240),
    vendor: z.string().max(200),
    currentVersion: z.string().max(120),
    availableVersion: z.string().max(120).optional(),
    source: z.enum(['ubuntu_drivers', 'fwupd', 'lspci', 'win32_pnp', 'win32_pnputil']),
    status: z.enum(['update_available', 'installed', 'problem']),
    risk: z.enum(['safe', 'caution', 'risky']),
    installPackage: z.string().max(140).optional(),
  })
  .strict();

export const SoftwareUpdateItemSchema = z
  .object({
    id: z.string().min(1).max(240),
    name: z.string().min(1).max(200),
    packageId: z.string().min(1).max(180),
    currentVersion: z.string().max(120),
    availableVersion: z.string().max(120),
    source: z.enum(['apt', 'flatpak', 'snap', 'winget']),
    risk: z.enum(['safe', 'caution', 'risky']),
  })
  .strict();

export const MaintenanceScheduleSchema = z
  .object({
    autoCleanEnabled: z.boolean(),
    autoCleanFrequencyDays: z.number().int().min(1).max(90),
    categories: z.array(z.enum(['system_temp', 'app_caches', 'browser_caches'])).min(1).max(3),
    reminderEnabled: z.boolean(),
    reminderIntervalDays: z.number().int().min(1).max(90),
    lastCleanedIso: z.string().max(60).optional(),
    snoozedUntilIso: z.string().max(60).optional(),
  })
  .strict();

export const SafePathInputSchema = z.string().min(1).max(600);

export const SecureDeleteFileSchema = z
  .object({
    filePath: z.string().min(1).max(600),
    passes: z.union([z.literal(1), z.literal(3)]),
    confirmPhrase: z.literal('SECURE DELETE'),
  })
  .strict();

export const WipeFreeSpaceSchema = z
  .object({
    targetDir: z.string().min(1).max(600),
    sizeMb: z.number().int().min(1).max(4096),
    passes: z.union([z.literal(1), z.literal(3)]),
    confirmPhrase: z.literal('WIPE FREE SPACE'),
  })
  .strict();

export const CreateRestorePointSchema = z.string().min(1).max(100);

export const DeleteRestorePointSchema = z
  .object({
    id: z.string().min(1).max(100),
    provider: z.enum(['windows_vss', 'timeshift', 'snapper', 'none']),
    confirmPhrase: z.literal('DELETE RESTORE POINT'),
  })
  .strict();

export const PurgeOptionsSchema = z
  .object({
    deleteBackups: z.boolean(),
    confirmPhrase: z.literal('PURGE OPTIMIZATICUS'),
  })
  .strict();
