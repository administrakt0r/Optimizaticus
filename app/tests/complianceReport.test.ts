import { describe, expect, it } from 'vitest';
import {
  buildComplianceReport,
  formatComplianceReportMarkdown,
} from '../core/audit/complianceReport';
import type { PolicyProfile, TweakState } from '../core/types';

function makeTweak(overrides: Partial<TweakState> & Pick<TweakState, 'id' | 'title'>): TweakState {
  return {
    category: 'performance',
    platforms: ['linux'],
    risk: 'safe',
    requiresAdmin: false,
    summary: 'test summary',
    technicalDetails: 'test details',
    sideEffects: 'none',
    mitigation: 'revert',
    presets: ['recommended'],
    reversible: true,
    applied: false,
    supported: true,
    ...overrides,
  };
}

const baseProfile: PolicyProfile = {
  schemaVersion: 1,
  name: 'Enterprise Hardened',
  exportedAt: '2026-12-19T00:00:00.000Z',
  platform: 'linux',
  enabledTweakIds: ['safe_1', 'risky_1'],
  disabledStartupNames: [],
  disabledServiceNames: [],
  allowRiskyTweaks: false,
};

describe('complianceReport', () => {
  it('marks overallStatus critical when audit chain integrity fails', () => {
    const report = buildComplianceReport({
      profile: baseProfile,
      states: [
        makeTweak({ id: 'safe_1', title: 'Safe 1', applied: true }),
        makeTweak({ id: 'risky_1', title: 'Risky 1', risk: 'risky', applied: true }),
      ],
      auditIntegrity: { valid: false, totalEntries: 4, brokenAtSeq: 2, reason: 'hash mismatch' },
      snapshotHealth: { totalSnapshots: 2, latestSnapshotId: 'snap_1' },
      generatedAt: '2026-12-19T02:00:00.000Z',
    });

    expect(report.overallStatus).toBe('critical');
    expect(report.drift.compliancePercent).toBe(100);
    expect(report.remediationPlan).toHaveLength(0);
  });

  it('reports drift, risk breakdown, blocked risky count, and formats Markdown cleanly', () => {
    const report = buildComplianceReport({
      profile: baseProfile,
      states: [
        makeTweak({ id: 'safe_1', title: 'Safe 1', risk: 'safe', applied: false }),
        makeTweak({ id: 'risky_1', title: 'Risky 1', risk: 'risky', applied: false, requiresAdmin: true }),
      ],
      auditIntegrity: { valid: true, totalEntries: 12 },
      snapshotHealth: { totalSnapshots: 3, latestSnapshotId: 'snap_latest' },
      postureScore: 78,
      generatedAt: '2026-12-19T02:00:00.000Z',
    });

    expect(report.overallStatus).toBe('attention_required');
    expect(report.remediationRiskBreakdown).toEqual({ safe: 1, caution: 0, risky: 1 });
    expect(report.blockedRiskyCount).toBe(1);

    const md = formatComplianceReportMarkdown(report);
    expect(md).toContain('# Optimizaticus Compliance Report: Enterprise Hardened');
    expect(md).toContain('ATTENTION_REQUIRED');
    expect(md).toContain('[ALLOWED] `safe_1` (SAFE, user)');
    expect(md).toContain('[BLOCKED] `risky_1` (RISKY, admin)');
    expect(md).toContain('**Posture Score:** 78/100');
  });
});
