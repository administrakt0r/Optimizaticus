import { describe, expect, it } from 'vitest';
import {
  computePolicyDigest,
  createPolicyBundle,
  formatPolicyBundleMarkdown,
  verifyPolicyBundle,
} from '../core/policy/policyBundle';
import type { PolicyProfile, TweakDefinition } from '../core/types';

const TEST_CATALOG: TweakDefinition[] = [
  {
    id: 'safe-tweak',
    title: 'Safe Tweak',
    description: 'Low-risk optimization',
    category: 'performance',
    risk: 'safe',
    platforms: ['linux', 'win32'],
    requiresAdmin: false,
    applyHint: 'Apply safe tweak',
    revertHint: 'Revert safe tweak',
  },
  {
    id: 'caution-tweak',
    title: 'Caution Tweak',
    description: 'Moderate-risk optimization',
    category: 'privacy',
    risk: 'caution',
    platforms: ['linux'],
    requiresAdmin: true,
    applyHint: 'Apply caution tweak',
    revertHint: 'Revert caution tweak',
  },
];

function makeProfile(overrides: Partial<PolicyProfile> = {}): PolicyProfile {
  return {
    schemaVersion: 1,
    name: 'Baseline Fleet Policy',
    exportedAt: '2026-12-27T00:00:00.000Z',
    platform: 'linux',
    enabledTweakIds: ['caution-tweak', 'safe-tweak', 'safe-tweak'],
    disabledStartupNames: ['b-app', 'a-app'],
    disabledServiceNames: [],
    allowRiskyTweaks: false,
    ...overrides,
  };
}

describe('policyBundle', () => {
  it('computes a deterministic canonical SHA-256 digest regardless of ordering or duplicates', () => {
    const a = makeProfile({ enabledTweakIds: ['caution-tweak', 'safe-tweak', 'safe-tweak'] });
    const b = makeProfile({ enabledTweakIds: ['safe-tweak', 'caution-tweak'] });

    expect(computePolicyDigest(a)).toBe(computePolicyDigest(b));
    expect(computePolicyDigest(a)).toMatch(/^[a-f0-9]{64}$/);
  });

  it('creates and verifies a valid tamper-evident policy bundle', () => {
    const bundle = createPolicyBundle(makeProfile(), {
      createdAt: '2026-12-27T02:00:00.000Z',
      catalog: TEST_CATALOG,
    });

    expect(bundle.bundleVersion).toBe(1);
    expect(bundle.algorithm).toBe('sha256');
    expect(bundle.profile.enabledTweakIds).toEqual(['caution-tweak', 'safe-tweak']);
    expect(bundle.summary).toEqual({
      tweakCount: 2,
      disabledStartupCount: 2,
      disabledServiceCount: 0,
      overallRisk: 'caution',
    });

    const verification = verifyPolicyBundle(bundle);
    expect(verification.valid).toBe(true);
    expect(verification.risk).toBe('safe');
    expect(verification.errors).toEqual([]);
  });

  it('detects tampering with the embedded profile', () => {
    const bundle = createPolicyBundle(makeProfile(), { catalog: TEST_CATALOG });
    const tampered = {
      ...bundle,
      profile: {
        ...bundle.profile,
        enabledTweakIds: [...bundle.profile.enabledTweakIds, 'injected-tweak'],
      },
    };

    const verification = verifyPolicyBundle(tampered);
    expect(verification.valid).toBe(false);
    expect(verification.risk).toBe('risky');
    expect(verification.errors[0]).toContain('Integrity check failed');
  });

  it('flags allowRiskyTweaks=true as a caution warning when valid and formats markdown', () => {
    const bundle = createPolicyBundle(makeProfile({ allowRiskyTweaks: true }), {
      catalog: TEST_CATALOG,
    });
    const verification = verifyPolicyBundle(bundle);

    expect(verification.valid).toBe(true);
    expect(verification.risk).toBe('caution');
    expect(verification.warnings.length).toBeGreaterThan(0);

    const md = formatPolicyBundleMarkdown(verification);
    expect(md).toContain('# Policy Bundle Verification: Baseline Fleet Policy');
    expect(md).toContain('**Status:** VERIFIED');
    expect(md).toContain('[WARN]');
  });

  it('rejects malformed or unsupported bundle objects', () => {
    const result = verifyPolicyBundle({ bundleVersion: 2, algorithm: 'md5', digest: 'bad' });
    expect(result.valid).toBe(false);
    expect(result.risk).toBe('risky');
    expect(result.errors.length).toBeGreaterThanOrEqual(3);
  });

  it('rejects bundles containing non-string entries in profile arrays without throwing', () => {
    const bundle = createPolicyBundle(makeProfile(), { catalog: TEST_CATALOG });
    const malformed = {
      ...bundle,
      profile: {
        ...bundle.profile,
        enabledTweakIds: ['safe-tweak', 42],
      },
    };

    const result = verifyPolicyBundle(malformed);
    expect(result.valid).toBe(false);
    expect(result.risk).toBe('risky');
    expect(result.errors).toContain('Embedded profile fails PolicyProfile schema v1 validation.');
  });
});
