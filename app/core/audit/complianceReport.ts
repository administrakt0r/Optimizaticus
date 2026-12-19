import type { PolicyProfile, RiskLevel, TweakState } from '../types';
import {
  evaluatePolicyDrift,
  planPolicyRemediation,
  type PolicyDriftSummary,
  type RemediationCandidate,
} from '../policy/policyEngine';

export interface AuditIntegritySummary {
  valid: boolean;
  totalEntries: number;
  brokenAtSeq?: number;
  reason?: string;
}

export interface SnapshotHealthSummary {
  totalSnapshots: number;
  latestSnapshotId?: string;
  latestSnapshotAt?: string;
}

export interface RiskBreakdown {
  safe: number;
  caution: number;
  risky: number;
}

export interface ComplianceReport {
  schemaVersion: 1;
  generatedAt: string;
  profileName: string;
  platform: PolicyProfile['platform'];
  overallStatus: 'compliant' | 'attention_required' | 'critical';
  postureScore?: number;
  drift: PolicyDriftSummary;
  remediationPlan: RemediationCandidate[];
  remediationRiskBreakdown: RiskBreakdown;
  blockedRiskyCount: number;
  auditIntegrity: AuditIntegritySummary;
  snapshotHealth: SnapshotHealthSummary;
}

function countByRisk(items: { risk: RiskLevel }[]): RiskBreakdown {
  const breakdown: RiskBreakdown = { safe: 0, caution: 0, risky: 0 };
  for (const item of items) {
    breakdown[item.risk] += 1;
  }
  return breakdown;
}

/**
 * Builds a deterministic, read-only enterprise compliance report combining
 * policy drift evaluation, risk-tier-gated remediation candidates, audit log
 * hash-chain integrity, and snapshot availability.
 */
export function buildComplianceReport(params: {
  profile: PolicyProfile;
  states: TweakState[];
  auditIntegrity: AuditIntegritySummary;
  snapshotHealth: SnapshotHealthSummary;
  postureScore?: number;
  generatedAt?: string;
}): ComplianceReport {
  const drift = evaluatePolicyDrift(params.profile, params.states);
  const remediationPlan = planPolicyRemediation(params.profile, params.states);
  const remediationRiskBreakdown = countByRisk(remediationPlan);
  const blockedRiskyCount = remediationPlan.filter((c) => !c.allowedByPolicy && c.risk === 'risky').length;

  let overallStatus: ComplianceReport['overallStatus'] = 'compliant';
  if (!params.auditIntegrity.valid) {
    overallStatus = 'critical';
  } else if (drift.driftCount > 0 || blockedRiskyCount > 0) {
    overallStatus = 'attention_required';
  }

  return {
    schemaVersion: 1,
    generatedAt: params.generatedAt ?? new Date().toISOString(),
    profileName: params.profile.name,
    platform: params.profile.platform,
    overallStatus,
    postureScore: params.postureScore,
    drift,
    remediationPlan,
    remediationRiskBreakdown,
    blockedRiskyCount,
    auditIntegrity: params.auditIntegrity,
    snapshotHealth: params.snapshotHealth,
  };
}

/**
 * Formats a ComplianceReport as clean, human-readable Markdown suitable for
 * IT ticketing, change reviews, or audit archives.
 */
export function formatComplianceReportMarkdown(report: ComplianceReport): string {
  const lines: string[] = [
    `# Optimizaticus Compliance Report: ${report.profileName}`,
    '',
    `- **Generated:** ${report.generatedAt}`,
    `- **Platform:** ${report.platform}`,
    `- **Overall Status:** ${report.overallStatus.toUpperCase()}`,
    `- **Policy Compliance:** ${report.drift.compliancePercent}% (${report.drift.compliantCount} compliant, ${report.drift.driftCount} drifted, ${report.drift.unsupportedCount} unsupported)`,
    `- **Audit Chain Integrity:** ${report.auditIntegrity.valid ? 'VALID' : `BROKEN (${report.auditIntegrity.reason ?? 'unknown'})`} (${report.auditIntegrity.totalEntries} entries)`,
    `- **Snapshots Available:** ${report.snapshotHealth.totalSnapshots}${report.snapshotHealth.latestSnapshotId ? ` (latest: ${report.snapshotHealth.latestSnapshotId})` : ''}`,
  ];

  if (report.postureScore !== undefined) {
    lines.push(`- **Posture Score:** ${report.postureScore}/100`);
  }

  lines.push('', '## Remediation Plan (Risk-Tiered)', '');

  if (report.remediationPlan.length === 0) {
    lines.push('No pending remediations.');
  } else {
    lines.push(
      `Risk breakdown: **${report.remediationRiskBreakdown.safe} safe**, **${report.remediationRiskBreakdown.caution} caution**, **${report.remediationRiskBreakdown.risky} risky** (${report.blockedRiskyCount} blocked by policy).`,
      '',
    );
    for (const item of report.remediationPlan) {
      const gate = item.allowedByPolicy ? 'ALLOWED' : 'BLOCKED';
      const admin = item.requiresAdmin ? 'admin' : 'user';
      lines.push(`- [${gate}] \`${item.tweakId}\` (${item.risk.toUpperCase()}, ${admin}) — ${item.reason}`);
    }
  }

  return `${lines.join('\n')}\n`;
}
