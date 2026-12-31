import { describe, expect, it } from 'vitest';
import type { SecurityPostureReport } from '../core/security/securityPosture';
import {
  evaluateSecurityWaivers,
  formatSecurityWaiverMarkdown,
  type SecurityWaiver,
} from '../core/security/securityWaiver';

function makeReport(): SecurityPostureReport {
  return {
    generatedAt: '2026-12-30T00:00:00.000Z',
    overallScore: 75,
    grade: 'B',
    overallRisk: 'risky',
    summary: {
      totalFindings: 2,
      riskyCount: 1,
      cautionCount: 1,
      safeChecks: 1,
      byCategory: {
        hosts: { risky: 0, caution: 1 },
        network: { risky: 1, caution: 0 },
        process: { risky: 0, caution: 0 },
      },
    },
    findings: [
      {
        id: 'hosts_duplicates',
        category: 'hosts',
        risk: 'caution',
        title: 'Duplicate hostnames in hosts file',
        detail: 'Repeated entries for: dev.local',
        remediation: 'Consolidate duplicate hostname mappings.',
      },
      {
        id: 'net_tcp_22_0.0.0.0',
        category: 'network',
        risk: 'risky',
        title: 'TCP port 22 (0.0.0.0)',
        detail: 'Exposed SSH port',
        remediation: 'Restrict SSH to LAN or VPN.',
      },
    ],
  };
}

describe('securityWaiver', () => {
  it('waives active caution findings and blocks risky waivers by default', () => {
    const waivers: SecurityWaiver[] = [
      {
        findingId: 'hosts_duplicates',
        reason: 'Managed by local dev tooling',
        owner: 'sec-ops',
        expiresAt: '2027-01-15T00:00:00.000Z',
        ticketRef: 'IT-1042',
      },
      {
        findingId: 'net_tcp_22_0.0.0.0',
        reason: 'Temporary bastion window',
        owner: 'net-ops',
        expiresAt: '2027-01-05T00:00:00.000Z',
      },
    ];

    const result = evaluateSecurityWaivers(makeReport(), waivers, {
      now: '2026-12-31T00:00:00.000Z',
    });

    expect(result.waivedFindings).toHaveLength(1);
    expect(result.waivedFindings[0].finding.id).toBe('hosts_duplicates');
    expect(result.blockedWaivers).toHaveLength(1);
    expect(result.blockedWaivers[0].finding.id).toBe('net_tcp_22_0.0.0.0');
    expect(result.activeFindings).toHaveLength(1);
    expect(result.effectiveScore).toBe(80);
    expect(result.effectiveRisk).toBe('risky');

    const md = formatSecurityWaiverMarkdown(result);
    expect(md).toContain('IT-1042');
    expect(md).toContain('Blocked Waivers');
  });

  it('allows risky waivers when explicitly enabled and surfaces expired waivers', () => {
    const waivers: SecurityWaiver[] = [
      {
        findingId: 'net_tcp_22_0.0.0.0',
        reason: 'Approved break-glass window',
        owner: 'net-ops',
        expiresAt: '2027-01-05T00:00:00.000Z',
      },
      {
        findingId: 'hosts_duplicates',
        reason: 'Old exception',
        owner: 'sec-ops',
        expiresAt: '2026-12-01T00:00:00.000Z',
      },
    ];

    const result = evaluateSecurityWaivers(makeReport(), waivers, {
      now: '2026-12-31T00:00:00.000Z',
      allowRiskyWaivers: true,
    });

    expect(result.waivedFindings).toHaveLength(1);
    expect(result.expiredWaivers).toHaveLength(1);
    expect(result.expiredWaivers[0].findingId).toBe('hosts_duplicates');
    expect(result.activeFindings).toHaveLength(1);
    expect(result.effectiveScore).toBe(95);
    expect(result.effectiveGrade).toBe('A');
    expect(result.effectiveRisk).toBe('caution');
  });
});
