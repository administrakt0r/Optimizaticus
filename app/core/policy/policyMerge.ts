import { TWEAK_CATALOG } from '../catalog/tweaksCatalog';
import type { PlatformId, PolicyProfile, RiskLevel, TweakDefinition } from '../types';

export interface PolicyMergeConflict {
  kind: 'platform_mismatch' | 'risky_escalation_blocked' | 'risky_tweak_included';
  sourceProfile: string;
  target: string;
  risk: RiskLevel;
  message: string;
}

export interface PolicyMergeResult {
  merged: PolicyProfile;
  conflicts: PolicyMergeConflict[];
  riskBreakdown: {
    safe: number;
    caution: number;
    risky: number;
  };
  requiresEscalationReview: boolean;
}

export interface MergePolicyOptions {
  /** Output profile name. Defaults to "base + overlay1 + ...". */
  name?: string;
  /**
   * When false (default), overlays cannot escalate `allowRiskyTweaks` from false to true.
   * Escalation attempts are recorded in `conflicts`.
   */
  allowRiskyEscalation?: boolean;
  /** Optional catalog override for deterministic unit testing. */
  catalog?: TweakDefinition[];
  /** Optional timestamp override for deterministic unit testing. */
  exportedAt?: string;
}

function resolvePlatform(
  current: PlatformId | 'all',
  overlay: PolicyProfile,
  conflicts: PolicyMergeConflict[],
): PlatformId | 'all' {
  if (overlay.platform === 'all' || current === overlay.platform) {
    return current;
  }
  if (current === 'all') {
    return overlay.platform;
  }
  conflicts.push({
    kind: 'platform_mismatch',
    sourceProfile: overlay.name,
    target: `${current} vs ${overlay.platform}`,
    risk: 'caution',
    message: `Overlay "${overlay.name}" targets ${overlay.platform}, which conflicts with base platform ${current}. Keeping ${current}.`,
  });
  return current;
}

/**
 * Deterministically merges a base PolicyProfile with one or more overlay profiles.
 * Deduplicates and sorts lists, detects cross-platform mismatches, and prevents
 * silent escalation of `allowRiskyTweaks` unless explicitly authorized.
 */
export function mergePolicyProfiles(
  base: PolicyProfile,
  overlays: PolicyProfile[],
  options: MergePolicyOptions = {},
): PolicyMergeResult {
  const catalog = options.catalog ?? TWEAK_CATALOG;
  const catalogMap = new Map(catalog.map((t) => [t.id, t]));
  const conflicts: PolicyMergeConflict[] = [];

  const enabledTweaks = new Set(base.enabledTweakIds);
  const disabledStartups = new Set(base.disabledStartupNames);
  const disabledServices = new Set(base.disabledServiceNames);

  let platform: PlatformId | 'all' = base.platform;
  let allowRiskyTweaks = base.allowRiskyTweaks;

  for (const overlay of overlays) {
    platform = resolvePlatform(platform, overlay, conflicts);

    if (!allowRiskyTweaks && overlay.allowRiskyTweaks) {
      if (options.allowRiskyEscalation) {
        allowRiskyTweaks = true;
      } else {
        conflicts.push({
          kind: 'risky_escalation_blocked',
          sourceProfile: overlay.name,
          target: 'allowRiskyTweaks',
          risk: 'risky',
          message: `Overlay "${overlay.name}" requested allowRiskyTweaks=true, but escalation is blocked by default.`,
        });
      }
    }

    for (const id of overlay.enabledTweakIds) {
      const def = catalogMap.get(id);
      if (def?.risk === 'risky' && !enabledTweaks.has(id)) {
        conflicts.push({
          kind: 'risky_tweak_included',
          sourceProfile: overlay.name,
          target: id,
          risk: 'risky',
          message: `Overlay "${overlay.name}" adds RISKY tweak "${id}" (${def.title}). Review before rollout.`,
        });
      }
      enabledTweaks.add(id);
    }

    for (const s of overlay.disabledStartupNames) {
      disabledStartups.add(s);
    }

    for (const svc of overlay.disabledServiceNames) {
      disabledServices.add(svc);
    }
  }

  const sortedTweaks = Array.from(enabledTweaks).sort();
  const riskBreakdown = { safe: 0, caution: 0, risky: 0 };
  for (const id of sortedTweaks) {
    const risk = catalogMap.get(id)?.risk ?? 'caution';
    riskBreakdown[risk] += 1;
  }

  const mergedName =
    options.name?.trim() ||
    [base.name, ...overlays.map((o) => o.name)].filter(Boolean).join(' + ');

  const merged: PolicyProfile = {
    schemaVersion: 1,
    name: mergedName,
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    platform,
    enabledTweakIds: sortedTweaks,
    disabledStartupNames: Array.from(disabledStartups).sort(),
    disabledServiceNames: Array.from(disabledServices).sort(),
    allowRiskyTweaks,
  };

  return {
    merged,
    conflicts,
    riskBreakdown,
    requiresEscalationReview: conflicts.some((c) => c.risk === 'risky'),
  };
}
