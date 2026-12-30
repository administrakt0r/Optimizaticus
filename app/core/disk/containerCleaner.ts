import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getSafeDirectorySizeBytes } from '../exec/pathGuard';
import { commandExists, safeExecFile } from '../exec/safeExec';
import type {
  ContainerCleanupKind,
  ContainerCleanupTarget,
  ContainerRuntimeId,
  ContainerRuntimeStatus,
  ContainerScanResult,
  PlatformId,
} from '../types';

const SIZE_UNIT_MULTIPLIERS: Record<string, number> = {
  b: 1,
  k: 1_000,
  kb: 1_000,
  kib: 1_024,
  m: 1_000_000,
  mb: 1_000_000,
  mib: 1_048_576,
  g: 1_000_000_000,
  gb: 1_000_000_000,
  gib: 1_073_741_824,
  t: 1_000_000_000_000,
  tb: 1_000_000_000_000,
  tib: 1_099_511_627_776,
};

/**
 * Parses Docker/Podman human-readable byte sizes such as "2.41GB", "512MiB",
 * "0B", or "1.24GB (100%)" into integer byte counts.
 */
export function parseHumanSizeToBytes(raw: string | undefined | null): number {
  if (!raw || typeof raw !== 'string') return 0;
  const cleaned = raw.trim().replace(/\([^)]*\)/g, '').replace(/,/g, '').trim();
  const match = cleaned.match(/^([0-9]+(?:\.[0-9]+)?)\s*([a-zA-Z]{0,3})$/);
  if (!match) return 0;
  const value = Number.parseFloat(match[1]);
  if (!Number.isFinite(value) || value < 0) return 0;
  const unitKey = (match[2] || 'b').toLowerCase();
  const mult = SIZE_UNIT_MULTIPLIERS[unitKey] ?? 1;
  return Math.round(value * mult);
}

interface RawDfRow {
  Type?: string;
  TotalCount?: string | number;
  Active?: string | number;
  Size?: string;
  Reclaimable?: string;
}

function normalizeDfRows(stdout: string): RawDfRow[] {
  const trimmed = stdout.trim();
  if (!trimmed) return [];

  // Podman outputs a JSON array; Docker outputs NDJSON lines.
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed as RawDfRow[];
      }
    } catch {
      return [];
    }
  }

  const rows: RawDfRow[] = [];
  for (const line of trimmed.split(/\r?\n/)) {
    const l = line.trim();
    if (!l.startsWith('{')) continue;
    try {
      rows.push(JSON.parse(l) as RawDfRow);
    } catch {
      // skip malformed line
    }
  }
  return rows;
}

function parseCount(val: string | number | undefined): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.round(val));
  if (typeof val === 'string') {
    const n = Number.parseInt(val.trim(), 10);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  }
  return 0;
}

/**
 * Parses `docker system df --format '{{json .}}'` or `podman system df --format json`
 * output into structured ContainerCleanupTarget entries.
 */
export function parseDockerSystemDfJson(
  stdout: string,
  runtime: ContainerRuntimeId = 'docker',
): ContainerCleanupTarget[] {
  const rows = normalizeDfRows(stdout);
  const targets: ContainerCleanupTarget[] = [];
  const label = runtime === 'docker' ? 'Docker' : runtime === 'podman' ? 'Podman' : 'nerdctl';

  for (const row of rows) {
    const typeName = (row.Type ?? '').toLowerCase();
    const totalCount = parseCount(row.TotalCount);
    const activeCount = parseCount(row.Active);
    const totalBytes = parseHumanSizeToBytes(row.Size);
    const reclaimableBytes = parseHumanSizeToBytes(row.Reclaimable);

    if (typeName.includes('build')) {
      targets.push({
        id: `${runtime}_build_cache`,
        runtime,
        kind: 'build_cache',
        title: `${label} BuildKit Cache (Unused)`,
        description:
          'Removes dangling/unused build cache layers left behind by past image builds while keeping active layer caches.',
        totalCount,
        totalBytes,
        reclaimableBytes,
        risk: 'safe',
        canPurge: true,
        commandPreview: `${runtime} builder prune -f`,
      });
      targets.push({
        id: `${runtime}_build_cache_all`,
        runtime,
        kind: 'build_cache_all',
        title: `${label} BuildKit Cache (All Layers)`,
        description:
          'Clears ALL build cache layers including recent ones. Reclaims maximum space; your next image build will rebuild from scratch.',
        totalCount,
        totalBytes,
        reclaimableBytes: totalBytes,
        risk: 'caution',
        canPurge: true,
        commandPreview: `${runtime} builder prune -a -f`,
      });
    } else if (typeName.includes('image')) {
      const inactiveCount = Math.max(0, totalCount - activeCount);
      targets.push({
        id: `${runtime}_dangling_images`,
        runtime,
        kind: 'dangling_images',
        title: `${label} Dangling Images (<none>)`,
        description:
          'Removes untagged intermediate/orphaned image layers replaced during rebuilds. Does not remove tagged images.',
        totalCount: inactiveCount,
        totalBytes,
        reclaimableBytes,
        risk: 'safe',
        canPurge: true,
        commandPreview: `${runtime} image prune -f`,
      });
      targets.push({
        id: `${runtime}_unused_images`,
        runtime,
        kind: 'unused_images',
        title: `${label} All Unused Images`,
        description:
          'Removes every image not referenced by an existing container (including tagged base images). They can be re-pulled when needed.',
        totalCount: inactiveCount,
        totalBytes,
        reclaimableBytes,
        risk: 'caution',
        canPurge: true,
        commandPreview: `${runtime} image prune -a -f`,
      });
    } else if (typeName.includes('container')) {
      const stoppedCount = Math.max(0, totalCount - activeCount);
      targets.push({
        id: `${runtime}_stopped_containers`,
        runtime,
        kind: 'stopped_containers',
        title: `${label} Stopped Containers`,
        description:
          'Removes exited, dead, or created containers that are no longer running and frees their writable container layers.',
        totalCount: stoppedCount,
        totalBytes,
        reclaimableBytes,
        risk: 'safe',
        canPurge: true,
        commandPreview: `${runtime} container prune -f`,
      });
    } else if (typeName.includes('volume')) {
      const unusedCount = Math.max(0, totalCount - activeCount);
      targets.push({
        id: `${runtime}_unused_volumes`,
        runtime,
        kind: 'unused_volumes',
        title: `${label} Unused Local Volumes`,
        description:
          'Deletes unmounted local volumes. WARNING: may permanently delete unmounted databases or persistent app data.',
        totalCount: unusedCount,
        totalBytes,
        reclaimableBytes,
        risk: 'risky',
        canPurge: true,
        commandPreview: `${runtime} volume prune -f`,
      });
    }
  }

  if (rows.length > 0 && runtime !== 'nerdctl') {
    targets.push({
      id: `${runtime}_unused_networks`,
      runtime,
      kind: 'unused_networks',
      title: `${label} Unused Networks`,
      description: 'Removes custom bridge/overlay networks not attached to any active or stopped container.',
      totalCount: 0,
      totalBytes: 0,
      reclaimableBytes: 0,
      risk: 'safe',
      canPurge: true,
      commandPreview: `${runtime} network prune -f`,
    });
  }

  return targets;
}

/**
 * Returns strictly allowlisted argv arrays for container cleanup actions.
 * Never constructs shell strings.
 */
export function getContainerPurgeArgs(
  runtime: ContainerRuntimeId,
  kind: ContainerCleanupKind,
): string[] | null {
  if (kind === 'storage_info') return null;

  const baseMap: Record<ContainerCleanupKind, string[] | null> = {
    build_cache: ['builder', 'prune', '-f'],
    build_cache_all: ['builder', 'prune', '-a', '-f'],
    dangling_images: ['image', 'prune', '-f'],
    unused_images: ['image', 'prune', '-a', '-f'],
    stopped_containers: ['container', 'prune', '-f'],
    unused_volumes: ['volume', 'prune', '-f'],
    unused_networks: ['network', 'prune', '-f'],
    storage_info: null,
  };

  const args = baseMap[kind];
  if (!args) return null;

  if (runtime === 'nerdctl' && kind === 'unused_networks') {
    return ['network', 'prune', '-f'];
  }
  return [...args];
}

/**
 * Parses reclaimed byte messages from Docker/Podman/nerdctl prune output.
 * Example: "Total reclaimed space: 2.41GB"
 */
export function parseReclaimedSpaceOutput(output: string): number | null {
  if (!output) return null;
  const match = output.match(/Total\s+reclaimed\s+space:\s*([0-9]+(?:\.[0-9]+)?\s*[a-zA-Z]{0,3})/i);
  if (!match) return null;
  return parseHumanSizeToBytes(match[1]);
}

function getWindowsWslVhdxPaths(): string[] {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return [
    path.join(localAppData, 'Docker', 'wsl', 'data', 'ext4.vhdx'),
    path.join(localAppData, 'Docker', 'wsl', 'disk', 'docker_data.vhdx'),
  ];
}

export async function scanContainerRuntimes(platform: PlatformId): Promise<ContainerScanResult> {
  const detectedRuntimes: ContainerRuntimeStatus[] = [];
  const targets: ContainerCleanupTarget[] = [];

  // 1. Docker
  if (await commandExists('docker')) {
    const verRes = await safeExecFile('docker', ['--version'], { timeoutMs: 8_000 });
    const version = (verRes.stdout || verRes.stderr).trim().split(/\r?\n/)[0] || 'Docker';
    const dfRes = await safeExecFile('docker', ['system', 'df', '--format', '{{json .}}'], {
      timeoutMs: 25_000,
    });
    if (dfRes.ok) {
      detectedRuntimes.push({ runtime: 'docker', version, daemonRunning: true });
      targets.push(...parseDockerSystemDfJson(dfRes.stdout, 'docker'));
    } else {
      const errText = (dfRes.stderr || dfRes.stdout || '').trim();
      const note = /permission denied/i.test(errText)
        ? 'Docker CLI is installed, but the current user lacks permission to access the Docker daemon socket (docker group).'
        : 'Docker CLI is installed, but the Docker daemon is not running.';
      detectedRuntimes.push({ runtime: 'docker', version, daemonRunning: false, note });
    }
  }

  // 2. Podman
  if (await commandExists('podman')) {
    const verRes = await safeExecFile('podman', ['--version'], { timeoutMs: 8_000 });
    const version = (verRes.stdout || verRes.stderr).trim().split(/\r?\n/)[0] || 'Podman';
    const dfRes = await safeExecFile('podman', ['system', 'df', '--format', 'json'], {
      timeoutMs: 25_000,
    });
    if (dfRes.ok) {
      detectedRuntimes.push({ runtime: 'podman', version, daemonRunning: true });
      targets.push(...parseDockerSystemDfJson(dfRes.stdout, 'podman'));
    } else {
      detectedRuntimes.push({
        runtime: 'podman',
        version,
        daemonRunning: false,
        note: 'Podman CLI is installed, but `podman system df` failed or machine is stopped.',
      });
    }
  }

  // 3. nerdctl (containerd / BuildKit)
  if (await commandExists('nerdctl')) {
    const verRes = await safeExecFile('nerdctl', ['--version'], { timeoutMs: 8_000 });
    const version = (verRes.stdout || verRes.stderr).trim().split(/\r?\n/)[0] || 'nerdctl';
    detectedRuntimes.push({
      runtime: 'nerdctl',
      version,
      daemonRunning: true,
      note: 'nerdctl prune actions execute directly against containerd/BuildKit.',
    });
    targets.push(
      {
        id: 'nerdctl_build_cache',
        runtime: 'nerdctl',
        kind: 'build_cache',
        title: 'nerdctl BuildKit Cache',
        description: 'Removes unused BuildKit build cache managed by containerd.',
        totalCount: 0,
        totalBytes: 0,
        reclaimableBytes: 0,
        risk: 'safe',
        canPurge: true,
        commandPreview: 'nerdctl builder prune -f',
      },
      {
        id: 'nerdctl_dangling_images',
        runtime: 'nerdctl',
        kind: 'dangling_images',
        title: 'nerdctl Dangling Images',
        description: 'Removes untagged dangling containerd images.',
        totalCount: 0,
        totalBytes: 0,
        reclaimableBytes: 0,
        risk: 'safe',
        canPurge: true,
        commandPreview: 'nerdctl image prune -f',
      },
      {
        id: 'nerdctl_stopped_containers',
        runtime: 'nerdctl',
        kind: 'stopped_containers',
        title: 'nerdctl Stopped Containers',
        description: 'Removes stopped containers managed by nerdctl.',
        totalCount: 0,
        totalBytes: 0,
        reclaimableBytes: 0,
        risk: 'safe',
        canPurge: true,
        commandPreview: 'nerdctl container prune -f',
      },
    );
  }

  // Informational storage footprint cards
  if (platform === 'win32') {
    for (const vhdx of getWindowsWslVhdxPaths()) {
      try {
        if (fs.existsSync(vhdx)) {
          const size = fs.statSync(vhdx).size;
          targets.push({
            id: `docker_wsl_vhdx_${path.basename(vhdx)}`,
            runtime: 'docker',
            kind: 'storage_info',
            title: `Docker Desktop WSL2 Disk (${path.basename(vhdx)})`,
            description:
              'WSL2 virtual disks grow automatically and do not always shrink after pruning. After purging Docker caches, run `wsl --shutdown` and compact via Optimize-VHD or diskpart.',
            totalCount: 1,
            totalBytes: size,
            reclaimableBytes: 0,
            risk: 'safe',
            canPurge: false,
            commandPreview: 'wsl --shutdown && Optimize-VHD -Path ... -Mode Full',
          });
        }
      } catch {
        // ignore unreadable WSL disk
      }
    }
  } else {
    const podmanRootlessDir = path.join(os.homedir(), '.local', 'share', 'containers', 'storage');
    if (fs.existsSync(podmanRootlessDir)) {
      const size = getSafeDirectorySizeBytes(podmanRootlessDir, 4);
      targets.push({
        id: 'podman_rootless_storage',
        runtime: 'podman',
        kind: 'storage_info',
        title: 'Rootless Podman Storage Directory',
        description: `Local overlay/image store at ${podmanRootlessDir}. Use the Podman prune actions above to safely reclaim unused layers.`,
        totalCount: 1,
        totalBytes: size,
        reclaimableBytes: 0,
        risk: 'safe',
        canPurge: false,
        commandPreview: 'podman system df',
      });
    }
  }

  return { detectedRuntimes, targets };
}

export async function purgeContainerTarget(
  target: ContainerCleanupTarget,
): Promise<{ ok: boolean; freedBytes: number; message: string; output: string }> {
  if (!target.canPurge || target.kind === 'storage_info') {
    return {
      ok: false,
      freedBytes: 0,
      message: `${target.title} is informational only and cannot be purged directly.`,
      output: '',
    };
  }

  const args = getContainerPurgeArgs(target.runtime, target.kind);
  if (!args) {
    return {
      ok: false,
      freedBytes: 0,
      message: `Unsupported container cleanup action: ${target.runtime} ${target.kind}`,
      output: '',
    };
  }

  const res = await safeExecFile(target.runtime, args, { timeoutMs: 180_000 });
  const combinedOutput = [res.stdout, res.stderr].filter(Boolean).join('\n').trim();
  if (!res.ok) {
    return {
      ok: false,
      freedBytes: 0,
      message: res.stderr || res.stdout || `Failed to run ${target.runtime} ${args.join(' ')}`,
      output: combinedOutput,
    };
  }

  const parsedReclaimed = parseReclaimedSpaceOutput(combinedOutput);
  const freedBytes = parsedReclaimed !== null ? parsedReclaimed : target.reclaimableBytes;
  return {
    ok: true,
    freedBytes,
    message: `Purged ${target.title}`,
    output: combinedOutput,
  };
}
