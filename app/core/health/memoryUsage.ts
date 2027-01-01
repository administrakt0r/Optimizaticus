import { safeExecFile } from '../exec/safeExec';

export interface MemoryGroup {
  name: string;
  bytes: number;
  count: number;
}

/** Sums resident memory per program. Input is `ps -eo rss=,comm=` (KiB, name). Shared pages count once per process. */
export function groupMemory(psOutput: string, limit = 6): MemoryGroup[] {
  const groups = new Map<string, MemoryGroup>();
  for (const line of psOutput.split('\n')) {
    const match = /^\s*(\d+)\s+(.+?)\s*$/.exec(line);
    if (!match) continue;
    const group = groups.get(match[2]) ?? { name: match[2], bytes: 0, count: 0 };
    group.bytes += Number(match[1]) * 1024;
    group.count += 1;
    groups.set(match[2], group);
  }
  return [...groups.values()].sort((a, b) => b.bytes - a.bytes).slice(0, limit);
}

export async function topMemory(): Promise<MemoryGroup[]> {
  if (process.platform === 'win32') {
    const res = await safeExecFile('tasklist', ['/fo', 'csv', '/nh']);
    if (!res.ok) throw new Error('Could not read memory usage.');
    const lines = res.stdout.split('\n').map((l) => l.split('","'));
    return groupMemory(
      lines.filter((c) => c.length >= 5).map((c) => `${c[4].replace(/\D/g, '')} ${c[0].replace(/"/g, '')}`).join('\n'),
    );
  }
  const res = await safeExecFile('ps', ['-eo', 'rss=,comm=']);
  if (!res.ok) throw new Error('Could not read memory usage.');
  return groupMemory(res.stdout);
}
