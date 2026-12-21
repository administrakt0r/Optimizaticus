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
  })
  .strict();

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

export const PurgeOptionsSchema = z
  .object({
    deleteBackups: z.boolean(),
    confirmPhrase: z.literal('PURGE OPTIMIZATICUS'),
  })
  .strict();
