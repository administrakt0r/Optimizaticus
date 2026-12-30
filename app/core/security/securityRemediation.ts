import type { RiskLevel } from '../types';
import type { SecurityCategory, SecurityFinding, SecurityPostureReport } from './securityPosture';

export type RemediationEffort = 'low' | 'medium' | 'high';
export type RemediationPriority = 'immediate' | 'scheduled' | 'monitor';

export interface RemediationAction {
  id: string;
  order: number;
  category: SecurityCategory;
  risk: RiskLevel;
  priority: RemediationPriority;
  effort: RemediationEffort;
  requiresAdmin: boolean;
  title: string;
  detail: string;
  remediation: string;
}

export interface RemediationPhase {
  phase: 1 | 2;
  label: string;
  priority: RemediationPriority;
  risk: RiskLevel;
  actions: RemediationAction[];
}

export interface SecurityRemediationPlan {
  generatedAt: string;
  sourceGeneratedAt: string;
  overallScore: number;
  overallRisk: RiskLevel;
  totalActions: number;
  immediateCount: number;
  scheduledCount: number;
  adminRequiredCount: number;
  phases: RemediationPhase[];
  summary: string;
}

const RISK_ORDER: Record<RiskLevel, number> = {
  risky: 0,
  caution: 1,
  safe: 2,
};

function estimateEffort(finding: SecurityFinding): RemediationEffort {
  if (finding.category === 'hosts') return 'low';
  if (finding.category === 'network') return finding.risk === 'risky' ? 'high' : 'medium';
  return finding.risk === 'risky' ? 'medium' : 'low';
}

function requiresAdminForFinding(finding: SecurityFinding): boolean {
  return finding.category === 'hosts' || finding.category === 'network';
}

/**
 * Builds a prioritized, risk-tiered remediation plan from a SecurityPostureReport.
 * Pure, low-resource, cross-platform, and shell:false safe.
 */
export function buildSecurityRemediationPlan(
  report: SecurityPostureReport,
  options: { generatedAt?: string } = {},
): SecurityRemediationPlan {
  const deduped = new Map<string, SecurityFinding>();
  for (const finding of report.findings) {
    if (finding.risk === 'safe') continue;
    const existing = deduped.get(finding.id);
    if (!existing || RISK_ORDER[finding.risk] < RISK_ORDER[existing.risk]) {
      deduped.set(finding.id, finding);
    }
  }

  const ordered = Array.from(deduped.values()).sort(
    (a, b) =>
      RISK_ORDER[a.risk] - RISK_ORDER[b.risk] ||
      a.category.localeCompare(b.category) ||
      a.title.localeCompare(b.title),
  );

  const actions: RemediationAction[] = ordered.map((finding, index) => ({
    id: finding.id,
    order: index + 1,
    category: finding.category,
    risk: finding.risk,
    priority: finding.risk === 'risky' ? 'immediate' : 'scheduled',
    effort: estimateEffort(finding),
    requiresAdmin: requiresAdminForFinding(finding),
    title: finding.title,
    detail: finding.detail,
    remediation: finding.remediation,
  }));

  const immediateActions = actions.filter((a) => a.priority === 'immediate');
  const scheduledActions = actions.filter((a) => a.priority === 'scheduled');
  const phases: RemediationPhase[] = [];

  if (immediateActions.length > 0) {
    phases.push({
      phase: 1,
      label: 'Immediate Risk Containment',
      priority: 'immediate',
      risk: 'risky',
      actions: immediateActions,
    });
  }

  if (scheduledActions.length > 0) {
    phases.push({
      phase: phases.length === 0 ? 1 : 2,
      label: 'Scheduled Hardening',
      priority: 'scheduled',
      risk: 'caution',
      actions: scheduledActions,
    });
  }

  const adminRequiredCount = actions.filter((a) => a.requiresAdmin).length;
  const overallRisk: RiskLevel =
    immediateActions.length > 0 ? 'risky' : scheduledActions.length > 0 ? 'caution' : 'safe';

  const summary =
    actions.length === 0
      ? 'No remediation actions required.'
      : `${actions.length} action${actions.length === 1 ? '' : 's'} (${immediateActions.length} immediate, ${scheduledActions.length} scheduled, ${adminRequiredCount} requiring admin)`;

  return {
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    sourceGeneratedAt: report.generatedAt,
    overallScore: report.overallScore,
    overallRisk,
    totalActions: actions.length,
    immediateCount: immediateActions.length,
    scheduledCount: scheduledActions.length,
    adminRequiredCount,
    phases,
    summary,
  };
}

/**
 * Formats a SecurityRemediationPlan as a Markdown checklist for IT change reviews.
 */
export function formatSecurityRemediationMarkdown(plan: SecurityRemediationPlan): string {
  const lines: string[] = [
    '# Optimizaticus Security Remediation Plan',
    '',
    `- **Generated:** ${plan.generatedAt}`,
    `- **Source Posture Report:** ${plan.sourceGeneratedAt} (${plan.overallScore}/100)`,
    `- **Overall Risk:** ${plan.overallRisk.toUpperCase()}`,
    `- **Summary:** ${plan.summary}`,
    '',
  ];

  if (plan.phases.length === 0) {
    lines.push('All audited checks are clean. No remediation actions required.');
    return `${lines.join('\n')}\n`;
  }

  for (const phase of plan.phases) {
    lines.push(`## Phase ${phase.phase}: ${phase.label} (${phase.risk.toUpperCase()})`, '');
    for (const action of phase.actions) {
      const adminTag = action.requiresAdmin ? ' [admin]' : '';
      lines.push(
        `- [ ] **#${action.order} [${action.risk.toUpperCase()}] ${action.category}** (${action.effort} effort${adminTag}): ${action.title} — ${action.remediation}`,
      );
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}
