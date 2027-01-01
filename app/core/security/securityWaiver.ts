import type { RiskLevel } from '../types';
import type { SecurityFinding, SecurityPostureReport } from './securityPosture';

export interface SecurityWaiver {
  findingId: string;
  reason: string;
  owner: string;
  expiresAt: string;
  ticketRef?: string;
}

export interface WaivedFinding {
  finding: SecurityFinding;
  waiver: SecurityWaiver;
}

export interface BlockedWaiver {
  finding: SecurityFinding;
  waiver: SecurityWaiver;
  reason: string;
}

export interface SecurityWaiverEvaluation {
  evaluatedAt: string;
  originalScore: number;
  originalGrade: SecurityPostureReport['grade'];
  effectiveScore: number;
  effectiveGrade: SecurityPostureReport['grade'];
  effectiveRisk: RiskLevel;
  activeFindings: SecurityFinding[];
  waivedFindings: WaivedFinding[];
  expiredWaivers: SecurityWaiver[];
  blockedWaivers: BlockedWaiver[];
  summary: string;
}

export interface EvaluateWaiversOptions {
  now?: string;
  allowRiskyWaivers?: boolean;
}

function scoreToGrade(score: number): SecurityPostureReport['grade'] {
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function computeScore(findings: SecurityFinding[]): number {
  let riskyCount = 0;
  let cautionCount = 0;
  for (const f of findings) {
    if (f.risk === 'risky') riskyCount += 1;
    else if (f.risk === 'caution') cautionCount += 1;
  }
  const penalty = Math.min(100, riskyCount * 20 + cautionCount * 5);
  return Math.max(0, 100 - penalty);
}

const RISK_RANK: Record<RiskLevel, number> = {
  risky: 0,
  caution: 1,
  safe: 2,
};

function dedupeFindingsByHighestRisk(findings: SecurityFinding[]): SecurityFinding[] {
  const byId = new Map<string, SecurityFinding>();
  for (const finding of findings) {
    const existing = byId.get(finding.id);
    if (!existing || RISK_RANK[finding.risk] < RISK_RANK[existing.risk]) {
      byId.set(finding.id, finding);
    }
  }
  return Array.from(byId.values());
}

/**
 * Evaluates a SecurityPostureReport against expiring finding waivers.
 * Pure, low-resource, cross-platform, and shell:false safe.
 *
 * Safety defaults:
 * - Expired waivers never suppress findings and are surfaced in `expiredWaivers`.
 * - Waivers for `risky` findings are blocked unless `allowRiskyWaivers` is explicitly true.
 * - Waivers with missing owner/reason or invalid expiration dates are treated as expired/invalid.
 * - Duplicate finding IDs are deduplicated by keeping the highest-risk entry.
 */
export function evaluateSecurityWaivers(
  report: SecurityPostureReport,
  waivers: SecurityWaiver[],
  options: EvaluateWaiversOptions = {},
): SecurityWaiverEvaluation {
  const evaluatedAt = options.now ?? new Date().toISOString();
  const nowMs = Date.parse(evaluatedAt);
  const allowRisky = options.allowRiskyWaivers === true;

  const activeWaiverById = new Map<string, SecurityWaiver>();
  const expiredWaivers: SecurityWaiver[] = [];

  for (const waiver of waivers) {
    const expiresMs = Date.parse(waiver.expiresAt);
    const hasMetadata = Boolean(waiver.owner?.trim() && waiver.reason?.trim() && waiver.findingId?.trim());
    if (!hasMetadata || Number.isNaN(expiresMs) || expiresMs <= nowMs) {
      expiredWaivers.push(waiver);
      continue;
    }

    const existing = activeWaiverById.get(waiver.findingId);
    if (!existing || Date.parse(existing.expiresAt) < expiresMs) {
      activeWaiverById.set(waiver.findingId, waiver);
    }
  }

  const activeFindings: SecurityFinding[] = [];
  const waivedFindings: WaivedFinding[] = [];
  const blockedWaivers: BlockedWaiver[] = [];
  const uniqueFindings = dedupeFindingsByHighestRisk(report.findings);

  for (const finding of uniqueFindings) {
    const waiver = activeWaiverById.get(finding.id);
    if (!waiver) {
      activeFindings.push(finding);
      continue;
    }

    if (finding.risk === 'risky' && !allowRisky) {
      activeFindings.push(finding);
      blockedWaivers.push({
        finding,
        waiver,
        reason: 'Risky findings cannot be waived unless allowRiskyWaivers is explicitly enabled.',
      });
      continue;
    }

    waivedFindings.push({ finding, waiver });
  }

  const effectiveScore = computeScore(activeFindings);
  const effectiveRisk: RiskLevel = activeFindings.some((f) => f.risk === 'risky')
    ? 'risky'
    : activeFindings.some((f) => f.risk === 'caution')
      ? 'caution'
      : 'safe';

  const parts: string[] = [
    `Effective score ${effectiveScore}/100 (from ${report.overallScore}/100)`,
    `${activeFindings.length} active`,
  ];
  if (waivedFindings.length > 0) parts.push(`${waivedFindings.length} waived`);
  if (expiredWaivers.length > 0) parts.push(`${expiredWaivers.length} expired`);
  if (blockedWaivers.length > 0) parts.push(`${blockedWaivers.length} blocked`);

  return {
    evaluatedAt,
    originalScore: report.overallScore,
    originalGrade: report.grade,
    effectiveScore,
    effectiveGrade: scoreToGrade(effectiveScore),
    effectiveRisk,
    activeFindings,
    waivedFindings,
    expiredWaivers,
    blockedWaivers,
    summary: parts.join(', '),
  };
}

/**
 * Formats a SecurityWaiverEvaluation as Markdown for IT governance and audit reviews.
 */
export function formatSecurityWaiverMarkdown(evaluation: SecurityWaiverEvaluation): string {
  const lines: string[] = [
    '# Optimizaticus Security Waiver Evaluation',
    '',
    `- **Evaluated:** ${evaluation.evaluatedAt}`,
    `- **Original Posture:** ${evaluation.originalScore}/100 (Grade ${evaluation.originalGrade})`,
    `- **Effective Posture:** ${evaluation.effectiveScore}/100 (Grade ${evaluation.effectiveGrade}, ${evaluation.effectiveRisk.toUpperCase()})`,
    `- **Summary:** ${evaluation.summary}`,
    '',
  ];

  if (evaluation.waivedFindings.length > 0) {
    lines.push('## Active Waivers', '');
    for (const { finding, waiver } of evaluation.waivedFindings) {
      const ticket = waiver.ticketRef ? ` [${waiver.ticketRef}]` : '';
      lines.push(
        `- [${finding.risk.toUpperCase()}] \`${finding.id}\` — ${finding.title} (owner: ${waiver.owner}, expires: ${waiver.expiresAt}${ticket}): ${waiver.reason}`,
      );
    }
    lines.push('');
  }

  if (evaluation.blockedWaivers.length > 0) {
    lines.push('## Blocked Waivers', '');
    for (const { finding, reason } of evaluation.blockedWaivers) {
      lines.push(`- [${finding.risk.toUpperCase()}] \`${finding.id}\` — ${reason}`);
    }
    lines.push('');
  }

  if (evaluation.expiredWaivers.length > 0) {
    lines.push('## Expired or Invalid Waivers', '');
    for (const waiver of evaluation.expiredWaivers) {
      lines.push(`- \`${waiver.findingId || 'unknown'}\` (owner: ${waiver.owner || 'missing'}, expires: ${waiver.expiresAt || 'invalid'})`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}
