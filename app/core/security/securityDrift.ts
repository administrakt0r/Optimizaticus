import type { RiskLevel } from '../types';
import type { SecurityFinding, SecurityPostureReport } from './securityPosture';

export interface FindingRiskChange {
  id: string;
  category: SecurityFinding['category'];
  title: string;
  previousRisk: RiskLevel;
  currentRisk: RiskLevel;
  detail: string;
}

export interface SecurityDriftReport {
  baselineAt: string;
  currentAt: string;
  baselineScore: number;
  currentScore: number;
  scoreDelta: number;
  baselineGrade: SecurityPostureReport['grade'];
  currentGrade: SecurityPostureReport['grade'];
  gradeChanged: boolean;
  driftRisk: RiskLevel;
  newFindings: SecurityFinding[];
  resolvedFindings: SecurityFinding[];
  persistingFindings: SecurityFinding[];
  escalatedFindings: FindingRiskChange[];
  improvedFindings: FindingRiskChange[];
  summary: string;
}

const RISK_SEVERITY: Record<RiskLevel, number> = {
  safe: 0,
  caution: 1,
  risky: 2,
};

/**
 * Compares a baseline SecurityPostureReport against a current report to detect
 * configuration drift, new exposures, resolved issues, and risk-tier escalations.
 * Pure, cross-platform, low-resource, and shell:false safe.
 */
function indexByHighestRisk(findings: SecurityFinding[]): Map<string, SecurityFinding> {
  const map = new Map<string, SecurityFinding>();
  for (const finding of findings) {
    const existing = map.get(finding.id);
    if (!existing || RISK_SEVERITY[finding.risk] > RISK_SEVERITY[existing.risk]) {
      map.set(finding.id, finding);
    }
  }
  return map;
}

export function diffSecurityPosture(
  baseline: SecurityPostureReport,
  current: SecurityPostureReport,
): SecurityDriftReport {
  const baselineMap = indexByHighestRisk(baseline.findings);
  const currentMap = indexByHighestRisk(current.findings);

  const newFindings: SecurityFinding[] = [];
  const resolvedFindings: SecurityFinding[] = [];
  const persistingFindings: SecurityFinding[] = [];
  const escalatedFindings: FindingRiskChange[] = [];
  const improvedFindings: FindingRiskChange[] = [];

  for (const curr of currentMap.values()) {
    const prev = baselineMap.get(curr.id);
    if (!prev) {
      newFindings.push(curr);
      continue;
    }

    persistingFindings.push(curr);
    const prevSev = RISK_SEVERITY[prev.risk];
    const currSev = RISK_SEVERITY[curr.risk];
    if (currSev > prevSev) {
      escalatedFindings.push({
        id: curr.id,
        category: curr.category,
        title: curr.title,
        previousRisk: prev.risk,
        currentRisk: curr.risk,
        detail: curr.detail,
      });
    } else if (currSev < prevSev) {
      improvedFindings.push({
        id: curr.id,
        category: curr.category,
        title: curr.title,
        previousRisk: prev.risk,
        currentRisk: curr.risk,
        detail: curr.detail,
      });
    }
  }

  for (const prev of baselineMap.values()) {
    if (!currentMap.has(prev.id)) {
      resolvedFindings.push(prev);
    }
  }

  const scoreDelta = current.overallScore - baseline.overallScore;
  const gradeChanged = baseline.grade !== current.grade;

  const hasNewRisky = newFindings.some((f) => f.risk === 'risky');
  const hasEscalatedToRisky = escalatedFindings.some((f) => f.currentRisk === 'risky');
  const hasNewCaution = newFindings.some((f) => f.risk === 'caution');

  let driftRisk: RiskLevel = 'safe';
  if (hasNewRisky || hasEscalatedToRisky || scoreDelta <= -15) {
    driftRisk = 'risky';
  } else if (hasNewCaution || escalatedFindings.length > 0 || scoreDelta < 0) {
    driftRisk = 'caution';
  }

  const parts: string[] = [];
  parts.push(`Score ${scoreDelta >= 0 ? '+' : ''}${scoreDelta} (${baseline.overallScore} -> ${current.overallScore})`);
  if (newFindings.length > 0) parts.push(`${newFindings.length} new`);
  if (resolvedFindings.length > 0) parts.push(`${resolvedFindings.length} resolved`);
  if (escalatedFindings.length > 0) parts.push(`${escalatedFindings.length} escalated`);
  if (improvedFindings.length > 0) parts.push(`${improvedFindings.length} improved`);
  if (parts.length === 1) parts.push('no finding drift');

  return {
    baselineAt: baseline.generatedAt,
    currentAt: current.generatedAt,
    baselineScore: baseline.overallScore,
    currentScore: current.overallScore,
    scoreDelta,
    baselineGrade: baseline.grade,
    currentGrade: current.grade,
    gradeChanged,
    driftRisk,
    newFindings,
    resolvedFindings,
    persistingFindings,
    escalatedFindings,
    improvedFindings,
    summary: parts.join(', '),
  };
}

/**
 * Formats a SecurityDriftReport as Markdown for IT change reviews and audit logs.
 */
export function formatSecurityDriftMarkdown(report: SecurityDriftReport): string {
  const sign = report.scoreDelta >= 0 ? '+' : '';
  const lines: string[] = [
    '# Optimizaticus Security Posture Drift Report',
    '',
    `- **Baseline:** ${report.baselineAt} (${report.baselineScore}/100, Grade ${report.baselineGrade})`,
    `- **Current:** ${report.currentAt} (${report.currentScore}/100, Grade ${report.currentGrade})`,
    `- **Score Delta:** ${sign}${report.scoreDelta}`,
    `- **Drift Risk:** ${report.driftRisk.toUpperCase()}`,
    `- **Summary:** ${report.summary}`,
    '',
  ];

  if (report.newFindings.length > 0) {
    lines.push('## New Findings', '');
    for (const f of report.newFindings) {
      lines.push(`- [${f.risk.toUpperCase()}] **${f.category}**: ${f.title} — ${f.detail}`);
    }
    lines.push('');
  }

  if (report.escalatedFindings.length > 0) {
    lines.push('## Escalated Findings', '');
    for (const f of report.escalatedFindings) {
      lines.push(
        `- [${f.previousRisk.toUpperCase()} -> ${f.currentRisk.toUpperCase()}] **${f.category}**: ${f.title} — ${f.detail}`,
      );
    }
    lines.push('');
  }

  if (report.resolvedFindings.length > 0) {
    lines.push('## Resolved Findings', '');
    for (const f of report.resolvedFindings) {
      lines.push(`- [${f.risk.toUpperCase()}] **${f.category}**: ${f.title}`);
    }
    lines.push('');
  }

  if (report.improvedFindings.length > 0) {
    lines.push('## Improved Findings', '');
    for (const f of report.improvedFindings) {
      lines.push(
        `- [${f.previousRisk.toUpperCase()} -> ${f.currentRisk.toUpperCase()}] **${f.category}**: ${f.title}`,
      );
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}
