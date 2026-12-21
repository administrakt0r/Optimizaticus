import { safeExecFile } from '../exec/safeExec';
import type { PlatformId } from '../types';

export const MIN_SHUTDOWN_MINUTES = 1;
export const MAX_SHUTDOWN_MINUTES = 1440; // 24 hours

export interface ShutdownCommandSpec {
  command: string;
  args: string[];
  delayMinutes: number;
  delaySeconds: number;
}

export interface ShutdownStatus {
  scheduled: boolean;
  scheduledForIso?: string;
  delayMinutes?: number;
}

/**
 * Validates that a requested shutdown delay is a safe integer in [1, 1440].
 */
export function validateShutdownMinutes(minutes: number): { valid: boolean; reason?: string } {
  if (!Number.isFinite(minutes) || !Number.isInteger(minutes)) {
    return { valid: false, reason: 'Shutdown delay must be a whole number of minutes.' };
  }
  if (minutes < MIN_SHUTDOWN_MINUTES || minutes > MAX_SHUTDOWN_MINUTES) {
    return {
      valid: false,
      reason: `Shutdown delay must be between ${MIN_SHUTDOWN_MINUTES} and ${MAX_SHUTDOWN_MINUTES} minutes.`,
    };
  }
  return { valid: true };
}

/**
 * Builds parameterized (shell: false) command arguments to schedule a system shutdown.
 */
export function buildScheduleShutdownCommand(
  platform: PlatformId,
  minutes: number,
): ShutdownCommandSpec {
  const check = validateShutdownMinutes(minutes);
  if (!check.valid) {
    throw new Error(check.reason ?? 'Invalid shutdown delay.');
  }

  const delaySeconds = minutes * 60;
  if (platform === 'win32') {
    return {
      command: 'shutdown.exe',
      args: ['/s', '/t', String(delaySeconds)],
      delayMinutes: minutes,
      delaySeconds,
    };
  }

  return {
    command: 'shutdown',
    args: ['-h', `+${minutes}`],
    delayMinutes: minutes,
    delaySeconds,
  };
}

/**
 * Builds parameterized (shell: false) command arguments to cancel a scheduled shutdown.
 */
export function buildCancelShutdownCommand(platform: PlatformId): { command: string; args: string[] } {
  if (platform === 'win32') {
    return { command: 'shutdown.exe', args: ['/a'] };
  }
  return { command: 'shutdown', args: ['-c'] };
}

/**
 * Schedules a native OS shutdown after the specified number of minutes.
 * Uses shell: false parameterized execution with zero background daemon overhead.
 */
export async function scheduleSystemShutdown(
  minutes: number,
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<{ ok: boolean; scheduledForIso?: string; message: string }> {
  const check = validateShutdownMinutes(minutes);
  if (!check.valid) {
    return { ok: false, message: check.reason ?? 'Invalid shutdown delay.' };
  }

  const spec = buildScheduleShutdownCommand(platform, minutes);
  const res = await safeExecFile(spec.command, spec.args, { timeoutMs: 10_000 });
  if (!res.ok) {
    return {
      ok: false,
      message: res.stderr || res.stdout || 'Failed to schedule system shutdown (may require elevated privileges).',
    };
  }

  const scheduledForIso = new Date(Date.now() + spec.delaySeconds * 1000).toISOString();
  return {
    ok: true,
    scheduledForIso,
    message: `System shutdown scheduled in ${minutes} minute(s).`,
  };
}

/**
 * Cancels any pending native OS shutdown.
 */
export async function cancelSystemShutdown(
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<{ ok: boolean; message: string }> {
  const spec = buildCancelShutdownCommand(platform);
  const res = await safeExecFile(spec.command, spec.args, { timeoutMs: 10_000 });
  if (!res.ok) {
    return {
      ok: false,
      message: res.stderr || res.stdout || 'No scheduled shutdown could be cancelled.',
    };
  }
  return { ok: true, message: 'Scheduled system shutdown cancelled.' };
}
