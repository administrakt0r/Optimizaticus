import { describe, expect, it } from 'vitest';
import { diffPolicyProfiles, formatPolicyDiffMarkdown } from '../core/policy/policyDiff';
import type { PolicyProfile, TweakDefinition } from '../core/types';

const mockCatalog: TweakDefinition[] = [
  {
    id: 'linux.fstrim_timer',
    category: 'performance',
    platforms: ['linux'],
    risk: 'safe',
    requiresAdmin: true,
    title: 'Enable fstrim timer',
    summary: 'Trim SSD weekly',
    technicalDetails: 'systemctl enable --now fstrim.timer',
    sideEffects: 'None',
    mitigation: 'Disable timer',
    presets: ['recommended'],
    reversible: true,
  },
  {
    id: 'linux.custom_risky',
    category: 'performance',
    platforms: ['linux'],
    risk: 'risky',
    requiresAdmin: true,
    title: 'Aggressive kernel tweak',
    summary: 'Test risky tweak',
    technicalDetails: 'sysctl override',
    sideEffects: 'Stability risk',
    mitigation: 'Revert sysctl',
    presets: ['gaming_latency'],
    reversible: true,
  },
];

function makeProfile(overrides: Partial<PolicyProfile>): PolicyProfile {
  return {
    schemaVersion: 1,
    name: 'Baseline',
    exportedAt: '2026-12-20T00:00:00.000Z',
    platform: 'linux',
    enabledTweakIds: [],
    disabledStartupNames: [],
    disabledServiceNames: [],
    allowRiskyTweaks: false,
    ...overrides,
  };
}

describe('policyDiff', () => {
  it('detects added/removed tweaks and flags escalation when risky tweak is added', () => {
    const baseline = makeProfile({
      name: 'Standard',
      enabledTweakIds: ['linux.fstrim_timer'],
      disabledStartupNames: ['slack.desktop'],
    });
    const target = makeProfile({
      name: 'Hardened',
      enabledTweakIds: ['linux.custom_risky'],
      disabledStartupNames: ['slack.desktop', 'discord.desktop'],
      allowRiskyTweaks: true,
    });

    const diff = diffPolicyProfiles(baseline, target, mockCatalog);
    expect(diff.allowRiskyEscalated).toBe(true);
    expect(diff.requiresEscalationReview).toBe(true);
    expect(diff.platformChanged).toBe(false);
    expect(diff.addedTweaks).toHaveLength(1);
    expect(diff.addedTweaks[0]?.risk).toBe('risky');
    expect(diff.removedTweaks).toHaveLength(1);
    expect(diff.removedTweaks[0]?.risk).toBe('safe');
    expect(diff.addedDisabledStartups).toEqual(['discord.desktop']);
    expect(diff.riskBreakdown).toEqual({ safe: 1, caution: 0, risky: 1 });

    const md = formatPolicyDiffMarkdown(diff);
    expect(md).toContain('# Policy Baseline Diff: Standard → Hardened');
    expect(md).toContain('**Escalation Review Required:** YES');
    expect(md).toContain('`linux.custom_risky`');
  });

  it('reports no escalation when profiles are identical', () => {
    const profile = makeProfile({ name: 'Same', enabledTweakIds: ['linux.fstrim_timer'] });
    const diff = diffPolicyProfiles(profile, profile, mockCatalog);
    expect(diff.requiresEscalationReview).toBe(false);
    expect(diff.addedTweaks).toHaveLength(0);
    expect(diff.removedTweaks).toHaveLength(0);
    expect(formatPolicyDiffMarkdown(diff)).toContain('No tweak changes.');
  });
});
