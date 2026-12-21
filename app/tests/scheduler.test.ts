import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_MAINTENANCE_SCHEDULE,
  evaluateMaintenanceStatus,
  loadMaintenanceSchedule,
  markCleaningCompleted,
  saveMaintenanceSchedule,
  snoozeCleaningReminder,
} from '../core/maintenance/scheduler';

const tmpDirs: string[] = [];
function makeTmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-sched-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('maintenance scheduler', () => {
  it('persists schedule and marks reminders due/cleared/snoozed', () => {
    const dir = makeTmp();
    const initial = loadMaintenanceSchedule(dir);
    expect(initial.reminderEnabled).toBe(DEFAULT_MAINTENANCE_SCHEDULE.reminderEnabled);

    const saved = saveMaintenanceSchedule(
      {
        ...initial,
        autoCleanEnabled: true,
        autoCleanFrequencyDays: 5,
        reminderIntervalDays: 3,
      },
      dir,
    );
    const nowMs = Date.parse('2026-12-21T12:00:00.000Z');
    const dueNow = evaluateMaintenanceStatus(saved, nowMs);
    expect(dueNow.autoCleanDue).toBe(true);
    expect(dueNow.reminderDue).toBe(true);

    const cleaned = markCleaningCompleted(dir, '2026-12-21T12:00:00.000Z');
    const afterClean = evaluateMaintenanceStatus(cleaned, nowMs + 60_000);
    expect(afterClean.autoCleanDue).toBe(false);
    expect(afterClean.reminderDue).toBe(false);

    const fourDaysLater = evaluateMaintenanceStatus(cleaned, nowMs + 4 * 24 * 60 * 60 * 1000);
    expect(fourDaysLater.reminderDue).toBe(true);
    expect(fourDaysLater.autoCleanDue).toBe(false);

    const snoozed = snoozeCleaningReminder(2, dir, nowMs + 4 * 24 * 60 * 60 * 1000);
    const whileSnoozed = evaluateMaintenanceStatus(snoozed, nowMs + 5 * 24 * 60 * 60 * 1000);
    expect(whileSnoozed.reminderDue).toBe(false);
  });
});
