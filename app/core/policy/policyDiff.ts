import { TWEAK_CATALOG } from '../catalog/tweaksCatalog';
import type { PolicyProfile, RiskLevel, TweakDefinition } from '../types';

export interface PolicyTweakDiffItem {
  tweakId: string;
  title: string;
  change: 'added' | 'removed';
  risk: RiskLevel;
  requiresAdmin: boolean;
}

export interface PolicyDiffSummary {
  baselineName: string;
  targetName: string;
  platformChanged: boolean;
  allowRiskyEscalated: boolean;
  requiresEscalationReview: boolean;
  addedTweaks: PolicyTweakDiffItem[];
  removedTweaks: PolicyTweakDiffItem[];
  addedDisabledStartups: string[];
  removedDisabledStartups: string[];
  addedDisabledServices: string[];
  removedDisabledServices: string[];
  riskBreakdown: {
    safe: number;
    caution: number;
    risky: number;
  };
}

function diffStringLists(before: string[], after: string[]): { added: string[]; removed: string[] } {
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return {
    added: Array.from(afterSet).filter((item) => !beforeSet.has(item)).sort(),
    removed: Array.from(beforeSet).filter((item) => !afterSet.has(item)).sort(),
  };
}

function toTweakDiffItem(
  tweakId: string,
  change: 'added' | 'removed',
  catalogMap: Map<string, TweakDefinition>,
): PolicyTweakDiffItem {
  const def = catalogMap.get(tweakId);
  return {
    tweakId,
    title: def?.title ?? tweakId,
    change,
    risk: def?.risk ?? 'caution',
    requiresAdmin: def?.requiresAdmin ?? false,
  };
}

/**
 * Compares two PolicyProfile baselines and produces a risk-tiered change summary
 * suitable for IT change reviews prior to policy rollout.
 */
export function diffPolicyProfiles(
  baseline: PolicyProfile,
  target: PolicyProfile,
  catalog: TweakDefinition[] = TWEAK_CATALOG,
): PolicyDiffSummary {
  const catalogMap = new Map(catalog.map((t) => [t.id, t]));
  const tweakDiff = diffStringLists(baseline.enabledTweakIds, target.enabledTweakIds);
  const startupDiff = diffStringLists(baseline.disabledStartupNames, target.disabledStartupNames);
  const serviceDiff = diffStringLists(baseline.disabledServiceNames, target.disabledServiceNames);

  const addedTweaks = tweakDiff.added.map((id) => toTweakDiffItem(id, 'added', catalogMap));
  const removedTweaks = tweakDiff.removed.map((id) => toTweakDiffItem(id, 'removed', catalogMap));

  const riskBreakdown = { safe: 0, caution: 0, risky: 0 };
  for (const item of [...addedTweaks, ...removedTweaks]) {
    riskBreakdown[item.risk] += 1;
  }

  const allowRiskyEscalated = !baseline.allowRiskyTweaks && target.allowRiskyTweaks;
  const hasAddedRiskyTweak = addedTweaks.some((item) => item.risk === 'risky');

  return {
    baselineName: baseline.name,
    targetName: target.name,
    platformChanged: baseline.platform !== target.platform,
    allowRiskyEscalated,
    requiresEscalationReview: allowRiskyEscalated || hasAddedRiskyTweak,
    addedTweaks,
    removedTweaks,
    addedDisabledStartups: startupDiff.added,
    removedDisabledStartups: startupDiff.removed,
    addedDisabledServices: serviceDiff.added,
    removedDisabledServices: serviceDiff.removed,
    riskBreakdown,
  };
}

/**
 * Formats a PolicyDiffSummary as clean Markdown for change tickets or audit reviews.
 */
export function formatPolicyDiffMarkdown(diff: PolicyDiffSummary): string {
  const lines: string[] = [
    `# Policy Baseline Diff: ${diff.baselineName} → ${diff.targetName}`,
    '',
    `- **Escalation Review Required:** ${diff.requiresEscalationReview ? 'YES' : 'NO'}`,
    `- **allowRiskyTweaks Escalated:** ${diff.allowRiskyEscalated ? 'YES' : 'NO'}`,
    `- **Platform Changed:** ${diff.platformChanged ? 'YES' : 'NO'}`,
    `- **Risk Breakdown:** ${diff.riskBreakdown.safe} safe, ${diff.riskBreakdown.caution} caution, ${diff.riskBreakdown.risky} risky`,
    '',
    '## Tweak Changes',
    '',
  ];

  if (diff.addedTweaks.length === 0 && diff.removedTweaks.length === 0) {
    lines.push('No tweak changes.');
  } else {
    for (const item of diff.addedTweaks) {
      lines.push(`- [+ ADDED] \`${item.tweakId}\` (${item.risk.toUpperCase()}) — ${item.title}`);
    }
    for (const item of diff.removedTweaks) {
      lines.push(`- [- REMOVED] \`${item.tweakId}\` (${item.risk.toUpperCase()}) — ${item.title}`);
    }
  }

  if (diff.addedDisabledStartups.length > 0 || diff.removedDisabledStartups.length > 0) {
    lines.push('', '## Disabled Startup Changes', '');
    for (const name of diff.addedDisabledStartups) {
      lines.push(`- [+ ADDED] \`${name}\``);
    }
    for (const name of diff.removedDisabledStartups) {
      lines.push(`- [- REMOVED] \`${name}\``);
    }
  }

  if (diff.addedDisabledServices.length > 0 || diff.removedDisabledServices.length > 0) {
    lines.push('', '## Disabled Service Changes', '');
    for (const name of diff.addedDisabledServices) {
      lines.push(`- [+ ADDED] \`${name}\``);
    }
    for (const name of diff.removedDisabledServices) {
      lines.push(`- [- REMOVED] \`${name}\``);
    }
  }

  return `${lines.join('\n')}\n`;
}
