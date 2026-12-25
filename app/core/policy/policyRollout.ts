import { TWEAK_CATALOG } from '../catalog/tweaksCatalog';
import type { PolicyProfile, RiskLevel, TweakDefinition, TweakState } from '../types';
import { diffPolicyProfiles, type PolicyDiffSummary } from './policyDiff';
import { planPolicyRemediation, type RemediationCandidate } from './policyEngine';
import { lintPolicyProfile, type PolicyLintReport } from './policyLint';

export type RolloutDecision = 'ready' | 'review_required' | 'blocked';

export interface RolloutGateCheck {
  id: string;
  status: 'pass' | 'warn' | 'block';
  risk: RiskLevel;
  message: string;
  remediation: string;
}

export interface RolloutPhase {
  phase: 1 | 2 | 3;
  risk: RiskLevel;
  title: string;
  requiresSnapshot: boolean;
  requiresApproval: boolean;
  tweakIds: string[];
}

export interface PolicyRolloutPlan {
  profileName: string;
  platform: PolicyProfile['platform'];
  generatedAt: string;
  decision: RolloutDecision;
  overallRisk: RiskLevel;
  gates: RolloutGateCheck[];
  phases: RolloutPhase[];
  lint: PolicyLintReport;
  diff?: PolicyDiffSummary;
  remediation?: RemediationCandidate[];
  riskBreakdown: {
    safe: number;
    caution: number;
    risky: number;
  };
}

export interface PlanPolicyRolloutOptions {
  /** Optional baseline profile to diff against before rollout. */
  baseline?: PolicyProfile;
  /** Optional live tweak states to compute risk-tiered remediation steps. */
  states?: TweakState[];
  /** Maximum risk tier allowed without blocking rollout. Defaults to 'caution'. */
  maxAutoRisk?: RiskLevel;
  /** Require a snapshot before any caution or risky phase. Defaults to true. */
  requireSnapshotForElevated?: boolean;
  /** Optional catalog override for deterministic unit testing. */
  catalog?: TweakDefinition[];
  /** Optional timestamp override for deterministic unit testing. */
  generatedAt?: string;
}

const RISK_ORDER: Record<RiskLevel, number> = {
  safe: 0,
  caution: 1,
  risky: 2,
};

/**
 * Generates a deterministic, read-only, risk-tiered rollout plan for a PolicyProfile.
 * Pure, low-resource, cross-platform, and shell:false safe.
 */
export function planPolicyRollout(
  profile: PolicyProfile,
  options: PlanPolicyRolloutOptions = {},
): PolicyRolloutPlan {
  const catalog = options.catalog ?? TWEAK_CATALOG;
  const catalogMap = new Map(catalog.map((t) => [t.id, t]));
  const maxAutoRisk: RiskLevel = options.maxAutoRisk ?? 'caution';
  const requireSnapshotForElevated = options.requireSnapshotForElevated ?? true;

  const lint = lintPolicyProfile(profile, catalog);
  const diff = options.baseline ? diffPolicyProfiles(options.baseline, profile, catalog) : undefined;
  const remediation = options.states ? planPolicyRemediation(profile, options.states) : undefined;

  const gates: RolloutGateCheck[] = [];

  if (!lint.valid) {
    gates.push({
      id: 'policy_lint_valid',
      status: 'block',
      risk: 'risky',
      message: `Policy lint reported ${lint.riskBreakdown.risky} risky issue(s) blocking rollout.`,
      remediation: 'Resolve protected service or blocked risky tweak findings before retrying rollout.',
    });
  } else if (lint.riskBreakdown.caution > 0) {
    gates.push({
      id: 'policy_lint_valid',
      status: 'warn',
      risk: 'caution',
      message: `Policy lint passed with ${lint.riskBreakdown.caution} caution finding(s).`,
      remediation: 'Review caution findings (unknown tweaks or platform mismatches) prior to rollout.',
    });
  } else {
    gates.push({
      id: 'policy_lint_valid',
      status: 'pass',
      risk: 'safe',
      message: 'Policy lint passed with no blocking or caution findings.',
      remediation: 'No action required.',
    });
  }

  const safeIds: string[] = [];
  const cautionIds: string[] = [];
  const riskyIds: string[] = [];

  const targetIds = remediation
    ? remediation.filter((r) => r.allowedByPolicy).map((r) => r.tweakId)
    : Array.from(new Set(profile.enabledTweakIds)).sort();

  for (const id of targetIds) {
    const risk = catalogMap.get(id)?.risk ?? 'caution';
    if (risk === 'safe') safeIds.push(id);
    else if (risk === 'caution') cautionIds.push(id);
    else riskyIds.push(id);
  }

  const riskBreakdown = {
    safe: safeIds.length,
    caution: cautionIds.length,
    risky: riskyIds.length,
  };

  if (riskyIds.length > 0 && RISK_ORDER.risky > RISK_ORDER[maxAutoRisk]) {
    gates.push({
      id: 'risk_cap',
      status: 'block',
      risk: 'risky',
      message: `Rollout includes ${riskyIds.length} risky tweak(s), exceeding maxAutoRisk="${maxAutoRisk}".`,
      remediation: 'Remove risky tweaks or explicitly raise maxAutoRisk after change-advisory approval.',
    });
  } else if (cautionIds.length > 0 && RISK_ORDER.caution > RISK_ORDER[maxAutoRisk]) {
    gates.push({
      id: 'risk_cap',
      status: 'warn',
      risk: 'caution',
      message: `Rollout includes ${cautionIds.length} caution tweak(s), exceeding maxAutoRisk="${maxAutoRisk}".`,
      remediation: 'Review caution tweaks and capture a pre-rollout snapshot before applying.',
    });
  } else {
    gates.push({
      id: 'risk_cap',
      status: 'pass',
      risk: 'safe',
      message: `All ${targetIds.length} planned tweak(s) are within maxAutoRisk="${maxAutoRisk}".`,
      remediation: 'No action required.',
    });
  }

  if (diff?.requiresEscalationReview) {
    gates.push({
      id: 'baseline_escalation_review',
      status: 'warn',
      risk: 'risky',
      message: 'Diff against baseline detected privilege/risk escalation requiring review.',
      remediation: 'Obtain change-advisory sign-off for allowRiskyTweaks or newly added risky tweaks.',
    });
  }

  if (diff?.platformChanged) {
    gates.push({
      id: 'baseline_platform_change',
      status: 'warn',
      risk: 'caution',
      message: `Target platform changed from "${options.baseline?.platform}" to "${profile.platform}".`,
      remediation: 'Confirm rollout target fleet matches the updated platform scope.',
    });
  }

  const phases: RolloutPhase[] = [];
  if (safeIds.length > 0) {
    phases.push({
      phase: 1,
      risk: 'safe',
      title: 'Safe baseline optimizations',
      requiresSnapshot: false,
      requiresApproval: false,
      tweakIds: safeIds.sort(),
    });
  }
  if (cautionIds.length > 0) {
    phases.push({
      phase: 2,
      risk: 'caution',
      title: 'Caution-tier changes',
      requiresSnapshot: requireSnapshotForElevated,
      requiresApproval: false,
      tweakIds: cautionIds.sort(),
    });
  }
  if (riskyIds.length > 0) {
    phases.push({
      phase: 3,
      risk: 'risky',
      title: 'Risky-tier changes (approval required)',
      requiresSnapshot: requireSnapshotForElevated,
      requiresApproval: true,
      tweakIds: riskyIds.sort(),
    });
  }

  const hasBlock = gates.some((g) => g.status === 'block');
  const hasWarn = gates.some((g) => g.status === 'warn');
  const decision: RolloutDecision = hasBlock ? 'blocked' : hasWarn ? 'review_required' : 'ready';

  const overallRisk: RiskLevel =
    riskyIds.length > 0 || lint.overallRisk === 'risky'
      ? 'risky'
      : cautionIds.length > 0 || lint.overallRisk === 'caution'
        ? 'caution'
        : 'safe';

  return {
    profileName: profile.name,
    platform: profile.platform,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    decision,
    overallRisk,
    gates,
    phases,
    lint,
    diff,
    remediation,
    riskBreakdown,
  };
}

/**
 * Formats a PolicyRolloutPlan as clean Markdown for change tickets and CI gates.
 */
export function formatPolicyRolloutMarkdown(plan: PolicyRolloutPlan): string {
  const lines: string[] = [
    `# Policy Rollout Plan: ${plan.profileName}`,
    '',
    `- **Generated:** ${plan.generatedAt}`,
    `- **Platform:** ${plan.platform}`,
    `- **Decision:** ${plan.decision.toUpperCase()}`,
    `- **Overall Risk:** ${plan.overallRisk.toUpperCase()}`,
    `- **Planned Tweaks:** ${plan.riskBreakdown.safe} safe, ${plan.riskBreakdown.caution} caution, ${plan.riskBreakdown.risky} risky`,
    '',
    '## Gate Checks',
    '',
  ];

  for (const g of plan.gates) {
    lines.push(`- [${g.status.toUpperCase()}] \`${g.id}\` (${g.risk.toUpperCase()}) — ${g.message}`);
  }

  lines.push('', '## Rollout Phases', '');
  if (plan.phases.length === 0) {
    lines.push('No tweak changes scheduled for rollout.');
  } else {
    for (const p of plan.phases) {
      const tags = [
        p.requiresSnapshot ? 'snapshot required' : 'no snapshot required',
        p.requiresApproval ? 'approval required' : 'auto-eligible',
      ].join(', ');
      lines.push(`### Phase ${p.phase}: ${p.title} (${p.risk.toUpperCase()} — ${tags})`);
      for (const id of p.tweakIds) {
        lines.push(`- \`${id}\``);
      }
      lines.push('');
    }
  }

  return `${lines.join('\n').trimEnd()}\n`;
}
