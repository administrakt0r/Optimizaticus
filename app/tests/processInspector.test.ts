import { describe, expect, it } from 'vitest';
import {
  analyzeProcessRisk,
  parseLinuxPsOutput,
  parseWin32ProcessJson,
} from '../core/security/processInspector';

describe('processInspector', () => {
  it('flags deleted binary and temp staging path on Linux as risky', () => {
    const item = analyzeProcessRisk(
      {
        pid: 4242,
        ppid: 1,
        name: 'helper',
        user: 'alice',
        cpuPercent: 12,
        memoryMb: 50,
        exePath: '/tmp/.hidden (deleted)',
        commandLine: '/tmp/.hidden --run',
      },
      'linux',
    );
    expect(item.risk).toBe('risky');
    expect(item.score).toBeGreaterThanOrEqual(50);
    expect(item.flags.length).toBeGreaterThanOrEqual(2);
    expect(item.protected).toBe(false);
  });

  it('flags masquerading svchost.exe outside C:\\Windows and encoded PowerShell', () => {
    const item = analyzeProcessRisk(
      {
        pid: 999,
        ppid: 400,
        name: 'svchost.exe',
        user: '',
        cpuPercent: 5,
        memoryMb: 40,
        exePath: 'C:\\Users\\Public\\svchost.exe',
        commandLine: 'powershell.exe -w hidden -EncodedCommand QWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo=',
      },
      'win32',
    );
    expect(item.risk).toBe('risky');
    expect(item.flags.some((f) => f.includes('outside C:\\Windows'))).toBe(true);
    expect(item.flags.some((f) => f.includes('Base64-encoded'))).toBe(true);
  });

  it('flags cryptominer signatures and protects PID 1 / current process', () => {
    const miner = analyzeProcessRisk(
      {
        pid: 5555,
        ppid: 1,
        name: 'worker',
        user: 'bob',
        cpuPercent: 95,
        memoryMb: 256,
        exePath: '/usr/local/bin/worker',
        commandLine: 'xmrig --url stratum+tcp://pool.example:3333',
      },
      'linux',
    );
    expect(miner.risk).toBe('risky');

    const initProc = analyzeProcessRisk(
      {
        pid: 1,
        ppid: 0,
        name: 'systemd',
        user: 'root',
        cpuPercent: 0.1,
        memoryMb: 12,
        exePath: '/sbin/init',
        commandLine: '/sbin/init',
      },
      'linux',
    );
    expect(initProc.protected).toBe(true);
    expect(initProc.risk).toBe('safe');
  });

  it('parses Linux ps output and Windows CIM JSON', () => {
    const psSample = [
      '  123     1  1.5  20480 root     sshd            /usr/sbin/sshd -D',
      '  456   123 92.0 102400 alice    miner           /tmp/miner --pool test',
    ].join('\n');
    const parsedLinux = parseLinuxPsOutput(psSample);
    expect(parsedLinux).toHaveLength(2);
    expect(parsedLinux[0].pid).toBe(123);
    expect(parsedLinux[0].memoryMb).toBe(20);
    expect(parsedLinux[1].exePath).toBe('/tmp/miner');

    const winJson = JSON.stringify({
      ProcessId: 777,
      ParentProcessId: 400,
      Name: 'notepad.exe',
      ExecutablePath: 'C:\\Windows\\System32\\notepad.exe',
      CommandLine: 'notepad.exe foo.txt',
      WorkingSetSize: 10 * 1024 * 1024,
    });
    const parsedWin = parseWin32ProcessJson(winJson);
    expect(parsedWin).toHaveLength(1);
    expect(parsedWin[0].pid).toBe(777);
    expect(parsedWin[0].memoryMb).toBe(10);
  });
});
