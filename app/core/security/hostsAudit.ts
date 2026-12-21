import fs from 'node:fs';
import path from 'node:path';
import type { PlatformId, RiskLevel } from '../types';

export interface HostsEntry {
  lineNumber: number;
  ip: string;
  hostnames: string[];
  raw: string;
  risk: RiskLevel;
  score: number;
  flags: string[];
}

export interface HostsAuditReport {
  hostsPath: string;
  totalEntries: number;
  riskyCount: number;
  cautionCount: number;
  safeCount: number;
  duplicateHostnames: string[];
  overallRisk: RiskLevel;
  entries: HostsEntry[];
  readError?: string;
}

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '0.0.0.0', '::']);

const CRITICAL_SECURITY_DOMAINS = [
  'windowsupdate.com',
  'microsoft.com',
  'microsoftonline.com',
  'apple.com',
  'google.com',
  'googleapis.com',
  'github.com',
  'ubuntu.com',
  'debian.org',
  'virustotal.com',
  'malwarebytes.com',
  'bitdefender.com',
  'kaspersky.com',
  'avast.com',
  'avg.com',
  'norton.com',
  'eset.com',
  'cloudflare.com',
  'paypal.com',
  'stripe.com',
];

const LOCAL_EXPECTED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'local',
  'ip6-localhost',
  'ip6-loopback',
  'ip6-localnet',
  'ip6-mcastprefix',
  'ip6-allnodes',
  'ip6-allrouters',
  'ip6-allhosts',
  'broadcasthost',
]);

export function getHostsFilePath(platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux'): string {
  if (platform === 'win32') {
    const systemRoot = process.env.SystemRoot || 'C:\\Windows';
    return path.win32.join(systemRoot, 'System32', 'drivers', 'etc', 'hosts');
  }
  return '/etc/hosts';
}

function isLoopbackIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  return LOOPBACK_IPS.has(lower) || lower.startsWith('127.');
}

function isPrivateOrLinkLocalIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (isLoopbackIp(lower)) return true;
  if (lower.startsWith('10.') || lower.startsWith('192.168.') || lower.startsWith('169.254.')) return true;
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) return true;
  const m172 = lower.match(/^172\.(\d+)\./);
  if (m172) {
    const octet = Number.parseInt(m172[1], 10);
    return octet >= 16 && octet <= 31;
  }
  return false;
}

function isCriticalDomain(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return CRITICAL_SECURITY_DOMAINS.some((d) => lower === d || lower.endsWith(`.${d}`));
}

/**
 * Parses and risk-scores hosts file content for potential DNS hijacking,
 * security/update domain blocking, or duplicate overrides.
 * Pure, low-resource, shell:false safe.
 */
export function auditHostsContent(content: string, hostsPath = '/etc/hosts'): HostsAuditReport {
  const entries: HostsEntry[] = [];
  const hostnameCounts = new Map<string, number>();

  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const withoutComment = rawLine.split('#')[0]?.trim() ?? '';
    if (!withoutComment) continue;

    const tokens = withoutComment.split(/\s+/).filter(Boolean);
    if (tokens.length < 2) continue;

    const ip = tokens[0];
    const hostnames = tokens.slice(1);
    const flags: string[] = [];
    let score = 0;

    const isLoopback = isLoopbackIp(ip);
    const isPrivate = isPrivateOrLinkLocalIp(ip);

    for (const host of hostnames) {
      const lower = host.toLowerCase();
      hostnameCounts.set(lower, (hostnameCounts.get(lower) ?? 0) + 1);

      if (LOCAL_EXPECTED_HOSTS.has(lower)) {
        if (!isLoopback) {
          score += 55;
          flags.push(`Localhost alias "${host}" redirected to non-loopback IP ${ip}`);
        }
        continue;
      }

      if (isCriticalDomain(lower)) {
        if (isLoopback) {
          score += 50;
          flags.push(`Critical/security domain "${host}" blocked to ${ip}`);
        } else if (!isPrivate) {
          score += 65;
          flags.push(`Critical/security domain "${host}" redirected to external IP ${ip}`);
        } else {
          score += 30;
          flags.push(`Critical/security domain "${host}" overridden to private IP ${ip}`);
        }
      } else if (!isPrivate) {
        score += 20;
        flags.push(`Hostname "${host}" mapped to public IP ${ip}`);
      }
    }

    const capped = Math.min(100, score);
    const risk: RiskLevel = capped >= 50 ? 'risky' : capped >= 20 ? 'caution' : 'safe';

    entries.push({
      lineNumber: i + 1,
      ip,
      hostnames,
      raw: rawLine,
      risk,
      score: capped,
      flags,
    });
  }

  const duplicateHostnames = Array.from(hostnameCounts.entries())
    .filter(([, count]) => count > 1)
    .map(([host]) => host)
    .sort();

  const riskyCount = entries.filter((e) => e.risk === 'risky').length;
  const cautionCount = entries.filter((e) => e.risk === 'caution').length;
  const safeCount = entries.filter((e) => e.risk === 'safe').length;
  const overallRisk: RiskLevel = riskyCount > 0 ? 'risky' : cautionCount > 0 || duplicateHostnames.length > 0 ? 'caution' : 'safe';

  return {
    hostsPath,
    totalEntries: entries.length,
    riskyCount,
    cautionCount,
    safeCount,
    duplicateHostnames,
    overallRisk,
    entries,
  };
}

/**
 * Reads and audits the local OS hosts file without requiring elevated privileges.
 */
export function auditSystemHostsFile(
  platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux',
): HostsAuditReport {
  const hostsPath = getHostsFilePath(platform);
  try {
    const content = fs.readFileSync(hostsPath, 'utf8');
    return auditHostsContent(content, hostsPath);
  } catch (err) {
    return {
      hostsPath,
      totalEntries: 0,
      riskyCount: 0,
      cautionCount: 0,
      safeCount: 0,
      duplicateHostnames: [],
      overallRisk: 'safe',
      entries: [],
      readError: err instanceof Error ? err.message : String(err),
    };
  }
}
