import { describe, expect, it } from 'vitest';
import {
  buildSecurityRemediationPlan,
  formatSecurityRemediationMarkdown,
} from '../core/security/securityRemediation';
import type { SecurityPostureReport } from '../core/security/securityPosture';

function makeReport(overrides: Partial<SecurityPostureReport> = {}): SecurityPostureReport {
  return {
    generatedAt: '2026-12-30T00:00:00.000Z',
    overallScore: 65,
    grade: 'C',
    overallRisk: 'risky',
    summary: {
      totalFindings: 3,
      riskyCount: 1,
      cautionCount: 2,
      safeChecks: 0,
      byCategory: {
        hosts: { risky: 0, caution: 1 },
        network: { risky: 1, caution: 0 },
        process: { risky: 0, caution: 1 },
      },
    },
    findings: [
      {
        id: 'hosts_line_12',
        category: 'hosts',
        risk: 'caution',
        title: 'Hosts entry line 12 (example.com)',
        detail: 'External IP mapping',
        remediation: 'Remove unexpected hosts override.',
      },
      {
        id: 'net_tcp_4444_0.0.0.0',
        category: 'network',
        risk: 'risky',
        title: 'TCP port 4444 (0.0.0.0)',
        detail: 'Unexpected exposed listener',
        remediation: 'Close port or bind to localhost.',
      },
      {
        id: 'proc_999',
        category: 'process',
        risk: 'caution',
        title: 'Process "worker" (PID 999)',
        detail: 'High risk heuristic score',
        remediation: 'Verify process origin.',
      },
    ],
    ...overrides,
  };
}

describe('securityRemediation', () => {
  it('builds a prioritized two-phase plan and deduplicates findings by highest risk', () => {
    const report = makeReport({
      findings: [
        ...makeReport().findings,
        {
          id: 'hosts_line_12',
          category: 'hosts',
          risk: 'risky',
          title: 'Hosts entry line 12 (example.com)',
          detail: 'Escalated override',
          remediation: 'Remove unexpected hosts override immediately.',
        },
      ],
    });

    const plan = buildSecurityRemediationPlan(report, {
      generatedAt: '2026-12-30T01:00:00.000Z',
    });

    expect(plan.totalActions).toBe(3);
    expect(plan.immediateCount).toBe(2);
    expect(plan.scheduledCount).toBe(1);
    expect(plan.adminRequiredCount).toBe(2);
    expect(plan.overallRisk).toBe('risky');
    expect(plan.phases).toHaveLength(2);
    expect(plan.phases[0].label).toBe('Immediate Risk Containment');
    expect(plan.phases[1].label).toBe('Scheduled Hardening');
    expect(plan.phases[0].actions[0].category).toBe('hosts');
    expect(plan.phases[0].actions[0].risk).toBe('risky');
  });

  it('returns an empty safe plan when no risky or caution findings exist', () => {
    const plan = buildSecurityRemediationPlan(
      makeReport({
        overallScore: 100,
        grade: 'A',
        overallRisk: 'safe',
        findings: [],
      }),
    );

    expect(plan.totalActions).toBe(0);
    expect(plan.overallRisk).toBe('safe');
    expect(plan.phases).toEqual([]);
    expect(plan.summary).toBe('No remediation actions required.');
    expect(formatSecurityRemediationMarkdown(plan)).toContain('No remediation actions required.');
  });

  it('formats a readable Markdown checklist with admin and effort metadata', () => {
    const plan = buildSecurityRemediationPlan(makeReport(), {
      generatedAt: '2026-12-30T01:00:00.000Z',
    });
    const md = formatSecurityRemediationMarkdown(plan);

    expect(md).toContain('# Optimizaticus Security Remediation Plan');
    expect(md).toContain('## Phase 1: Immediate Risk Containment (RISKY)');
    expect(md).toContain('- [ ] **#1 [RISKY] network** (high effort [admin])');
    expect(md).toContain('## Phase 2: Scheduled Hardening (CAUTION)');
    expect(md).toContain('**#3 [CAUTION] process** (low effort)');
  });
});
