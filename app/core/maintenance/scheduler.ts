import fs from 'node:fs';
import path from 'node:path';
import { getAppDataDir } from '../audit/auditLog';

export type CleanCategory = 'system_temp' | 'app_caches' | 'browser_caches';

export interface MaintenanceSchedule {
  autoCleanEnabled: boolean;
  autoCleanFrequencyDays: number;
  categories: CleanCategory[];
  reminderEnabled: boolean;
  reminderIntervalDays: number;
  lastCleanedIso?: string;
  snoozedUntilIso?: string;
}

export interface MaintenanceStatus {
  autoCleanDue: boolean;
  reminderDue: boolean;
  nextAutoCleanIso?: string;
  nextReminderIso?: string;
  daysSinceLastClean?: number;
}

export const DEFAULT_MAINTENANCE_SCHEDULE: MaintenanceSchedule = {
  autoCleanEnabled: false,
  autoCleanFrequencyDays: 7,
  categories: ['system_temp', 'app_caches', 'browser_caches'],
  reminderEnabled: true,
  reminderIntervalDays: 7,
};

function getSchedulePath(baseDir?: string): string {
  const dir = getAppDataDir(baseDir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return path.join(dir, 'maintenance-schedule.json');
}

export function loadMaintenanceSchedule(baseDir?: string): MaintenanceSchedule {
  const filePath = getSchedulePath(baseDir);
  try {
    if (!fs.existsSync(filePath)) return { ...DEFAULT_MAINTENANCE_SCHEDULE };
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<MaintenanceSchedule>;
    return {
      autoCleanEnabled: Boolean(raw.autoCleanEnabled),
      autoCleanFrequencyDays:
        typeof raw.autoCleanFrequencyDays === 'number' && raw.autoCleanFrequencyDays >= 1
          ? Math.min(90, Math.round(raw.autoCleanFrequencyDays))
          : DEFAULT_MAINTENANCE_SCHEDULE.autoCleanFrequencyDays,
      categories: Array.isArray(raw.categories) && raw.categories.length > 0
        ? raw.categories.filter((c): c is CleanCategory =>
            c === 'system_temp' || c === 'app_caches' || c === 'browser_caches',
          )
        : [...DEFAULT_MAINTENANCE_SCHEDULE.categories],
      reminderEnabled: raw.reminderEnabled ?? DEFAULT_MAINTENANCE_SCHEDULE.reminderEnabled,
      reminderIntervalDays:
        typeof raw.reminderIntervalDays === 'number' && raw.reminderIntervalDays >= 1
          ? Math.min(90, Math.round(raw.reminderIntervalDays))
          : DEFAULT_MAINTENANCE_SCHEDULE.reminderIntervalDays,
      lastCleanedIso: typeof raw.lastCleanedIso === 'string' ? raw.lastCleanedIso : undefined,
      snoozedUntilIso: typeof raw.snoozedUntilIso === 'string' ? raw.snoozedUntilIso : undefined,
    };
  } catch {
    return { ...DEFAULT_MAINTENANCE_SCHEDULE };
  }
}

export function saveMaintenanceSchedule(
  schedule: MaintenanceSchedule,
  baseDir?: string,
): MaintenanceSchedule {
  const filePath = getSchedulePath(baseDir);
  fs.writeFileSync(filePath, JSON.stringify(schedule, null, 2), { encoding: 'utf8', mode: 0o600 });
  return schedule;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function evaluateMaintenanceStatus(
  schedule: MaintenanceSchedule,
  nowMs: number = Date.now(),
): MaintenanceStatus {
  const lastMs = schedule.lastCleanedIso ? Date.parse(schedule.lastCleanedIso) : NaN;
  const snoozeMs = schedule.snoozedUntilIso ? Date.parse(schedule.snoozedUntilIso) : NaN;
  const validLast = Number.isFinite(lastMs);
  const daysSinceLastClean = validLast
    ? Math.max(0, Math.floor((nowMs - lastMs) / DAY_MS))
    : undefined;

  const nextAutoCleanMs = validLast ? lastMs + schedule.autoCleanFrequencyDays * DAY_MS : nowMs;
  const nextReminderMs = validLast ? lastMs + schedule.reminderIntervalDays * DAY_MS : nowMs;

  const isSnoozed = Number.isFinite(snoozeMs) && snoozeMs > nowMs;

  return {
    autoCleanDue: schedule.autoCleanEnabled && (!validLast || nowMs >= nextAutoCleanMs),
    reminderDue: schedule.reminderEnabled && !isSnoozed && (!validLast || nowMs >= nextReminderMs),
    nextAutoCleanIso: schedule.autoCleanEnabled ? new Date(nextAutoCleanMs).toISOString() : undefined,
    nextReminderIso: schedule.reminderEnabled ? new Date(nextReminderMs).toISOString() : undefined,
    daysSinceLastClean,
  };
}

export function markCleaningCompleted(baseDir?: string, nowIso = new Date().toISOString()): MaintenanceSchedule {
  const current = loadMaintenanceSchedule(baseDir);
  const updated: MaintenanceSchedule = {
    ...current,
    lastCleanedIso: nowIso,
    snoozedUntilIso: undefined,
  };
  return saveMaintenanceSchedule(updated, baseDir);
}

export function snoozeCleaningReminder(
  days = 1,
  baseDir?: string,
  nowMs = Date.now(),
): MaintenanceSchedule {
  const safeDays = Math.max(1, Math.min(30, Math.round(days)));
  const current = loadMaintenanceSchedule(baseDir);
  const updated: MaintenanceSchedule = {
    ...current,
    snoozedUntilIso: new Date(nowMs + safeDays * DAY_MS).toISOString(),
  };
  return saveMaintenanceSchedule(updated, baseDir);
}
