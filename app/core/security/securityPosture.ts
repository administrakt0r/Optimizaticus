import type { RiskLevel } from '../types';
import type { HostsAuditReport } from './hostsAudit';
import type { NetworkAuditReport } from './networkAudit';
import type { ProcessInspectionItem } from './processInspector';

export type SecurityCategory = 'hosts' | 'network' | 'process';

export interface SecurityFinding {
  id: string;
  category: SecurityCategory;
  risk: RiskLevel;
  title: string;
  detail: string;
  remediation: string;
}

export interface SecurityPostureSummary {
  totalFindings: number;
  riskyCount: number;
  cautionCount: number;
  safeChecks: number;
  byCategory: Record<SecurityCategory, { risky: number; caution: number }>;
}

export interface SecurityPostureReport {
  generatedAt: string;
  overallScore: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  overallRisk: RiskLevel;
  summary: SecurityPostureSummary;
  findings: SecurityFinding[];
}

const RISK_ORDER: Record<RiskLevel, number> = {
  risky: 0,
  caution: 1,
  safe: 2,
};

function scoreToGrade(score: number): SecurityPostureReport['grade'] {
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

/**
 * Computes a unified, read-only enterprise security posture report from
 * hosts integrity, network port exposure, and process inspection results.
 * Pure, low-resource, and shell:false safe.
 */
export function buildSecurityPostureReport(params: {
  hosts?: HostsAuditReport;
  network?: NetworkAuditReport;
  processes?: ProcessInspectionItem[];
  generatedAt?: string;
}): SecurityPostureReport {
  const findings: SecurityFinding[] = [];
  const byCategory: Record<SecurityCategory, { risky: number; caution: number }> = {
    hosts: { risky: 0, caution: 0 },
    network: { risky: 0, caution: 0 },
    process: { risky: 0, caution: 0 },
  };
  let safeChecks = 0;

  if (params.hosts) {
    if (params.hosts.readError) {
      findings.push({
        id: 'hosts_read_error',
        category: 'hosts',
        risk: 'caution',
        title: 'Unable to read system hosts file',
        detail: `${params.hosts.hostsPath}: ${params.hosts.readError}`,
        remediation: 'Verify file permissions and re-run the hosts integrity audit.',
      });
      byCategory.hosts.caution += 1;
    } else if (params.hosts.riskyCount === 0 && params.hosts.cautionCount === 0 && params.hosts.duplicateHostnames.length === 0) {
      safeChecks += 1;
    } else {
      for (const entry of params.hosts.entries) {
        if (entry.risk === 'safe') continue;
        findings.push({
          id: `hosts_line_${entry.lineNumber}`,
          category: 'hosts',
          risk: entry.risk,
          title: `Hosts entry line ${entry.lineNumber} (${entry.hostnames.join(', ')})`,
          detail: entry.flags.join('; ') || `Mapped to ${entry.ip}`,
          remediation: 'Inspect the hosts file and remove unexpected overrides for critical or external domains.',
        });
        if (entry.risk === 'risky') byCategory.hosts.risky += 1;
        else byCategory.hosts.caution += 1;
      }
      if (params.hosts.duplicateHostnames.length > 0) {
        findings.push({
          id: 'hosts_duplicates',
          category: 'hosts',
          risk: 'caution',
          title: 'Duplicate hostnames in hosts file',
          detail: `Repeated entries for: ${params.hosts.duplicateHostnames.join(', ')}`,
          remediation: 'Consolidate duplicate hostname mappings to avoid ambiguous DNS resolution.',
        });
        byCategory.hosts.caution += 1;
      }
    }
  }

  if (params.network) {
    const flaggedPorts = params.network.ports.filter((p) => p.risk !== 'safe');
    if (flaggedPorts.length === 0) {
      safeChecks += 1;
    } else {
      for (const port of flaggedPorts) {
        findings.push({
          id: `net_${port.protocol}_${port.port}_${port.localAddress}`,
          category: 'network',
          risk: port.risk,
          title: `${port.protocol.toUpperCase()} port ${port.port} (${port.localAddress})`,
          detail: port.processName ? `${port.reason} [process: ${port.processName}]` : port.reason,
          remediation: port.remediation,
        });
        if (port.risk === 'risky') byCategory.network.risky += 1;
        else byCategory.network.caution += 1;
      }
    }
  }

  if (params.processes) {
    const flaggedProcs = params.processes.filter((p) => p.risk !== 'safe');
    if (flaggedProcs.length === 0) {
      safeChecks += 1;
    } else {
      for (const proc of flaggedProcs) {
        findings.push({
          id: `proc_${proc.pid}`,
          category: 'process',
          risk: proc.risk,
          title: `Process "${proc.name}" (PID ${proc.pid})`,
          detail: proc.flags.join('; ') || `Risk score ${proc.score}/100`,
          remediation: proc.protected
            ? 'System-protected process — verify binary integrity before taking action.'
            : 'Review process origin and command line; terminate if unauthorized.',
        });
        if (proc.risk === 'risky') byCategory.process.risky += 1;
        else byCategory.process.caution += 1;
      }
    }
  }

  findings.sort((a, b) => RISK_ORDER[a.risk] - RISK_ORDER[b.risk] || a.category.localeCompare(b.category));

  const riskyCount = findings.filter((f) => f.risk === 'risky').length;
  const cautionCount = findings.filter((f) => f.risk === 'caution').length;

  const penalty = Math.min(100, riskyCount * 20 + cautionCount * 5);
  const overallScore = Math.max(0, 100 - penalty);
  const overallRisk: RiskLevel = riskyCount > 0 ? 'risky' : cautionCount > 0 ? 'caution' : 'safe';

  return {
    generatedAt: params.generatedAt ?? new Date().toISOString(),
    overallScore,
    grade: scoreToGrade(overallScore),
    overallRisk,
    summary: {
      totalFindings: findings.length,
      riskyCount,
      cautionCount,
      safeChecks,
      byCategory,
    },
    findings,
  };
}

/**
 * Formats a SecurityPostureReport as Markdown for IT reviews and audit archives.
 */
export function formatSecurityPostureMarkdown(report: SecurityPostureReport): string {
  const lines: string[] = [
    '# Optimizaticus Security Posture Report',
    '',
    `- **Generated:** ${report.generatedAt}`,
    `- **Score:** ${report.overallScore}/100 (Grade ${report.grade})`,
    `- **Overall Risk:** ${report.overallRisk.toUpperCase()}`,
    `- **Findings:** ${report.summary.riskyCount} risky, ${report.summary.cautionCount} caution, ${report.summary.safeChecks} clean checks`,
    '',
    '## Prioritized Findings',
    '',
  ];

  if (report.findings.length === 0) {
    lines.push('No security findings detected across audited subsystems.');
  } else {
    for (const f of report.findings) {
      lines.push(`- [${f.risk.toUpperCase()}] **${f.category}**: ${f.title} — ${f.detail} *(Remediation: ${f.remediation})*`);
    }
  }

  return `${lines.join('\n')}\n`;
}
