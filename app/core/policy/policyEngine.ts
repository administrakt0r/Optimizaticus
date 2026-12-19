import type { DriftReportItem, PlatformId, PolicyProfile, RiskLevel, TweakState } from '../types';

export interface PolicyDriftSummary {
  profileName: string;
  platform: PlatformId | 'all';
  totalEvaluated: number;
  compliantCount: number;
  driftCount: number;
  unsupportedCount: number;
  compliancePercent: number;
  items: DriftReportItem[];
}

export interface RemediationCandidate {
  tweakId: string;
  title: string;
  risk: RiskLevel;
  requiresAdmin: boolean;
  allowedByPolicy: boolean;
  reason: string;
}

/**
 * Creates a normalized PolicyProfile snapshot from current tweak states.
 */
export function buildPolicyProfile(params: {
  name: string;
  platform: PlatformId | 'all';
  states: TweakState[];
  disabledStartupNames?: string[];
  disabledServiceNames?: string[];
  allowRiskyTweaks?: boolean;
}): PolicyProfile {
  return {
    schemaVersion: 1,
    name: params.name.trim(),
    exportedAt: new Date().toISOString(),
    platform: params.platform,
    enabledTweakIds: params.states.filter((s) => s.applied).map((s) => s.id),
    disabledStartupNames: params.disabledStartupNames ?? [],
    disabledServiceNames: params.disabledServiceNames ?? [],
    allowRiskyTweaks: params.allowRiskyTweaks ?? false,
  };
}

/**
 * Evaluates system tweak states against a target PolicyProfile and computes
 * per-tweak drift status plus an overall compliance score.
 */
export function evaluatePolicyDrift(profile: PolicyProfile, states: TweakState[]): PolicyDriftSummary {
  const expectedSet = new Set(profile.enabledTweakIds);
  const items: DriftReportItem[] = states.map((s) => {
    const expected = expectedSet.has(s.id);
    return {
      tweakId: s.id,
      title: s.title,
      expectedApplied: expected,
      actualApplied: s.applied,
      status: !s.supported ? 'unsupported' : expected === s.applied ? 'compliant' : 'drift',
    };
  });

  const compliantCount = items.filter((i) => i.status === 'compliant').length;
  const driftCount = items.filter((i) => i.status === 'drift').length;
  const unsupportedCount = items.filter((i) => i.status === 'unsupported').length;
  const applicable = compliantCount + driftCount;
  const compliancePercent = applicable === 0 ? 100 : Math.round((compliantCount / applicable) * 100);

  return {
    profileName: profile.name,
    platform: profile.platform,
    totalEvaluated: items.length,
    compliantCount,
    driftCount,
    unsupportedCount,
    compliancePercent,
    items,
  };
}

/**
 * Generates a risk-tier-gated remediation plan for drifted tweaks that are
 * expected to be applied. Risky tweaks are blocked unless the policy explicitly
 * sets allowRiskyTweaks: true.
 */
export function planPolicyRemediation(profile: PolicyProfile, states: TweakState[]): RemediationCandidate[] {
  const expectedSet = new Set(profile.enabledTweakIds);
  const candidates: RemediationCandidate[] = [];

  for (const state of states) {
    if (!state.supported) continue;
    const expected = expectedSet.has(state.id);
    if (!expected || state.applied) continue;

    if (state.risk === 'risky' && !profile.allowRiskyTweaks) {
      candidates.push({
        tweakId: state.id,
        title: state.title,
        risk: state.risk,
        requiresAdmin: state.requiresAdmin,
        allowedByPolicy: false,
        reason: 'Blocked: policy disallows risky tweaks (allowRiskyTweaks is false).',
      });
      continue;
    }

    candidates.push({
      tweakId: state.id,
      title: state.title,
      risk: state.risk,
      requiresAdmin: state.requiresAdmin,
      allowedByPolicy: true,
      reason:
        state.risk === 'caution'
          ? 'Eligible for remediation with snapshot backup (CAUTION tier).'
          : state.risk === 'risky'
            ? 'Eligible for remediation under explicit allowRiskyTweaks policy.'
            : 'Safe to remediate automatically.',
    });
  }

  return candidates;
}
