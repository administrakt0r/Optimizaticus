import { describe, expect, it } from 'vitest';
import { formatPolicyLintMarkdown, lintPolicyProfile } from '../core/policy/policyLint';
import type { PolicyProfile, TweakDefinition } from '../core/types';

const TEST_CATALOG: TweakDefinition[] = [
  {
    id: 'safe_linux_tweak',
    title: 'Safe Linux Tweak',
    description: 'Low-risk optimization',
    category: 'performance',
    risk: 'safe',
    platforms: ['linux'],
    requiresAdmin: false,
  },
  {
    id: 'risky_win_tweak',
    title: 'Risky Windows Tweak',
    description: 'High-impact change',
    category: 'services',
    risk: 'risky',
    platforms: ['win32'],
    requiresAdmin: true,
  },
];

function makeProfile(overrides: Partial<PolicyProfile> = {}): PolicyProfile {
  return {
    schemaVersion: 1,
    name: 'Test Baseline',
    exportedAt: '2026-12-25T00:00:00.000Z',
    platform: 'linux',
    enabledTweakIds: ['safe_linux_tweak'],
    disabledStartupNames: [],
    disabledServiceNames: [],
    allowRiskyTweaks: false,
    ...overrides,
  };
}

describe('policyLint', () => {
  it('passes a clean, valid policy profile with zero findings', () => {
    const report = lintPolicyProfile(makeProfile(), TEST_CATALOG);
    expect(report.valid).toBe(true);
    expect(report.overallRisk).toBe('safe');
    expect(report.findings).toHaveLength(0);
    expect(formatPolicyLintMarkdown(report)).toContain('No issues detected.');
  });

  it('flags empty profiles and duplicate entries as safe notices', () => {
    const report = lintPolicyProfile(
      makeProfile({
        enabledTweakIds: [],
        disabledStartupNames: ['app-a', 'app-a'],
      }),
      TEST_CATALOG,
    );
    expect(report.valid).toBe(true);
    expect(report.findings.map((f) => f.code)).toContain('duplicate_entry');

    const emptyReport = lintPolicyProfile(makeProfile({ enabledTweakIds: [] }), TEST_CATALOG);
    expect(emptyReport.findings.map((f) => f.code)).toContain('empty_profile');
  });

  it('flags unknown tweaks and platform mismatches as caution', () => {
    const report = lintPolicyProfile(
      makeProfile({
        platform: 'linux',
        enabledTweakIds: ['safe_linux_tweak', 'does_not_exist', 'risky_win_tweak'],
      }),
      TEST_CATALOG,
    );
    const codes = report.findings.map((f) => f.code);
    expect(codes).toContain('unknown_tweak');
    expect(codes).toContain('platform_mismatch');
    expect(codes).toContain('risky_tweak_blocked');
    expect(report.valid).toBe(false);
    expect(report.overallRisk).toBe('risky');
  });

  it('blocks critical protected services and flags allowRiskyTweaks', () => {
    const report = lintPolicyProfile(
      makeProfile({
        allowRiskyTweaks: true,
        disabledServiceNames: ['sshd', 'bluetooth'],
      }),
      TEST_CATALOG,
    );
    expect(report.valid).toBe(false);
    expect(report.riskBreakdown.risky).toBe(2);
    expect(report.findings.some((f) => f.code === 'allow_risky_enabled')).toBe(true);
    expect(report.findings.some((f) => f.code === 'protected_service' && f.target === 'sshd')).toBe(true);

    const md = formatPolicyLintMarkdown(report);
    expect(md).toContain('**Valid for Rollout:** NO');
    expect(md).toContain('protected_service');
  });
});
