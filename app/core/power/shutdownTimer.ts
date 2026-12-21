import { resolveUnixBinary, safeExecFile } from '../exec/safeExec';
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
  usePkexec = false,
  linuxShutdownBin = 'shutdown',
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

  if (usePkexec) {
    const pkexecBin = resolveUnixBinary('pkexec');
    return {
      command: pkexecBin.exists ? pkexecBin.path : 'pkexec',
      args: [linuxShutdownBin, '-h', `+${minutes}`],
      delayMinutes: minutes,
      delaySeconds,
    };
  }

  return {
    command: linuxShutdownBin,
    args: ['-h', `+${minutes}`],
    delayMinutes: minutes,
    delaySeconds,
  };
}

/**
 * Builds parameterized (shell: false) command arguments to cancel a scheduled shutdown.
 */
export function buildCancelShutdownCommand(
  platform: PlatformId,
  usePkexec = false,
  linuxShutdownBin = 'shutdown',
): { command: string; args: string[] } {
  if (platform === 'win32') {
    return { command: 'shutdown.exe', args: ['/a'] };
  }
  if (usePkexec) {
    const pkexecBin = resolveUnixBinary('pkexec');
    return {
      command: pkexecBin.exists ? pkexecBin.path : 'pkexec',
      args: [linuxShutdownBin, '-c'],
    };
  }
  return { command: linuxShutdownBin, args: ['-c'] };
}

async function ensureLinuxShutdownBinary(usePkexec: boolean): Promise<{ path: string; ok: boolean; error?: string }> {
  const found = resolveUnixBinary('shutdown');
  if (found.exists) {
    return { path: found.path, ok: true };
  }

  // If shutdown is genuinely missing on Debian/Ubuntu, try installing systemd-sysv automatically.
  const aptGet = resolveUnixBinary('apt-get');
  if (aptGet.exists) {
    const pkexecBin = resolveUnixBinary('pkexec');
    const installCmd = usePkexec ? (pkexecBin.exists ? pkexecBin.path : 'pkexec') : aptGet.path;
    const installArgs = usePkexec
      ? [aptGet.path, 'install', '-y', 'systemd-sysv']
      : ['install', '-y', 'systemd-sysv'];
    const installRes = await safeExecFile(installCmd, installArgs, { timeoutMs: 120_000 });
    if (installRes.ok) {
      const recheck = resolveUnixBinary('shutdown');
      if (recheck.exists) {
        return { path: recheck.path, ok: true };
      }
    } else {
      return {
        path: 'shutdown',
        ok: false,
        error: `shutdown is missing and automatic install of systemd-sysv failed: ${installRes.stderr || installRes.stdout}`.trim(),
      };
    }
  }

  return {
    path: 'shutdown',
    ok: false,
    error: 'The "shutdown" command was not found in /usr/sbin, /sbin, /usr/bin, or /bin. Install systemd-sysv (Debian/Ubuntu) or systemd.',
  };
}

/**
 * Schedules a native OS shutdown after the specified number of minutes.
 * On non-root Linux sessions, resolves the absolute path to shutdown (so pkexec
 * finds it even when /sbin is omitted from PATH) and auto-installs systemd-sysv if absent.
 */
export async function scheduleSystemShutdown(
  minutes: number,
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<{ ok: boolean; scheduledForIso?: string; message: string }> {
  const check = validateShutdownMinutes(minutes);
  if (!check.valid) {
    return { ok: false, message: check.reason ?? 'Invalid shutdown delay.' };
  }

  const needsPkexec = platform === 'linux' && typeof process.getuid === 'function' && process.getuid() !== 0;
  let linuxBin = 'shutdown';
  if (platform === 'linux') {
    const ensured = await ensureLinuxShutdownBinary(needsPkexec);
    if (!ensured.ok) {
      return { ok: false, message: ensured.error ?? 'Failed to locate or install shutdown.' };
    }
    linuxBin = ensured.path;
  }

  const spec = buildScheduleShutdownCommand(platform, minutes, needsPkexec, linuxBin);
  const res = await safeExecFile(spec.command, spec.args, { timeoutMs: 30_000 });
  if (!res.ok) {
    return {
      ok: false,
      message: res.stderr || res.stdout || 'Failed to schedule system shutdown (elevation cancelled or unavailable).',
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
  const needsPkexec = platform === 'linux' && typeof process.getuid === 'function' && process.getuid() !== 0;
  let linuxBin = 'shutdown';
  if (platform === 'linux') {
    const found = resolveUnixBinary('shutdown');
    if (!found.exists) {
      return {
        ok: false,
        message: 'The "shutdown" command was not found in /usr/sbin, /sbin, /usr/bin, or /bin.',
      };
    }
    linuxBin = found.path;
  }

  const spec = buildCancelShutdownCommand(platform, needsPkexec, linuxBin);
  const res = await safeExecFile(spec.command, spec.args, { timeoutMs: 30_000 });
  if (!res.ok) {
    return {
      ok: false,
      message: res.stderr || res.stdout || 'No scheduled shutdown could be cancelled.',
    };
  }
  return { ok: true, message: 'Scheduled system shutdown cancelled.' };
}
