import { describe, expect, it } from 'vitest';
import { diffSecurityPosture, formatSecurityDriftMarkdown } from '../core/security/securityDrift';
import type { SecurityPostureReport } from '../core/security/securityPosture';

function makeReport(overrides: Partial<SecurityPostureReport>): SecurityPostureReport {
  return {
    generatedAt: '2026-12-22T08:00:00.000Z',
    overallScore: 95,
    grade: 'A',
    overallRisk: 'caution',
    summary: {
      totalFindings: 1,
      riskyCount: 0,
      cautionCount: 1,
      safeChecks: 2,
      byCategory: {
        hosts: { risky: 0, caution: 0 },
        network: { risky: 0, caution: 1 },
        process: { risky: 0, caution: 0 },
      },
    },
    findings: [
      {
        id: 'net_tcp_22_0.0.0.0',
        category: 'network',
        risk: 'caution',
        title: 'TCP port 22 (0.0.0.0)',
        detail: 'SSH exposed on all interfaces',
        remediation: 'Restrict SSH with firewall rules.',
      },
    ],
    ...overrides,
  };
}

describe('securityDrift', () => {
  it('reports safe drift when baseline and current match', () => {
    const baseline = makeReport({});
    const current = makeReport({ generatedAt: '2026-12-22T09:00:00.000Z' });
    const drift = diffSecurityPosture(baseline, current);

    expect(drift.scoreDelta).toBe(0);
    expect(drift.gradeChanged).toBe(false);
    expect(drift.driftRisk).toBe('safe');
    expect(drift.newFindings).toHaveLength(0);
    expect(drift.resolvedFindings).toHaveLength(0);
    expect(drift.persistingFindings).toHaveLength(1);
    expect(drift.summary).toContain('no finding drift');
  });

  it('detects new risky findings, escalations, and resolved issues', () => {
    const baseline = makeReport({
      overallScore: 95,
      grade: 'A',
    });
    const current = makeReport({
      generatedAt: '2026-12-22T09:00:00.000Z',
      overallScore: 60,
      grade: 'C',
      overallRisk: 'risky',
      findings: [
        {
          id: 'net_tcp_22_0.0.0.0',
          category: 'network',
          risk: 'risky',
          title: 'TCP port 22 (0.0.0.0)',
          detail: 'SSH exposed publicly without firewall',
          remediation: 'Restrict SSH with firewall rules.',
        },
        {
          id: 'hosts_line_5',
          category: 'hosts',
          risk: 'risky',
          title: 'Hosts entry line 5 (google.com)',
          detail: 'Critical domain redirected',
          remediation: 'Remove unexpected hosts override.',
        },
      ],
    });

    const drift = diffSecurityPosture(baseline, current);
    expect(drift.scoreDelta).toBe(-35);
    expect(drift.gradeChanged).toBe(true);
    expect(drift.driftRisk).toBe('risky');
    expect(drift.newFindings).toHaveLength(1);
    expect(drift.newFindings[0].id).toBe('hosts_line_5');
    expect(drift.escalatedFindings).toHaveLength(1);
    expect(drift.escalatedFindings[0].previousRisk).toBe('caution');
    expect(drift.escalatedFindings[0].currentRisk).toBe('risky');

    const md = formatSecurityDriftMarkdown(drift);
    expect(md).toContain('# Optimizaticus Security Posture Drift Report');
    expect(md).toContain('## New Findings');
    expect(md).toContain('## Escalated Findings');
    expect(md).toContain('-35');
  });

  it('detects resolved and improved findings with safe drift risk', () => {
    const baseline = makeReport({
      overallScore: 70,
      grade: 'C',
      overallRisk: 'risky',
      findings: [
        {
          id: 'net_tcp_6379_0.0.0.0',
          category: 'network',
          risk: 'risky',
          title: 'TCP port 6379 (0.0.0.0)',
          detail: 'Redis exposed',
          remediation: 'Bind Redis to 127.0.0.1.',
        },
        {
          id: 'proc_42',
          category: 'process',
          risk: 'risky',
          title: 'Process "test" (PID 42)',
          detail: 'Suspicious path',
          remediation: 'Investigate process.',
        },
      ],
    });
    const current = makeReport({
      generatedAt: '2026-12-22T09:00:00.000Z',
      overallScore: 95,
      grade: 'A',
      overallRisk: 'caution',
      findings: [
        {
          id: 'proc_42',
          category: 'process',
          risk: 'caution',
          title: 'Process "test" (PID 42)',
          detail: 'Lowered risk',
          remediation: 'Investigate process.',
        },
      ],
    });

    const drift = diffSecurityPosture(baseline, current);
    expect(drift.scoreDelta).toBe(25);
    expect(drift.driftRisk).toBe('safe');
    expect(drift.resolvedFindings).toHaveLength(1);
    expect(drift.resolvedFindings[0].id).toBe('net_tcp_6379_0.0.0.0');
    expect(drift.improvedFindings).toHaveLength(1);
  });
});
