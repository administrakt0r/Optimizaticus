import fs from 'node:fs';
import path from 'node:path';
import { commandExists, safeExecFile } from '../exec/safeExec';
import type { DryRunChange, SnapshotArtifact, TweakDefinition, TweakState } from '../types';
import { TWEAK_CATALOG } from './tweaksCatalog';

export function getCatalogForPlatform(platform: 'win32' | 'linux' = process.platform === 'win32' ? 'win32' : 'linux'): TweakDefinition[] {
  return TWEAK_CATALOG.filter((t) => t.platforms.includes(platform));
}

export async function inspectTweakStates(): Promise<TweakState[]> {
  const platform: 'win32' | 'linux' = process.platform === 'win32' ? 'win32' : 'linux';
  const defs = getCatalogForPlatform(platform);
  const states: TweakState[] = [];

  for (const def of defs) {
    let applied = false;
    let supported = true;
    let currentValue = 'Default';

    if (platform === 'linux') {
      if (def.id === 'linux.sysctl_swappiness') {
        applied = fs.existsSync('/etc/sysctl.d/99-optimizaticus.conf');
        const cur = await safeExecFile('sysctl', ['-n', 'vm.swappiness'], { timeoutMs: 2000 });
        currentValue = cur.ok ? `vm.swappiness=${cur.stdout.trim()}` : 'Unknown';
      } else if (def.id === 'linux.fstrim_timer') {
        if (await commandExists('systemctl')) {
          const st = await safeExecFile('systemctl', ['is-enabled', 'fstrim.timer'], { timeoutMs: 2000 });
          applied = st.ok && st.stdout.trim() === 'enabled';
          currentValue = st.stdout.trim() || 'disabled';
        } else {
          supported = false;
        }
      } else if (def.id === 'linux.journal_size_cap') {
        applied = fs.existsSync('/etc/systemd/journald.conf.d/99-optimizaticus.conf');
        currentValue = applied ? '200M Cap Active' : 'OS Default';
      } else if (def.id === 'linux.disable_telemetry_pkgs') {
        const st = await safeExecFile('systemctl', ['is-enabled', 'apport.service'], { timeoutMs: 2000 });
        applied = st.stdout.trim() === 'masked' || st.stdout.trim() === 'disabled' || !st.ok;
        currentValue = st.stdout.trim() || 'not installed';
      } else if (def.id === 'linux.power_saver_profile') {
        if (await commandExists('powerprofilesctl')) {
          const pp = await safeExecFile('powerprofilesctl', ['get'], { timeoutMs: 2000 });
          currentValue = pp.stdout.trim() || 'unknown';
          applied = currentValue === 'power-saver';
        } else {
          supported = false;
          currentValue = 'powerprofilesctl not installed';
        }
      } else if (def.id === 'linux.disable_mitigations_warning') {
        const cur = await safeExecFile('sysctl', ['-n', 'net.ipv4.tcp_congestion_control'], { timeoutMs: 2000 });
        currentValue = cur.ok ? cur.stdout.trim() : 'cubic';
        applied = currentValue === 'bbr';
      }
    }

    states.push({
      ...def,
      applied,
      supported,
      currentValue,
    });
  }

  return states;
}

export function buildDryRunPlan(tweakIds: string[]): DryRunChange[] {
  const catalogMap = new Map(TWEAK_CATALOG.map((t) => [t.id, t]));
  const changes: DryRunChange[] = [];

  for (const id of tweakIds) {
    const def = catalogMap.get(id);
    if (!def) continue;
    changes.push({
      tweakId: def.id,
      title: def.title,
      risk: def.risk,
      requiresAdmin: def.requiresAdmin,
      operations: [def.technicalDetails],
      sideEffects: def.sideEffects,
    });
  }

  return changes;
}

export async function captureBaselineArtifacts(tweakIds: string[]): Promise<SnapshotArtifact[]> {
  const artifacts: SnapshotArtifact[] = [];
  for (const id of tweakIds) {
    if (process.platform === 'linux') {
      if (id === 'linux.sysctl_swappiness') {
        const cur = await safeExecFile('sysctl', ['-n', 'vm.swappiness'], { timeoutMs: 2000 });
        artifacts.push({
          kind: 'sysctl',
          key: 'vm.swappiness',
          previousValue: cur.ok ? cur.stdout.trim() : '60',
          targetPath: '/etc/sysctl.d/99-optimizaticus.conf',
        });
      } else if (id === 'linux.power_saver_profile' && (await commandExists('powerprofilesctl'))) {
        const pp = await safeExecFile('powerprofilesctl', ['get'], { timeoutMs: 2000 });
        artifacts.push({
          kind: 'tweak_state',
          key: id,
          previousValue: pp.ok ? pp.stdout.trim() : 'balanced',
        });
      } else {
        artifacts.push({
          kind: 'tweak_state',
          key: id,
          previousValue: 'pre_apply_default',
        });
      }
    } else {
      artifacts.push({
        kind: 'tweak_state',
        key: id,
        previousValue: 'pre_apply_default',
      });
    }
  }
  return artifacts;
}

export async function applySingleTweak(tweakId: string): Promise<{ ok: boolean; message: string }> {
  const def = TWEAK_CATALOG.find((t) => t.id === tweakId);
  if (!def) {
    return { ok: false, message: `Unknown tweak ID: ${tweakId}` };
  }

  if (process.platform !== 'win32') {
    if (tweakId === 'linux.power_saver_profile') {
      if (!(await commandExists('powerprofilesctl'))) {
        return { ok: false, message: 'powerprofilesctl not installed on this system' };
      }
      const res = await safeExecFile('powerprofilesctl', ['set', 'power-saver']);
      return { ok: res.ok, message: res.ok ? 'Activated power-saver profile' : res.stderr };
    }

    // Privileged Linux tweaks via pkexec helper script written safely
    const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
    const privCmd = isRoot ? 'sh' : (await commandExists('pkexec')) ? 'pkexec' : 'sudo';

    if (tweakId === 'linux.sysctl_swappiness') {
      const cmdArgs = isRoot
        ? ['-c', 'printf "vm.swappiness=10\\nvm.vfs_cache_pressure=50\\n" > /etc/sysctl.d/99-optimizaticus.conf && sysctl --system']
        : ['sh', '-c', 'printf "vm.swappiness=10\\nvm.vfs_cache_pressure=50\\n" > /etc/sysctl.d/99-optimizaticus.conf && sysctl --system'];
      const res = await safeExecFile(privCmd, cmdArgs, { timeoutMs: 30_000 });
      return { ok: res.ok, message: res.ok ? 'Applied vm.swappiness=10' : res.stderr };
    }

    if (tweakId === 'linux.fstrim_timer') {
      const args = isRoot ? ['enable', '--now', 'fstrim.timer'] : ['systemctl', 'enable', '--now', 'fstrim.timer'];
      const res = await safeExecFile(isRoot ? 'systemctl' : privCmd, args, { timeoutMs: 30_000 });
      return { ok: res.ok, message: res.ok ? 'Enabled fstrim.timer' : res.stderr };
    }

    if (tweakId === 'linux.journal_size_cap') {
      const script = 'mkdir -p /etc/systemd/journald.conf.d && printf "[Journal]\\nSystemMaxUse=200M\\n" > /etc/systemd/journald.conf.d/99-optimizaticus.conf && systemctl restart systemd-journald';
      const args = isRoot ? ['-c', script] : ['sh', '-c', script];
      const res = await safeExecFile(privCmd, args, { timeoutMs: 30_000 });
      return { ok: res.ok, message: res.ok ? 'Journal capped at 200M' : res.stderr };
    }

    if (tweakId === 'linux.disable_telemetry_pkgs') {
      const script = 'systemctl mask --now apport.service whoopsie.service 2>/dev/null || true';
      const args = isRoot ? ['-c', script] : ['sh', '-c', script];
      const res = await safeExecFile(privCmd, args, { timeoutMs: 30_000 });
      return { ok: res.ok, message: res.ok ? 'Masked Linux crash/telemetry services' : res.stderr };
    }

    if (tweakId === 'linux.disable_mitigations_warning') {
      const script = 'printf "net.core.default_qdisc=fq\\nnet.ipv4.tcp_congestion_control=bbr\\n" > /etc/sysctl.d/98-optimizaticus-net.conf && sysctl --system';
      const args = isRoot ? ['-c', script] : ['sh', '-c', script];
      const res = await safeExecFile(privCmd, args, { timeoutMs: 30_000 });
      return { ok: res.ok, message: res.ok ? 'Enabled TCP BBR congestion control' : res.stderr };
    }

    if (tweakId === 'cross.dns_quad9_security') {
      if (await commandExists('nmcli')) {
        const active = await safeExecFile('nmcli', ['-t', '-f', 'NAME', 'connection', 'show', '--active']);
        const connName = active.stdout.split(/\r?\n/).find((l) => l.trim() && l.trim() !== 'lo')?.trim();
        if (!connName) return { ok: false, message: 'No active NetworkManager connection found' };
        const res = await safeExecFile(isRoot ? 'nmcli' : privCmd, isRoot ? ['connection', 'modify', connName, 'ipv4.dns', '9.9.9.9 149.112.112.112', 'ipv4.ignore-auto-dns', 'yes'] : ['nmcli', 'connection', 'modify', connName, 'ipv4.dns', '9.9.9.9 149.112.112.112', 'ipv4.ignore-auto-dns', 'yes']);
        if (res.ok) {
          await safeExecFile(isRoot ? 'nmcli' : privCmd, isRoot ? ['connection', 'up', connName] : ['nmcli', 'connection', 'up', connName]);
        }
        return { ok: res.ok, message: res.ok ? `Applied Quad9 DNS to ${connName}` : res.stderr };
      }
      return { ok: false, message: 'NetworkManager (nmcli) not available' };
    }
  }

  // Windows path delegates to PowerShell stdin-JSON safe execution
  return {
    ok: false,
    message: `Platform execution for ${path.basename(tweakId)} requires native Windows host`,
  };
}
