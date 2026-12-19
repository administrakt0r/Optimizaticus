import { describe, expect, it } from 'vitest';
import {
  buildPolicyProfile,
  evaluatePolicyDrift,
  planPolicyRemediation,
} from '../core/policy/policyEngine';
import type { TweakState } from '../core/types';

function makeTweak(overrides: Partial<TweakState> & Pick<TweakState, 'id' | 'title'>): TweakState {
  return {
    category: 'performance',
    description: 'test tweak',
    platforms: ['linux'],
    risk: 'safe',
    requiresAdmin: false,
    requiresReboot: false,
    reversible: true,
    applied: false,
    supported: true,
    ...overrides,
  };
}

describe('policyEngine', () => {
  it('builds a normalized policy profile from currently applied tweaks', () => {
    const states: TweakState[] = [
      makeTweak({ id: 't1', title: 'T1', applied: true }),
      makeTweak({ id: 't2', title: 'T2', applied: false }),
      makeTweak({ id: 't3', title: 'T3', applied: true }),
    ];

    const profile = buildPolicyProfile({
      name: '  Corp Baseline  ',
      platform: 'linux',
      states,
    });

    expect(profile.schemaVersion).toBe(1);
    expect(profile.name).toBe('Corp Baseline');
    expect(profile.platform).toBe('linux');
    expect(profile.enabledTweakIds).toEqual(['t1', 't3']);
    expect(profile.allowRiskyTweaks).toBe(false);
  });

  it('evaluates drift and calculates compliance percentage accurately', () => {
    const states: TweakState[] = [
      makeTweak({ id: 't1', title: 'T1', applied: true }),
      makeTweak({ id: 't2', title: 'T2', applied: false }),
      makeTweak({ id: 't3', title: 'T3', applied: false, supported: false }),
    ];

    const profile = buildPolicyProfile({
      name: 'Baseline',
      platform: 'linux',
      states: [
        makeTweak({ id: 't1', title: 'T1', applied: true }),
        makeTweak({ id: 't2', title: 'T2', applied: true }),
      ],
    });

    const summary = evaluatePolicyDrift(profile, states);
    expect(summary.totalEvaluated).toBe(3);
    expect(summary.compliantCount).toBe(1);
    expect(summary.driftCount).toBe(1);
    expect(summary.unsupportedCount).toBe(1);
    expect(summary.compliancePercent).toBe(50);
  });

  it('blocks risky tweaks in remediation plan unless allowRiskyTweaks is true', () => {
    const states: TweakState[] = [
      makeTweak({ id: 'safe_1', title: 'Safe Tweak', risk: 'safe', applied: false }),
      makeTweak({ id: 'caution_1', title: 'Caution Tweak', risk: 'caution', applied: false }),
      makeTweak({ id: 'risky_1', title: 'Risky Tweak', risk: 'risky', applied: false, requiresAdmin: true }),
    ];

    const strictProfile = {
      schemaVersion: 1 as const,
      name: 'Strict',
      exportedAt: new Date().toISOString(),
      platform: 'linux' as const,
      enabledTweakIds: ['safe_1', 'caution_1', 'risky_1'],
      disabledStartupNames: [],
      disabledServiceNames: [],
      allowRiskyTweaks: false,
    };

    const strictPlan = planPolicyRemediation(strictProfile, states);
    expect(strictPlan).toHaveLength(3);
    expect(strictPlan.find((c) => c.tweakId === 'safe_1')?.allowedByPolicy).toBe(true);
    expect(strictPlan.find((c) => c.tweakId === 'caution_1')?.allowedByPolicy).toBe(true);
    expect(strictPlan.find((c) => c.tweakId === 'risky_1')?.allowedByPolicy).toBe(false);

    const relaxedPlan = planPolicyRemediation({ ...strictProfile, allowRiskyTweaks: true }, states);
    expect(relaxedPlan.find((c) => c.tweakId === 'risky_1')?.allowedByPolicy).toBe(true);
  });
});
