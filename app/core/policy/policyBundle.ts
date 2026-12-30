import { createHash } from 'node:crypto';
import { TWEAK_CATALOG } from '../catalog/tweaksCatalog';
import type { PolicyProfile, RiskLevel, TweakDefinition } from '../types';

export interface PolicyBundleManifest {
  bundleVersion: 1;
  createdAt: string;
  algorithm: 'sha256';
  digest: string;
  profile: PolicyProfile;
  summary: {
    tweakCount: number;
    disabledStartupCount: number;
    disabledServiceCount: number;
    overallRisk: RiskLevel;
  };
}

export interface PolicyBundleVerificationResult {
  valid: boolean;
  risk: RiskLevel;
  expectedDigest?: string;
  actualDigest?: string;
  errors: string[];
  warnings: string[];
  profileName?: string;
  platform?: PolicyProfile['platform'];
}

export interface CreatePolicyBundleOptions {
  createdAt?: string;
  catalog?: TweakDefinition[];
}

function canonicalizeProfile(profile: PolicyProfile): string {
  const normalized: PolicyProfile = {
    schemaVersion: profile.schemaVersion,
    name: profile.name.trim(),
    exportedAt: profile.exportedAt,
    platform: profile.platform,
    enabledTweakIds: Array.from(new Set(profile.enabledTweakIds.map((id) => id.trim()).filter(Boolean))).sort(),
    disabledStartupNames: Array.from(
      new Set(profile.disabledStartupNames.map((n) => n.trim()).filter(Boolean)),
    ).sort(),
    disabledServiceNames: Array.from(
      new Set(profile.disabledServiceNames.map((n) => n.trim()).filter(Boolean)),
    ).sort(),
    allowRiskyTweaks: Boolean(profile.allowRiskyTweaks),
  };
  return JSON.stringify(normalized);
}

/**
 * Computes a deterministic SHA-256 digest over a canonicalized PolicyProfile.
 * Pure, low-resource, cross-platform, and shell:false safe.
 */
export function computePolicyDigest(profile: PolicyProfile): string {
  return createHash('sha256').update(canonicalizeProfile(profile), 'utf8').digest('hex');
}

function computeOverallRisk(profile: PolicyProfile, catalog: TweakDefinition[]): RiskLevel {
  const catalogMap = new Map(catalog.map((t) => [t.id, t]));
  let hasCaution = false;
  for (const id of profile.enabledTweakIds) {
    const risk = catalogMap.get(id)?.risk;
    if (risk === 'risky') return 'risky';
    if (risk === 'caution' || !risk) hasCaution = true;
  }
  if (profile.allowRiskyTweaks) return 'risky';
  return hasCaution ? 'caution' : 'safe';
}

/**
 * Packages a PolicyProfile into a tamper-evident SHA-256 PolicyBundleManifest.
 */
export function createPolicyBundle(
  profile: PolicyProfile,
  options: CreatePolicyBundleOptions = {},
): PolicyBundleManifest {
  const catalog = options.catalog ?? TWEAK_CATALOG;
  const canonicalProfile: PolicyProfile = {
    schemaVersion: profile.schemaVersion,
    name: profile.name.trim(),
    exportedAt: profile.exportedAt,
    platform: profile.platform,
    enabledTweakIds: Array.from(new Set(profile.enabledTweakIds.map((id) => id.trim()).filter(Boolean))).sort(),
    disabledStartupNames: Array.from(
      new Set(profile.disabledStartupNames.map((n) => n.trim()).filter(Boolean)),
    ).sort(),
    disabledServiceNames: Array.from(
      new Set(profile.disabledServiceNames.map((n) => n.trim()).filter(Boolean)),
    ).sort(),
    allowRiskyTweaks: Boolean(profile.allowRiskyTweaks),
  };

  return {
    bundleVersion: 1,
    createdAt: options.createdAt ?? new Date().toISOString(),
    algorithm: 'sha256',
    digest: computePolicyDigest(canonicalProfile),
    profile: canonicalProfile,
    summary: {
      tweakCount: canonicalProfile.enabledTweakIds.length,
      disabledStartupCount: canonicalProfile.disabledStartupNames.length,
      disabledServiceCount: canonicalProfile.disabledServiceNames.length,
      overallRisk: computeOverallRisk(canonicalProfile, catalog),
    },
  };
}

/**
 * Verifies integrity, schema version, and digest of a PolicyBundleManifest.
 * Returns a risk-tiered verification result suitable for CI gates and IT audits.
 */
export function verifyPolicyBundle(bundle: unknown): PolicyBundleVerificationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!bundle || typeof bundle !== 'object') {
    return {
      valid: false,
      risk: 'risky',
      errors: ['Bundle must be a non-null JSON object.'],
      warnings,
    };
  }

  const candidate = bundle as Partial<PolicyBundleManifest>;
  if (candidate.bundleVersion !== 1) {
    errors.push(`Unsupported bundleVersion: ${String(candidate.bundleVersion)}. Expected 1.`);
  }
  if (candidate.algorithm !== 'sha256') {
    errors.push(`Unsupported hash algorithm: ${String(candidate.algorithm)}. Expected "sha256".`);
  }
  if (typeof candidate.digest !== 'string' || !/^[a-f0-9]{64}$/i.test(candidate.digest)) {
    errors.push('Missing or invalid SHA-256 digest.');
  }
  if (!candidate.profile || typeof candidate.profile !== 'object') {
    errors.push('Bundle is missing a valid profile object.');
    return { valid: false, risk: 'risky', errors, warnings };
  }

  const profile = candidate.profile;
  const isStringArray = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((item) => typeof item === 'string');

  if (
    profile.schemaVersion !== 1 ||
    typeof profile.name !== 'string' ||
    !isStringArray(profile.enabledTweakIds) ||
    !isStringArray(profile.disabledStartupNames) ||
    !isStringArray(profile.disabledServiceNames)
  ) {
    errors.push('Embedded profile fails PolicyProfile schema v1 validation.');
    return { valid: false, risk: 'risky', errors, warnings };
  }

  const actualDigest = computePolicyDigest(profile);
  const expectedDigest = typeof candidate.digest === 'string' ? candidate.digest.toLowerCase() : undefined;

  if (expectedDigest && actualDigest !== expectedDigest) {
    errors.push('Integrity check failed: computed SHA-256 digest does not match bundle digest.');
  }

  if (profile.allowRiskyTweaks) {
    warnings.push('Profile enables allowRiskyTweaks=true; change-advisory review recommended.');
  }

  const valid = errors.length === 0;
  const risk: RiskLevel = !valid ? 'risky' : profile.allowRiskyTweaks ? 'caution' : 'safe';

  return {
    valid,
    risk,
    expectedDigest,
    actualDigest,
    errors,
    warnings,
    profileName: profile.name,
    platform: profile.platform,
  };
}

/**
 * Formats a PolicyBundleVerificationResult as concise Markdown for audit logs and CI checks.
 */
export function formatPolicyBundleMarkdown(result: PolicyBundleVerificationResult): string {
  const lines: string[] = [
    `# Policy Bundle Verification: ${result.profileName ?? 'Unknown'}`,
    '',
    `- **Status:** ${result.valid ? 'VERIFIED' : 'FAILED'}`,
    `- **Risk Tier:** ${result.risk.toUpperCase()}`,
  ];

  if (result.platform) {
    lines.push(`- **Platform:** ${result.platform}`);
  }
  if (result.expectedDigest) {
    lines.push(`- **Expected SHA-256:** \`${result.expectedDigest}\``);
  }
  if (result.actualDigest) {
    lines.push(`- **Actual SHA-256:** \`${result.actualDigest}\``);
  }

  if (result.errors.length > 0) {
    lines.push('', '## Errors', '');
    for (const err of result.errors) {
      lines.push(`- [ERROR] ${err}`);
    }
  }

  if (result.warnings.length > 0) {
    lines.push('', '## Warnings', '');
    for (const warn of result.warnings) {
      lines.push(`- [WARN] ${warn}`);
    }
  }

  return `${lines.join('\n')}\n`;
}
