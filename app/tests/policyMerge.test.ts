import { describe, expect, it } from 'vitest';
import { mergePolicyProfiles } from '../core/policy/policyMerge';
import type { PolicyProfile, TweakDefinition } from '../core/types';

const mockCatalog: TweakDefinition[] = [
  {
    id: 'safe.tweak',
    category: 'performance',
    platforms: ['linux', 'win32'],
    risk: 'safe',
    requiresAdmin: false,
    title: 'Safe Tweak',
    summary: 'Safe tweak summary',
    technicalDetails: 'details',
    sideEffects: 'none',
    mitigation: 'none',
    presets: ['recommended'],
    reversible: true,
  },
  {
    id: 'caution.tweak',
    category: 'power',
    platforms: ['linux'],
    risk: 'caution',
    requiresAdmin: true,
    title: 'Caution Tweak',
    summary: 'Caution tweak summary',
    technicalDetails: 'details',
    sideEffects: 'minor',
    mitigation: 'snapshot',
    presets: ['laptop_battery'],
    reversible: true,
  },
  {
    id: 'risky.tweak',
    category: 'network',
    platforms: ['linux', 'win32'],
    risk: 'risky',
    requiresAdmin: true,
    title: 'Risky Tweak',
    summary: 'Risky tweak summary',
    technicalDetails: 'details',
    sideEffects: 'high',
    mitigation: 'backup',
    presets: ['enterprise_hardened'],
    reversible: true,
  },
];

const baseProfile: PolicyProfile = {
  schemaVersion: 1,
  name: 'Enterprise Base',
  exportedAt: '2026-01-01T00:00:00.000Z',
  platform: 'all',
  enabledTweakIds: ['safe.tweak'],
  disabledStartupNames: ['slack'],
  disabledServiceNames: ['bluetooth'],
  allowRiskyTweaks: false,
};

describe('mergePolicyProfiles', () => {
  it('merges, deduplicates, and sorts tweaks, startups, and services', () => {
    const overlay: PolicyProfile = {
      schemaVersion: 1,
      name: 'Linux Laptop',
      exportedAt: '2026-01-02T00:00:00.000Z',
      platform: 'linux',
      enabledTweakIds: ['caution.tweak', 'safe.tweak'],
      disabledStartupNames: ['discord', 'slack'],
      disabledServiceNames: ['cups'],
      allowRiskyTweaks: false,
    };

    const result = mergePolicyProfiles(baseProfile, [overlay], {
      catalog: mockCatalog,
      exportedAt: '2026-01-03T00:00:00.000Z',
    });

    expect(result.merged.name).toBe('Enterprise Base + Linux Laptop');
    expect(result.merged.platform).toBe('linux');
    expect(result.merged.enabledTweakIds).toEqual(['caution.tweak', 'safe.tweak']);
    expect(result.merged.disabledStartupNames).toEqual(['discord', 'slack']);
    expect(result.merged.disabledServiceNames).toEqual(['bluetooth', 'cups']);
    expect(result.riskBreakdown).toEqual({ safe: 1, caution: 1, risky: 0 });
    expect(result.conflicts).toHaveLength(0);
    expect(result.requiresEscalationReview).toBe(false);
  });

  it('blocks silent allowRiskyTweaks escalation and flags risky tweaks and platform mismatches', () => {
    const winOverlay: PolicyProfile = {
      schemaVersion: 1,
      name: 'Win Risky Overlay',
      exportedAt: '2026-01-02T00:00:00.000Z',
      platform: 'win32',
      enabledTweakIds: ['risky.tweak'],
      disabledStartupNames: [],
      disabledServiceNames: [],
      allowRiskyTweaks: true,
    };

    const linuxBase: PolicyProfile = { ...baseProfile, platform: 'linux' };
    const result = mergePolicyProfiles(linuxBase, [winOverlay], {
      catalog: mockCatalog,
      exportedAt: '2026-01-03T00:00:00.000Z',
    });

    expect(result.merged.platform).toBe('linux');
    expect(result.merged.allowRiskyTweaks).toBe(false);
    expect(result.requiresEscalationReview).toBe(true);
    expect(result.conflicts.map((c) => c.kind)).toEqual([
      'platform_mismatch',
      'risky_escalation_blocked',
      'risky_tweak_included',
    ]);
  });

  it('permits allowRiskyTweaks escalation only when explicitly authorized', () => {
    const riskyOverlay: PolicyProfile = {
      schemaVersion: 1,
      name: 'Approved Hardening',
      exportedAt: '2026-01-02T00:00:00.000Z',
      platform: 'all',
      enabledTweakIds: ['safe.tweak'],
      disabledStartupNames: [],
      disabledServiceNames: [],
      allowRiskyTweaks: true,
    };

    const result = mergePolicyProfiles(baseProfile, [riskyOverlay], {
      allowRiskyEscalation: true,
      catalog: mockCatalog,
    });

    expect(result.merged.allowRiskyTweaks).toBe(true);
    expect(result.conflicts).toHaveLength(0);
    expect(result.requiresEscalationReview).toBe(false);
  });
});
