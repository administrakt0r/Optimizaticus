import { describe, expect, it } from 'vitest';
import {
  buildCancelShutdownCommand,
  buildScheduleShutdownCommand,
  MAX_SHUTDOWN_MINUTES,
  MIN_SHUTDOWN_MINUTES,
  validateShutdownMinutes,
} from '../core/power/shutdownTimer';

describe('shutdownTimer', () => {
  it('validates allowed minute bounds strictly', () => {
    expect(validateShutdownMinutes(MIN_SHUTDOWN_MINUTES).valid).toBe(true);
    expect(validateShutdownMinutes(30).valid).toBe(true);
    expect(validateShutdownMinutes(MAX_SHUTDOWN_MINUTES).valid).toBe(true);

    expect(validateShutdownMinutes(0).valid).toBe(false);
    expect(validateShutdownMinutes(-10).valid).toBe(false);
    expect(validateShutdownMinutes(MAX_SHUTDOWN_MINUTES + 1).valid).toBe(false);
    expect(validateShutdownMinutes(12.5).valid).toBe(false);
    expect(validateShutdownMinutes(Number.NaN).valid).toBe(false);
    expect(validateShutdownMinutes(Number.POSITIVE_INFINITY).valid).toBe(false);
  });

  it('builds safe parameterized schedule commands for linux and win32', () => {
    const linuxCmd = buildScheduleShutdownCommand('linux', 45);
    expect(linuxCmd.command).toBe('shutdown');
    expect(linuxCmd.args).toEqual(['-h', '+45']);
    expect(linuxCmd.delaySeconds).toBe(2700);

    const winCmd = buildScheduleShutdownCommand('win32', 45);
    expect(winCmd.command).toBe('shutdown.exe');
    expect(winCmd.args).toEqual(['/s', '/t', '2700']);
    expect(winCmd.delaySeconds).toBe(2700);
  });

  it('throws on invalid delay when building schedule command', () => {
    expect(() => buildScheduleShutdownCommand('linux', 0)).toThrow();
    expect(() => buildScheduleShutdownCommand('win32', 2000)).toThrow();
  });

  it('builds safe parameterized cancel commands for linux and win32', () => {
    expect(buildCancelShutdownCommand('linux')).toEqual({
      command: 'shutdown',
      args: ['-c'],
    });
    expect(buildCancelShutdownCommand('linux', true)).toEqual({
      command: 'pkexec',
      args: ['shutdown', '-c'],
    });
    expect(buildCancelShutdownCommand('win32')).toEqual({
      command: 'shutdown.exe',
      args: ['/a'],
    });
  });

  it('uses pkexec on linux when elevation is requested for scheduling', () => {
    const cmd = buildScheduleShutdownCommand('linux', 15, true);
    expect(cmd.command).toBe('pkexec');
    expect(cmd.args).toEqual(['shutdown', '-h', '+15']);
  });
});
