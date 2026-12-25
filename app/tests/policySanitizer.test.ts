import { describe, expect, it } from 'vitest';
import {
  formatPolicySanitizeMarkdown,
  sanitizePolicyProfile,
} from '../core/policy/policySanitizer';
import type { PolicyProfile, TweakDefinition } from '../core/types';

const TEST_CATALOG: TweakDefinition[] = [
  {
    id: 'safe_linux',
    title: 'Safe Linux Tweak',
    description: 'Safe',
    category: 'performance',
    risk: 'safe',
    requiresAdmin: false,
    platforms: ['linux'],
    commands: { check: { command: 'true', args: [] }, apply: { command: 'true', args: [] }, revert: { command: 'true', args: [] } },
  },
  {
    id: 'caution_win',
    title: 'Caution Windows Tweak',
    description: 'Caution',
    category: 'privacy',
    risk: 'caution',
    requiresAdmin: true,
    platforms: ['win32'],
    commands: { check: { command: 'true', args: [] }, apply: { command: 'true', args: [] }, revert: { command: 'true', args: [] } },
  },
  {
    id: 'risky_all',
    title: 'Risky Cross-Platform Tweak',
    description: 'Risky',
    category: 'security',
    risk: 'risky',
    requiresAdmin: true,
    platforms: ['linux', 'win32'],
    commands: { check: { command: 'true', args: [] }, apply: { command: 'true', args: [] }, revert: { command: 'true', args: [] } },
  },
];

describe('policySanitizer', () => {
  it('deduplicates, removes unknown/mismatched/risky tweaks and protected services, and downgrades allowRiskyTweaks', () => {
    const profile: PolicyProfile = {
      schemaVersion: 1,
      name: '  Hardened Baseline  ',
      exportedAt: '2026-12-01T00:00:00.000Z',
      platform: 'linux',
      enabledTweakIds: ['safe_linux', 'safe_linux', 'unknown_id', 'caution_win', 'risky_all'],
      disabledStartupNames: ['app-b', 'app-a', 'app-b'],
      disabledServiceNames: ['cups', 'sshd', 'cups'],
      allowRiskyTweaks: true,
    };

    const result = sanitizePolicyProfile(profile, {
      maxRisk: 'caution',
      catalog: TEST_CATALOG,
      exportedAt: '2026-12-25T00:00:00.000Z',
    });

    expect(result.sanitized.name).toBe('Hardened Baseline');
    expect(result.sanitized.enabledTweakIds).toEqual(['safe_linux']);
    expect(result.sanitized.disabledStartupNames).toEqual(['app-a', 'app-b']);
    expect(result.sanitized.disabledServiceNames).toEqual(['cups']);
    expect(result.sanitized.allowRiskyTweaks).toBe(false);
    expect(result.overallRisk).toBe('safe');
    expect(result.removedCount).toBe(4);
    expect(result.actions.some((a) => a.kind === 'removed_unknown_tweak')).toBe(true);
    expect(result.actions.some((a) => a.kind === 'removed_platform_mismatch')).toBe(true);
    expect(result.actions.some((a) => a.kind === 'removed_exceeds_max_risk')).toBe(true);
    expect(result.actions.some((a) => a.kind === 'removed_protected_service')).toBe(true);
    expect(result.actions.some((a) => a.kind === 'downgraded_allow_risky')).toBe(true);
  });

  it('preserves risky tweaks when maxRisk is risky', () => {
    const profile: PolicyProfile = {
      schemaVersion: 1,
      name: 'Admin Override',
      exportedAt: '2026-12-01T00:00:00.000Z',
      platform: 'all',
      enabledTweakIds: ['safe_linux', 'risky_all'],
      disabledStartupNames: [],
      disabledServiceNames: [],
      allowRiskyTweaks: true,
    };

    const result = sanitizePolicyProfile(profile, {
      maxRisk: 'risky',
      catalog: TEST_CATALOG,
    });

    expect(result.sanitized.enabledTweakIds).toEqual(['risky_all', 'safe_linux']);
    expect(result.sanitized.allowRiskyTweaks).toBe(true);
    expect(result.overallRisk).toBe('risky');
    expect(result.removedCount).toBe(0);
    expect(result.actions).toHaveLength(0);
  });

  it('formats markdown report cleanly', () => {
    const profile: PolicyProfile = {
      schemaVersion: 1,
      name: 'Clean Profile',
      exportedAt: '2026-12-01T00:00:00.000Z',
      platform: 'linux',
      enabledTweakIds: ['safe_linux'],
      disabledStartupNames: [],
      disabledServiceNames: [],
      allowRiskyTweaks: false,
    };

    const result = sanitizePolicyProfile(profile, { catalog: TEST_CATALOG });
    const md = formatPolicySanitizeMarkdown(result);
    expect(md).toContain('# Policy Sanitization Report: Clean Profile');
    expect(md).toContain('No changes required');
  });
});
