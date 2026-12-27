import { describe, expect, it } from 'vitest';
import type { SecurityFinding, SecurityPostureReport } from '../core/security/securityPosture';
import {
  analyzeSecurityTrend,
  formatSecurityTrendMarkdown,
} from '../core/security/securityTrend';

function makeReport(
  generatedAt: string,
  overallScore: number,
  findings: SecurityFinding[],
): SecurityPostureReport {
  const riskyCount = findings.filter((f) => f.risk === 'risky').length;
  const cautionCount = findings.filter((f) => f.risk === 'caution').length;
  const grade =
    overallScore >= 90 ? 'A' : overallScore >= 75 ? 'B' : overallScore >= 60 ? 'C' : overallScore >= 40 ? 'D' : 'F';
  return {
    generatedAt,
    overallScore,
    grade,
    overallRisk: riskyCount > 0 ? 'risky' : cautionCount > 0 ? 'caution' : 'safe',
    summary: {
      totalFindings: findings.length,
      riskyCount,
      cautionCount,
      safeChecks: 3,
      byCategory: {
        hosts: { risky: 0, caution: 0 },
        network: { risky: 0, caution: 0 },
        process: { risky: 0, caution: 0 },
      },
    },
    findings,
  };
}

const sshFinding: SecurityFinding = {
  id: 'net_tcp_22_0.0.0.0',
  category: 'network',
  risk: 'caution',
  title: 'TCP port 22 (0.0.0.0)',
  detail: 'SSH exposed on all interfaces',
  remediation: 'Restrict SSH with firewall rules.',
};

const rdpFinding: SecurityFinding = {
  id: 'net_tcp_3389_0.0.0.0',
  category: 'network',
  risk: 'risky',
  title: 'TCP port 3389 (0.0.0.0)',
  detail: 'RDP exposed on all interfaces',
  remediation: 'Place RDP behind a VPN.',
};

describe('securityTrend', () => {
  it('throws when given an empty snapshot array', () => {
    expect(() => analyzeSecurityTrend([])).toThrow(/At least one/);
  });

  it('detects degrading trend, recurring findings, and new regressions', () => {
    const r3 = makeReport('2026-12-27T12:00:00Z', 75, [sshFinding, rdpFinding]);
    const r1 = makeReport('2026-12-25T12:00:00Z', 95, [sshFinding]);
    const r2 = makeReport('2026-12-26T12:00:00Z', 95, [sshFinding]);

    // Intentionally unsorted input
    const trend = analyzeSecurityTrend([r3, r1, r2]);
    expect(trend.snapshotCount).toBe(3);
    expect(trend.firstAt).toBe('2026-12-25T12:00:00Z');
    expect(trend.latestAt).toBe('2026-12-27T12:00:00Z');
    expect(trend.netDelta).toBe(-20);
    expect(trend.direction).toBe('degrading');
    expect(trend.trendRisk).toBe('risky');
    expect(trend.minScore).toBe(75);
    expect(trend.maxScore).toBe(95);
    expect(trend.recurringFindings).toHaveLength(1);
    expect(trend.recurringFindings[0].id).toBe(sshFinding.id);
    expect(trend.recurringFindings[0].occurrences).toBe(3);
    expect(trend.persistentRegressions).toHaveLength(1);
    expect(trend.persistentRegressions[0].id).toBe(rdpFinding.id);

    const md = formatSecurityTrendMarkdown(trend);
    expect(md).toContain('# Optimizaticus Security Posture Trend Report');
    expect(md).toContain('DEGRADING (95 -> 75, -20)');
    expect(md).toContain('## Recurring Findings');
    expect(md).toContain('## New Regressions Active in Latest Snapshot');
  });

  it('reports improving safe trend when findings are resolved', () => {
    const r1 = makeReport('2026-12-25T12:00:00Z', 80, [rdpFinding]);
    const r2 = makeReport('2026-12-26T12:00:00Z', 100, []);

    const trend = analyzeSecurityTrend([r1, r2]);
    expect(trend.direction).toBe('improving');
    expect(trend.trendRisk).toBe('safe');
    expect(trend.netDelta).toBe(20);
    expect(trend.recurringFindings).toHaveLength(0);
    expect(trend.persistentRegressions).toHaveLength(0);
  });
});
