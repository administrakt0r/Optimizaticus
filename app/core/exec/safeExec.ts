import { execFile, spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const UNIX_BIN_DIRS = [
  '/usr/local/sbin',
  '/usr/local/bin',
  '/usr/sbin',
  '/usr/bin',
  '/sbin',
  '/bin',
];

/**
 * Resolves a Unix command to its absolute path across standard bin/sbin directories.
 * Essential for `pkexec`, which uses a restricted PATH that often omits `/sbin` and `/usr/sbin`.
 */
export function resolveUnixBinary(name: string): { path: string; exists: boolean } {
  if (!name || name.includes('/')) {
    return { path: name, exists: Boolean(name) && fs.existsSync(name) };
  }
  for (const dir of UNIX_BIN_DIRS) {
    const candidate = `${dir}/${name}`;
    if (fs.existsSync(candidate)) {
      return { path: candidate, exists: true };
    }
  }
  return { path: name, exists: false };
}

export interface ExecResult {
  ok: boolean;
  code: number;
  stdout: string;
  stderr: string;
}

const activeChildren = new Set<ChildProcess>();

/**
 * Terminates all tracked child processes cleanly on application exit.
 */
export function terminateAllChildProcesses(): void {
  for (const child of activeChildren) {
    try {
      if (!child.killed) {
        child.kill('SIGTERM');
      }
    } catch {
      // ignore already exited
    }
  }
  activeChildren.clear();
}

/**
 * Executes a binary with explicit argument array and `shell: false`.
 * Never interpolates user strings into a shell command.
 */
export async function safeExecFile(
  command: string,
  args: string[],
  options: { timeoutMs?: number; input?: string; cwd?: string } = {},
): Promise<ExecResult> {
  const timeout = options.timeoutMs ?? 20_000;
  if (options.input !== undefined) {
    return safeSpawnWithInput(command, args, options.input, timeout, options.cwd);
  }

  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      shell: false,
      timeout,
      cwd: options.cwd,
      maxBuffer: 10 * 1024 * 1024,
      env: {
        ...process.env,
        LC_ALL: 'C',
        LANG: 'C',
      },
    });
    return { ok: true, code: 0, stdout: stdout ?? '', stderr: stderr ?? '' };
  } catch (err: unknown) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      code: typeof e.code === 'number' ? e.code : 1,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? e.message ?? String(err),
    };
  }
}

function safeSpawnWithInput(
  command: string,
  args: string[],
  input: string,
  timeoutMs: number,
  cwd?: string,
): Promise<ExecResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      shell: false,
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
    });
    activeChildren.add(child);

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGTERM');
        activeChildren.delete(child);
        resolve({ ok: false, code: 124, stdout, stderr: `${stderr}\nProcess timed out after ${timeoutMs}ms`.trim() });
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        activeChildren.delete(child);
        resolve({ ok: false, code: 1, stdout, stderr: err.message });
      }
    });
    child.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        activeChildren.delete(child);
        resolve({ ok: code === 0, code: code ?? 1, stdout, stderr });
      }
    });

    child.stdin.on('error', () => {
      // Ignore EPIPE when the child exits before consuming all stdin.
    });
    child.stdin.write(input, 'utf8');
    child.stdin.end();
  });
}

/**
 * Streams stdout/stderr lines from a long-running command (e.g. uninstaller or SFC/apt)
 * with shell: false and clean process tracking.
 */
export function safeSpawnStream(
  command: string,
  args: string[],
  onLine: (line: string) => void,
  timeoutMs = 300_000,
): Promise<ExecResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
    });
    activeChildren.add(child);

    let stdout = '';
    let stderr = '';
    let stdoutBuf = '';
    let stderrBuf = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGTERM');
        activeChildren.delete(child);
        resolve({ ok: false, code: 124, stdout, stderr: `${stderr}\nTimed out`.trim() });
      }
    }, timeoutMs);

    const handleChunk = (chunk: Buffer, isErr: boolean) => {
      const text = chunk.toString('utf8');
      if (isErr) {
        stderr += text;
        stderrBuf += text;
        const lines = stderrBuf.split(/\r?\n/);
        stderrBuf = lines.pop() ?? '';
        for (const line of lines) {
          if (line.trim()) onLine(line);
        }
      } else {
        stdout += text;
        stdoutBuf += text;
        const lines = stdoutBuf.split(/\r?\n/);
        stdoutBuf = lines.pop() ?? '';
        for (const line of lines) {
          if (line.trim()) onLine(line);
        }
      }
    };

    child.stdout.on('data', (c: Buffer) => handleChunk(c, false));
    child.stderr.on('data', (c: Buffer) => handleChunk(c, true));
    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        activeChildren.delete(child);
        resolve({ ok: false, code: 1, stdout, stderr: err.message });
      }
    });
    child.on('close', (code) => {
      if (!settled) {
        if (stdoutBuf.trim()) onLine(stdoutBuf);
        if (stderrBuf.trim()) onLine(stderrBuf);
        settled = true;
        clearTimeout(timer);
        activeChildren.delete(child);
        resolve({ ok: code === 0, code: code ?? 1, stdout, stderr });
      }
    });
  });
}

/**
 * Checks whether a CLI binary exists in PATH without executing arbitrary shells.
 */
export async function commandExists(binary: string): Promise<boolean> {
  const checker = process.platform === 'win32' ? 'where.exe' : 'which';
  const res = await safeExecFile(checker, [binary], { timeoutMs: 3000 });
  return res.ok && res.stdout.trim().length > 0;
}
