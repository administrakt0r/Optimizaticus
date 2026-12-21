import path from 'node:path';
import { safeExecFile } from '../exec/safeExec';
import type { PlatformId, RiskLevel } from '../types';

export interface RawProcessInfo {
  pid: number;
  ppid: number;
  name: string;
  user: string;
  cpuPercent: number;
  memoryMb: number;
  exePath: string;
  commandLine: string;
}

export interface ProcessInspectionItem extends RawProcessInfo {
  risk: RiskLevel;
  score: number;
  flags: string[];
  protected: boolean;
}

const PROTECTED_NAMES = new Set([
  'systemd',
  'init',
  'kthreadd',
  'csrss.exe',
  'wininit.exe',
  'lsass.exe',
  'services.exe',
  'smss.exe',
  'winlogon.exe',
  'system',
  'idle',
]);

const SYSTEM_LIKE_NAMES_WIN = new Set([
  'svchost.exe',
  'lsass.exe',
  'csrss.exe',
  'explorer.exe',
  'services.exe',
  'winlogon.exe',
  'conhost.exe',
  'taskhostw.exe',
]);

const SUSPICIOUS_PATH_PATTERNS_UNIX = [
  /^\/tmp\//i,
  /^\/var\/tmp\//i,
  /^\/dev\/shm\//i,
  /\/downloads\//i,
  /\/\.cache\//i,
];

const SUSPICIOUS_PATH_PATTERNS_WIN = [
  /\\appdata\\local\\temp\\/i,
  /\\windows\\temp\\/i,
  /\\downloads\\/i,
  /\\\$recycle\.bin\\/i,
  /\\users\\public\\/i,
];

const SUSPICIOUS_CMD_PATTERNS: Array<{ pattern: RegExp; weight: number; label: string }> = [
  { pattern: /(?:^|\s)(-enc|-encodedcommand)\s+[A-Za-z0-9+/=]{16,}/i, weight: 45, label: 'Base64-encoded PowerShell command' },
  { pattern: /\bpowershell(\.exe)?\b.*\s(-w\s+hidden|-windowstyle\s+hidden)\b/i, weight: 30, label: 'Hidden PowerShell window' },
  { pattern: /\b(curl|wget)\b.*\|\s*(sh|bash|zsh|python)/i, weight: 50, label: 'Remote download piped to shell' },
  { pattern: /\b(nc|ncat|netcat)\b.*\s-e\s+/i, weight: 50, label: 'Possible reverse shell (netcat -e)' },
  { pattern: /\bxmrig|stratum\+tcp|cryptonight|minerd\b/i, weight: 60, label: 'Possible cryptominer signature' },
  { pattern: /\bchmod\s+\+x\s+\/(tmp|var\/tmp|dev\/shm)\//i, weight: 35, label: 'Executable staged in temp/shm directory' },
  { pattern: /\b(iex|invoke-expression)\b/i, weight: 35, label: 'Dynamic Invoke-Expression execution' },
];

export function analyzeProcessRisk(proc: RawProcessInfo, platform: PlatformId): ProcessInspectionItem {
  const flags: string[] = [];
  let score = 0;

  const lowerName = proc.name.toLowerCase();
  const exe = proc.exePath || '';
  const cmd = proc.commandLine || '';

  const isProtected = proc.pid <= 1 || proc.pid === process.pid || PROTECTED_NAMES.has(lowerName);

  // Deleted binary still running (common persistence/malware evasion on Linux)
  if (platform === 'linux' && exe.includes('(deleted)')) {
    score += 45;
    flags.push('Running from a deleted executable binary');
  }

  // Temp/cache/shm execution path
  const pathPatterns = platform === 'win32' ? SUSPICIOUS_PATH_PATTERNS_WIN : SUSPICIOUS_PATH_PATTERNS_UNIX;
  if (exe && pathPatterns.some((re) => re.test(exe))) {
    score += 35;
    flags.push('Executable launched from temporary/staging directory');
  }

  // Masquerading system process name on Windows
  if (platform === 'win32' && SYSTEM_LIKE_NAMES_WIN.has(lowerName) && exe) {
    const normExe = exe.toLowerCase().replace(/\//g, '\\');
    if (!normExe.startsWith('c:\\windows\\')) {
      score += 55;
      flags.push(`System process name "${proc.name}" running outside C:\\Windows`);
    }
  }

  // Hidden dot-file executable on Linux outside standard dirs
  if (platform === 'linux' && exe) {
    const base = path.posix.basename(exe);
    if (base.startsWith('.') && base.length > 1) {
      score += 25;
      flags.push('Running hidden dot-file binary');
    }
  }

  // Suspicious command line patterns
  for (const rule of SUSPICIOUS_CMD_PATTERNS) {
    if (rule.pattern.test(cmd)) {
      score += rule.weight;
      flags.push(rule.label);
    }
  }

  // Resource anomaly flags (informational / caution)
  if (proc.cpuPercent >= 90) {
    score += 20;
    flags.push(`Very high CPU usage (${proc.cpuPercent.toFixed(1)}%)`);
  }
  if (proc.memoryMb >= 2048) {
    score += 10;
    flags.push(`High memory usage (${Math.round(proc.memoryMb)} MB)`);
  }

  const capped = Math.min(100, score);
  const risk: RiskLevel = capped >= 50 ? 'risky' : capped >= 20 ? 'caution' : 'safe';

  return {
    ...proc,
    risk,
    score: capped,
    flags,
    protected: isProtected,
  };
}

export function parseLinuxPsOutput(output: string): RawProcessInfo[] {
  const results: RawProcessInfo[] = [];
  const lines = output.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Format: pid ppid pcpu rss user comm args
    const match = trimmed.match(/^(\d+)\s+(\d+)\s+([0-9.]+)\s+(\d+)\s+(\S+)\s+(\S+)\s*(.*)$/);
    if (!match) continue;
    const pid = Number.parseInt(match[1], 10);
    const ppid = Number.parseInt(match[2], 10);
    const cpuPercent = Number.parseFloat(match[3]) || 0;
    const rssKb = Number.parseInt(match[4], 10) || 0;
    const user = match[5];
    const name = match[6];
    const commandLine = match[7] || name;
    const exeGuess = commandLine.split(/\s+/)[0] || '';
    results.push({
      pid,
      ppid,
      name,
      user,
      cpuPercent,
      memoryMb: Math.round((rssKb / 1024) * 10) / 10,
      exePath: exeGuess.startsWith('/') ? exeGuess : '',
      commandLine,
    });
  }
  return results;
}

export function parseWin32ProcessJson(jsonText: string): RawProcessInfo[] {
  if (!jsonText.trim()) return [];
  const parsed = JSON.parse(jsonText) as unknown;
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const results: RawProcessInfo[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const pid = Number(r.ProcessId ?? 0);
    if (!Number.isInteger(pid) || pid < 0) continue;
    const wsBytes = Number(r.WorkingSetSize ?? 0);
    results.push({
      pid,
      ppid: Number(r.ParentProcessId ?? 0),
      name: String(r.Name ?? 'unknown'),
      user: '',
      cpuPercent: 0,
      memoryMb: Math.round((wsBytes / (1024 * 1024)) * 10) / 10,
      exePath: r.ExecutablePath ? String(r.ExecutablePath) : '',
      commandLine: r.CommandLine ? String(r.CommandLine) : String(r.Name ?? ''),
    });
  }
  return results;
}

export async function listAndInspectProcesses(
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<ProcessInspectionItem[]> {
  let raw: RawProcessInfo[] = [];

  if (platform === 'win32') {
    const res = await safeExecFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine,WorkingSetSize | ConvertTo-Json -Compress',
      ],
      { timeoutMs: 20_000 },
    );
    if (res.ok && res.stdout.trim()) {
      try {
        raw = parseWin32ProcessJson(res.stdout);
      } catch {
        raw = [];
      }
    }
  } else {
    const res = await safeExecFile(
      'ps',
      ['-eo', 'pid=,ppid=,pcpu=,rss=,user=,comm=,args='],
      { timeoutMs: 15_000 },
    );
    if (res.ok && res.stdout) {
      raw = parseLinuxPsOutput(res.stdout);
    }
  }

  return raw
    .map((p) => analyzeProcessRisk(p, platform))
    .sort((a, b) => b.score - a.score || b.cpuPercent - a.cpuPercent || b.memoryMb - a.memoryMb);
}

export async function terminateProcessByPid(
  pid: number,
  force = false,
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<{ ok: boolean; message: string }> {
  if (!Number.isInteger(pid) || pid <= 1) {
    return { ok: false, message: 'Refusing to terminate system PID <= 1.' };
  }
  if (pid === process.pid) {
    return { ok: false, message: 'Refusing to terminate Optimizaticus itself.' };
  }

  if (platform === 'win32') {
    const args = [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Stop-Process -Id ${pid}${force ? ' -Force' : ''} -ErrorAction Stop`,
    ];
    const res = await safeExecFile('powershell.exe', args, { timeoutMs: 10_000 });
    return res.ok
      ? { ok: true, message: `Terminated process PID ${pid}.` }
      : { ok: false, message: res.stderr || res.stdout || `Failed to terminate PID ${pid}.` };
  }

  try {
    process.kill(pid, force ? 'SIGKILL' : 'SIGTERM');
    return { ok: true, message: `Sent ${force ? 'SIGKILL' : 'SIGTERM'} to PID ${pid}.` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : `Failed to terminate PID ${pid}.` };
  }
}
