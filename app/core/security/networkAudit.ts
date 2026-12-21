import { safeExecFile } from '../exec/safeExec';
import type { PlatformId, RiskLevel } from '../types';

export interface ListeningPortItem {
  protocol: 'tcp' | 'udp';
  localAddress: string;
  port: number;
  pid?: number;
  processName?: string;
  exposedAllInterfaces: boolean;
  risk: RiskLevel;
  reason: string;
  remediation: string;
}

export interface NetworkAuditReport {
  platform: PlatformId;
  scannedAt: string;
  totalListening: number;
  exposedCount: number;
  riskyCount: number;
  cautionCount: number;
  safeCount: number;
  exposureScore: number;
  ports: ListeningPortItem[];
}

const HIGH_RISK_EXPOSED_PORTS: Record<number, { label: string; remediation: string }> = {
  21: { label: 'FTP (plaintext credentials)', remediation: 'Disable FTP or switch to SFTP/SSH.' },
  23: { label: 'Telnet (unencrypted remote shell)', remediation: 'Disable Telnet immediately and use SSH.' },
  445: { label: 'SMB file sharing', remediation: 'Restrict port 445 to trusted LAN subnets or VPN.' },
  2375: { label: 'Docker API (unauthenticated TCP)', remediation: 'Bind Docker to Unix socket or enable TLS mutual auth.' },
  3389: { label: 'RDP (Remote Desktop)', remediation: 'Place RDP behind a VPN and enforce NLA.' },
  5900: { label: 'VNC remote desktop', remediation: 'Tunnel VNC over SSH or bind to 127.0.0.1.' },
  6379: { label: 'Redis database', remediation: 'Bind Redis to 127.0.0.1 and enable authentication.' },
  9200: { label: 'Elasticsearch HTTP API', remediation: 'Restrict Elasticsearch to loopback/private network with auth.' },
  27017: { label: 'MongoDB database', remediation: 'Bind MongoDB to 127.0.0.1 and enforce authorization.' },
};

const KNOWN_CAUTION_EXPOSED_PORTS: Record<number, string> = {
  22: 'SSH exposed on all interfaces — ensure key-based auth and firewall rules.',
  80: 'HTTP exposed on all interfaces — redirect to HTTPS if public-facing.',
  443: 'HTTPS exposed on all interfaces — verify TLS configuration.',
  5353: 'mDNS discovery listening on all interfaces (normal on LAN).',
};

export function isAllInterfacesAddress(addr: string): boolean {
  const normalized = addr.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    normalized === '0.0.0.0' ||
    normalized === '::' ||
    normalized === '*' ||
    normalized === '::0'
  );
}

export function isLoopbackAddress(addr: string): boolean {
  const normalized = addr.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return normalized === '127.0.0.1' || normalized === '::1' || normalized.startsWith('127.');
}

export function classifyListeningPort(input: {
  protocol: 'tcp' | 'udp';
  localAddress: string;
  port: number;
  pid?: number;
  processName?: string;
}): ListeningPortItem {
  const exposed = isAllInterfacesAddress(input.localAddress);
  const loopback = isLoopbackAddress(input.localAddress);

  let risk: RiskLevel = 'safe';
  let reason = 'Bound to loopback interface only.';
  let remediation = 'No external exposure detected.';

  if (exposed) {
    const highRisk = HIGH_RISK_EXPOSED_PORTS[input.port];
    if (highRisk) {
      risk = 'risky';
      reason = `Exposed on all interfaces: ${highRisk.label}`;
      remediation = highRisk.remediation;
    } else if (KNOWN_CAUTION_EXPOSED_PORTS[input.port]) {
      risk = 'caution';
      reason = KNOWN_CAUTION_EXPOSED_PORTS[input.port];
      remediation = 'Verify firewall rules restrict access to intended networks.';
    } else {
      risk = 'caution';
      reason = `Listening on all interfaces (${input.localAddress}:${input.port}).`;
      remediation = 'Bind to 127.0.0.1 if external access is not required.';
    }
  } else if (!loopback) {
    risk = 'caution';
    reason = `Listening on non-loopback address (${input.localAddress}:${input.port}).`;
    remediation = 'Confirm this interface should accept inbound connections.';
  }

  return {
    ...input,
    exposedAllInterfaces: exposed,
    risk,
    reason,
    remediation,
  };
}

function splitHostPort(endpoint: string): { host: string; port: number } | null {
  const trimmed = endpoint.trim();
  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon <= 0 || lastColon === trimmed.length - 1) return null;
  const host = trimmed.slice(0, lastColon).replace(/^\[|\]$/g, '');
  const portStr = trimmed.slice(lastColon + 1);
  const port = Number.parseInt(portStr, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port };
}

export function parseLinuxSsOutput(output: string): ListeningPortItem[] {
  const results: ListeningPortItem[] = [];
  const lines = output.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('Netid')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 5) continue;

    const protoRaw = parts[0].toLowerCase();
    const protocol: 'tcp' | 'udp' = protoRaw.startsWith('udp') ? 'udp' : 'tcp';
    const state = parts[1].toUpperCase();
    if (protocol === 'tcp' && state !== 'LISTEN') continue;

    const localEndpoint = parts[4];
    const parsed = splitHostPort(localEndpoint);
    if (!parsed) continue;

    let pid: number | undefined;
    let processName: string | undefined;
    const procMatch = trimmed.match(/users:\(\("([^"]+)",pid=(\d+)/);
    if (procMatch) {
      processName = procMatch[1];
      pid = Number.parseInt(procMatch[2], 10);
    }

    results.push(
      classifyListeningPort({
        protocol,
        localAddress: parsed.host,
        port: parsed.port,
        pid,
        processName,
      }),
    );
  }

  return results;
}

export function parseWin32NetstatOutput(output: string): ListeningPortItem[] {
  const results: ListeningPortItem[] = [];
  const lines = output.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    const protoRaw = parts[0]?.toLowerCase();
    if (protoRaw !== 'tcp' && protoRaw !== 'udp') continue;

    if (protoRaw === 'tcp') {
      // TCP 0.0.0.0:135 0.0.0.0:0 LISTENING 1234
      if (parts.length < 5 || parts[3].toUpperCase() !== 'LISTENING') continue;
      const parsed = splitHostPort(parts[1]);
      if (!parsed) continue;
      const pid = Number.parseInt(parts[4], 10);
      results.push(
        classifyListeningPort({
          protocol: 'tcp',
          localAddress: parsed.host,
          port: parsed.port,
          pid: Number.isInteger(pid) ? pid : undefined,
        }),
      );
    } else {
      // UDP 0.0.0.0:5353 *:* 1234
      if (parts.length < 4) continue;
      const parsed = splitHostPort(parts[1]);
      if (!parsed) continue;
      const pid = Number.parseInt(parts[3], 10);
      results.push(
        classifyListeningPort({
          protocol: 'udp',
          localAddress: parsed.host,
          port: parsed.port,
          pid: Number.isInteger(pid) ? pid : undefined,
        }),
      );
    }
  }

  return results;
}

export function buildNetworkAuditReport(
  ports: ListeningPortItem[],
  platform: PlatformId,
): NetworkAuditReport {
  const sorted = [...ports].sort((a, b) => {
    const rank = { risky: 0, caution: 1, safe: 2 };
    return rank[a.risk] - rank[b.risk] || a.port - b.port;
  });

  const riskyCount = sorted.filter((p) => p.risk === 'risky').length;
  const cautionCount = sorted.filter((p) => p.risk === 'caution').length;
  const safeCount = sorted.filter((p) => p.risk === 'safe').length;
  const exposedCount = sorted.filter((p) => p.exposedAllInterfaces).length;
  const exposureScore = Math.min(100, riskyCount * 25 + cautionCount * 5);

  return {
    platform,
    scannedAt: new Date().toISOString(),
    totalListening: sorted.length,
    exposedCount,
    riskyCount,
    cautionCount,
    safeCount,
    exposureScore,
    ports: sorted,
  };
}

export async function auditNetworkExposure(
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): Promise<NetworkAuditReport> {
  let ports: ListeningPortItem[] = [];

  if (platform === 'win32') {
    const res = await safeExecFile('netstat.exe', ['-ano'], { timeoutMs: 12_000 });
    if (res.ok && res.stdout) {
      ports = parseWin32NetstatOutput(res.stdout);
    }
  } else {
    const res = await safeExecFile('ss', ['-tulnp'], { timeoutMs: 12_000 });
    if (res.ok && res.stdout) {
      ports = parseLinuxSsOutput(res.stdout);
    } else {
      const fallback = await safeExecFile('ss', ['-tuln'], { timeoutMs: 12_000 });
      if (fallback.ok && fallback.stdout) {
        ports = parseLinuxSsOutput(fallback.stdout);
      }
    }
  }

  return buildNetworkAuditReport(ports, platform);
}
