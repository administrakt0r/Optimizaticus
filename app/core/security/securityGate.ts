import type { RiskLevel } from '../types';
import type { SecurityCategory, SecurityPostureReport } from './securityPosture';
import type { SecurityWaiverEvaluation } from './securityWaiver';

export type SecurityGateStatus = 'pass' | 'warn' | 'fail';

export interface SecurityGatePolicy {
  minScore?: number;
  maxRiskyFindings?: number;
  maxCautionFindings?: number;
  maxExpiredWaivers?: number;
  maxBlockedWaivers?: number;
  failOnCategories?: SecurityCategory[];
}

export interface SecurityGateViolation {
  rule: string;
  severity: 'fail' | 'warn';
  message: string;
  actual: number;
  threshold: number;
}

export interface SecurityGateResult {
  evaluatedAt: string;
  status: SecurityGateStatus;
  passed: boolean;
  risk: RiskLevel;
  effectiveScore: number;
  effectiveGrade: SecurityPostureReport['grade'];
  activeRiskyCount: number;
  activeCautionCount: number;
  expiredWaiverCount: number;
  blockedWaiverCount: number;
  violations: SecurityGateViolation[];
  warnings: SecurityGateViolation[];
  summary: string;
}

/**
 * Evaluates a SecurityPostureReport (or a SecurityWaiverEvaluation) against
 * enterprise compliance gate thresholds.
 * Pure, low-resource, cross-platform, and shell:false safe.
 */
export function evaluateSecurityGate(
  input: SecurityPostureReport | SecurityWaiverEvaluation,
  policy: SecurityGatePolicy = {},
  options: { now?: string } = {},
): SecurityGateResult {
  const evaluatedAt = options.now ?? new Date().toISOString();
  const minScore = policy.minScore ?? 80;
  const maxRiskyFindings = policy.maxRiskyFindings ?? 0;
  const maxCautionFindings = policy.maxCautionFindings;
  const maxExpiredWaivers = policy.maxExpiredWaivers ?? 0;
  const maxBlockedWaivers = policy.maxBlockedWaivers ?? 0;
  const failOnCategories = new Set(policy.failOnCategories ?? []);

  const isWaiverEval = 'activeFindings' in input;
  const effectiveScore = isWaiverEval ? input.effectiveScore : input.overallScore;
  const effectiveGrade = isWaiverEval ? input.effectiveGrade : input.grade;
  const activeFindings = isWaiverEval ? input.activeFindings : input.findings;
  const expiredWaiverCount = isWaiverEval ? input.expiredWaivers.length : 0;
  const blockedWaiverCount = isWaiverEval ? input.blockedWaivers.length : 0;

  const activeRiskyCount = activeFindings.filter((f) => f.risk === 'risky').length;
  const activeCautionCount = activeFindings.filter((f) => f.risk === 'caution').length;

  const violations: SecurityGateViolation[] = [];
  const warnings: SecurityGateViolation[] = [];

  if (effectiveScore < minScore) {
    violations.push({
      rule: 'minScore',
      severity: 'fail',
      message: `Security score ${effectiveScore}/100 is below minimum threshold ${minScore}/100.`,
      actual: effectiveScore,
      threshold: minScore,
    });
  }

  if (activeRiskyCount > maxRiskyFindings) {
    violations.push({
      rule: 'maxRiskyFindings',
      severity: 'fail',
      message: `Found ${activeRiskyCount} active risky finding(s), exceeding limit of ${maxRiskyFindings}.`,
      actual: activeRiskyCount,
      threshold: maxRiskyFindings,
    });
  }

  if (maxCautionFindings !== undefined && activeCautionCount > maxCautionFindings) {
    warnings.push({
      rule: 'maxCautionFindings',
      severity: 'warn',
      message: `Found ${activeCautionCount} active caution finding(s), exceeding limit of ${maxCautionFindings}.`,
      actual: activeCautionCount,
      threshold: maxCautionFindings,
    });
  }

  if (expiredWaiverCount > maxExpiredWaivers) {
    violations.push({
      rule: 'maxExpiredWaivers',
      severity: 'fail',
      message: `Found ${expiredWaiverCount} expired or invalid waiver(s), exceeding limit of ${maxExpiredWaivers}.`,
      actual: expiredWaiverCount,
      threshold: maxExpiredWaivers,
    });
  }

  if (blockedWaiverCount > maxBlockedWaivers) {
    violations.push({
      rule: 'maxBlockedWaivers',
      severity: 'fail',
      message: `Found ${blockedWaiverCount} blocked risky waiver(s), exceeding limit of ${maxBlockedWaivers}.`,
      actual: blockedWaiverCount,
      threshold: maxBlockedWaivers,
    });
  }

  if (failOnCategories.size > 0) {
    for (const category of failOnCategories) {
      const count = activeFindings.filter((f) => f.category === category && f.risk !== 'safe').length;
      if (count > 0) {
        violations.push({
          rule: `failOnCategory:${category}`,
          severity: 'fail',
          message: `Category "${category}" has ${count} active non-safe finding(s).`,
          actual: count,
          threshold: 0,
        });
      }
    }
  }

  const status: SecurityGateStatus =
    violations.length > 0 ? 'fail' : warnings.length > 0 ? 'warn' : 'pass';
  const passed = status !== 'fail';
  const risk: RiskLevel =
    status === 'fail' ? 'risky' : status === 'warn' ? 'caution' : 'safe';

  const summaryParts = [
    `Gate ${status.toUpperCase()}`,
    `score ${effectiveScore}/100 (min ${minScore})`,
    `${activeRiskyCount} risky`,
    `${activeCautionCount} caution`,
  ];
  if (violations.length > 0) summaryParts.push(`${violations.length} violation(s)`);
  if (warnings.length > 0) summaryParts.push(`${warnings.length} warning(s)`);

  return {
    evaluatedAt,
    status,
    passed,
    risk,
    effectiveScore,
    effectiveGrade,
    activeRiskyCount,
    activeCautionCount,
    expiredWaiverCount,
    blockedWaiverCount,
    violations,
    warnings,
    summary: summaryParts.join(', '),
  };
}

/**
 * Formats a SecurityGateResult as Markdown for CI/CD and IT change-review checks.
 */
export function formatSecurityGateMarkdown(result: SecurityGateResult): string {
  const lines: string[] = [
    '# Optimizaticus Security Compliance Gate',
    '',
    `- **Evaluated:** ${result.evaluatedAt}`,
    `- **Status:** ${result.status.toUpperCase()} (${result.passed ? 'PASS' : 'BLOCKED'})`,
    `- **Risk Tier:** ${result.risk.toUpperCase()}`,
    `- **Effective Posture:** ${result.effectiveScore}/100 (Grade ${result.effectiveGrade})`,
    `- **Summary:** ${result.summary}`,
    '',
  ];

  if (result.violations.length > 0) {
    lines.push('## Violations', '');
    for (const v of result.violations) {
      lines.push(`- [FAIL] \`${v.rule}\`: ${v.message}`);
    }
    lines.push('');
  }

  if (result.warnings.length > 0) {
    lines.push('## Warnings', '');
    for (const w of result.warnings) {
      lines.push(`- [WARN] \`${w.rule}\`: ${w.message}`);
    }
    lines.push('');
  }

  if (result.violations.length === 0 && result.warnings.length === 0) {
    lines.push('All compliance gate thresholds passed with no violations or warnings.', '');
  }

  return `${lines.join('\n')}\n`;
}
