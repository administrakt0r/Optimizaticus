import { describe, expect, it } from 'vitest';
import type { PolicyProfile, TweakDefinition, TweakState } from '../core/types';
import { formatPolicyRolloutMarkdown, planPolicyRollout } from '../core/policy/policyRollout';

const TEST_CATALOG: TweakDefinition[] = [
  {
    id: 'safe-tweak',
    title: 'Safe Tweak',
    category: 'performance',
    description: 'Safe optimization',
    risk: 'safe',
    requiresAdmin: false,
    platforms: ['linux', 'win32'],
  },
  {
    id: 'caution-tweak',
    title: 'Caution Tweak',
    category: 'services',
    description: 'Caution optimization',
    risk: 'caution',
    requiresAdmin: true,
    platforms: ['linux'],
  },
  {
    id: 'risky-tweak',
    title: 'Risky Tweak',
    category: 'privacy',
    description: 'Risky optimization',
    risk: 'risky',
    requiresAdmin: true,
    platforms: ['linux'],
  },
];

function makeProfile(overrides: Partial<PolicyProfile> = {}): PolicyProfile {
  return {
    schemaVersion: 1,
    name: 'Test Profile',
    exportedAt: '2026-12-26T00:00:00.000Z',
    platform: 'linux',
    enabledTweakIds: ['safe-tweak'],
    disabledStartupNames: [],
    disabledServiceNames: [],
    allowRiskyTweaks: false,
    ...overrides,
  };
}

describe('policyRollout', () => {
  it('returns ready for a clean safe policy', () => {
    const plan = planPolicyRollout(makeProfile(), {
      catalog: TEST_CATALOG,
      generatedAt: '2026-12-26T00:00:00.000Z',
    });

    expect(plan.decision).toBe('ready');
    expect(plan.overallRisk).toBe('safe');
    expect(plan.phases).toHaveLength(1);
    expect(plan.phases[0]).toMatchObject({
      phase: 1,
      risk: 'safe',
      requiresSnapshot: false,
      requiresApproval: false,
      tweakIds: ['safe-tweak'],
    });
  });

  it('orders safe, caution, and risky phases and blocks risky when maxAutoRisk is caution', () => {
    const profile = makeProfile({
      enabledTweakIds: ['risky-tweak', 'caution-tweak', 'safe-tweak'],
      allowRiskyTweaks: true,
    });
    const plan = planPolicyRollout(profile, {
      catalog: TEST_CATALOG,
      maxAutoRisk: 'caution',
      generatedAt: '2026-12-26T00:00:00.000Z',
    });

    expect(plan.decision).toBe('blocked');
    expect(plan.overallRisk).toBe('risky');
    expect(plan.phases.map((p) => p.phase)).toEqual([1, 2, 3]);
    expect(plan.phases[1].requiresSnapshot).toBe(true);
    expect(plan.phases[2].requiresApproval).toBe(true);
  });

  it('blocks rollout when policy lint detects a protected service', () => {
    const profile = makeProfile({
      disabledServiceNames: ['sshd'],
    });
    const plan = planPolicyRollout(profile, {
      catalog: TEST_CATALOG,
      generatedAt: '2026-12-26T00:00:00.000Z',
    });

    expect(plan.decision).toBe('blocked');
    expect(plan.gates.some((g) => g.id === 'policy_lint_valid' && g.status === 'block')).toBe(true);
  });

  it('flags review_required when baseline diff detects platform change', () => {
    const baseline = makeProfile({ platform: 'all', enabledTweakIds: ['safe-tweak'] });
    const target = makeProfile({ platform: 'linux', enabledTweakIds: ['safe-tweak', 'caution-tweak'] });

    const plan = planPolicyRollout(target, {
      baseline,
      catalog: TEST_CATALOG,
      generatedAt: '2026-12-26T00:00:00.000Z',
    });

    expect(plan.decision).toBe('review_required');
    expect(plan.gates.some((g) => g.id === 'baseline_platform_change' && g.status === 'warn')).toBe(true);
  });

  it('filters phases to only allowed remediation tweaks when live states are provided', () => {
    const profile = makeProfile({
      enabledTweakIds: ['safe-tweak', 'caution-tweak'],
    });
    const states: TweakState[] = [
      { ...TEST_CATALOG[0], supported: true, applied: true },
      { ...TEST_CATALOG[1], supported: true, applied: false },
    ];

    const plan = planPolicyRollout(profile, {
      catalog: TEST_CATALOG,
      states,
      generatedAt: '2026-12-26T00:00:00.000Z',
    });

    expect(plan.phases).toHaveLength(1);
    expect(plan.phases[0].tweakIds).toEqual(['caution-tweak']);
    expect(plan.riskBreakdown).toEqual({ safe: 0, caution: 1, risky: 0 });
  });

  it('formats a readable Markdown rollout brief', () => {
    const plan = planPolicyRollout(
      makeProfile({ enabledTweakIds: ['safe-tweak', 'caution-tweak'] }),
      { catalog: TEST_CATALOG, generatedAt: '2026-12-26T00:00:00.000Z' },
    );
    const md = formatPolicyRolloutMarkdown(plan);

    expect(md).toContain('# Policy Rollout Plan: Test Profile');
    expect(md).toContain('## Gate Checks');
    expect(md).toContain('## Rollout Phases');
    expect(md).toContain('`safe-tweak`');
    expect(md).toContain('`caution-tweak`');
  });
});
