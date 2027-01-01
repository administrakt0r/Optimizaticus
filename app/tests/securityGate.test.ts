import { describe, expect, it } from 'vitest';
import type { SecurityPostureReport } from '../core/security/securityPosture';
import { evaluateSecurityWaivers } from '../core/security/securityWaiver';
import {
  evaluateSecurityGate,
  formatSecurityGateMarkdown,
} from '../core/security/securityGate';

function makeReport(overrides: Partial<SecurityPostureReport> = {}): SecurityPostureReport {
  return {
    generatedAt: '2027-01-01T12:00:00.000Z',
    platform: 'linux',
    overallScore: 95,
    grade: 'A',
    overallRisk: 'caution',
    findings: [
      {
        id: 'hosts-extra-entry',
        category: 'hosts',
        risk: 'caution',
        title: 'Extra hosts entry',
        detail: 'dev.local -> 127.0.0.1',
        remediation: 'Verify entry is expected.',
      },
    ],
    summary: '1 caution finding',
    ...overrides,
  };
}

describe('securityGate', () => {
  it('passes a clean posture report under default thresholds', () => {
    const result = evaluateSecurityGate(makeReport(), {}, { now: '2027-01-01T13:00:00.000Z' });
    expect(result.status).toBe('pass');
    expect(result.passed).toBe(true);
    expect(result.risk).toBe('safe');
    expect(result.violations).toHaveLength(0);
    expect(result.warnings).toHaveLength(0);

    const md = formatSecurityGateMarkdown(result);
    expect(md).toContain('**Status:** PASS (PASS)');
    expect(md).toContain('All compliance gate thresholds passed');
  });

  it('warns when caution findings exceed maxCautionFindings without failing', () => {
    const result = evaluateSecurityGate(
      makeReport(),
      { maxCautionFindings: 0 },
      { now: '2027-01-01T13:00:00.000Z' },
    );
    expect(result.status).toBe('warn');
    expect(result.passed).toBe(true);
    expect(result.risk).toBe('caution');
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]?.rule).toBe('maxCautionFindings');
  });

  it('fails on risky findings, expired waivers, and restricted categories', () => {
    const report = makeReport({
      overallScore: 75,
      grade: 'B',
      overallRisk: 'risky',
      findings: [
        {
          id: 'net-open-port',
          category: 'network',
          risk: 'risky',
          title: 'Open SSH port',
          detail: '0.0.0.0:22',
          remediation: 'Restrict firewall access.',
        },
        {
          id: 'hosts-extra-entry',
          category: 'hosts',
          risk: 'caution',
          title: 'Extra hosts entry',
          detail: 'dev.local',
          remediation: 'Verify entry.',
        },
      ],
    });

    const waiverEval = evaluateSecurityWaivers(
      report,
      [
        {
          findingId: 'hosts-extra-entry',
          owner: 'secops',
          reason: 'Expired waiver',
          expiresAt: '2026-12-01T00:00:00.000Z',
        },
      ],
      { now: '2027-01-01T12:30:00.000Z' },
    );

    const result = evaluateSecurityGate(
      waiverEval,
      { minScore: 80, maxRiskyFindings: 0, maxExpiredWaivers: 0, failOnCategories: ['hosts'] },
      { now: '2027-01-01T13:00:00.000Z' },
    );

    expect(result.status).toBe('fail');
    expect(result.passed).toBe(false);
    expect(result.risk).toBe('risky');
    expect(result.violations.map((v) => v.rule)).toEqual([
      'minScore',
      'maxRiskyFindings',
      'maxExpiredWaivers',
      'failOnCategory:hosts',
    ]);

    const md = formatSecurityGateMarkdown(result);
    expect(md).toContain('**Status:** FAIL (BLOCKED)');
    expect(md).toContain('## Violations');
  });
});
