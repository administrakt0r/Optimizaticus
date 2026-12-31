import type { RiskLevel } from '../types';
import type { SecurityFinding, SecurityPostureReport } from './securityPosture';

export type TrendDirection = 'improving' | 'stable' | 'degrading';

export interface RecurringFindingSummary {
  id: string;
  category: SecurityFinding['category'];
  title: string;
  risk: RiskLevel;
  occurrences: number;
  ratio: number;
  activeInLatest: boolean;
}

export interface SecurityTrendReport {
  snapshotCount: number;
  firstAt: string;
  latestAt: string;
  firstScore: number;
  latestScore: number;
  minScore: number;
  maxScore: number;
  averageScore: number;
  netDelta: number;
  direction: TrendDirection;
  trendRisk: RiskLevel;
  recurringFindings: RecurringFindingSummary[];
  persistentRegressions: SecurityFinding[];
  summary: string;
}

const RISK_ORDER: Record<RiskLevel, number> = {
  risky: 0,
  caution: 1,
  safe: 2,
};

/**
 * Analyzes an ordered series of SecurityPostureReport snapshots to identify
 * score trajectory, recurring findings, and persistent regressions.
 * Pure, low-resource, cross-platform, and shell:false safe.
 */
export function analyzeSecurityTrend(reports: SecurityPostureReport[]): SecurityTrendReport {
  if (reports.length === 0) {
    throw new Error('At least one SecurityPostureReport is required to analyze a trend.');
  }

  const ordered = [...reports].sort((a, b) => a.generatedAt.localeCompare(b.generatedAt));
  const first = ordered[0];
  const latest = ordered[ordered.length - 1];

  const scores = ordered.map((r) => r.overallScore);
  const minScore = Math.min(...scores);
  const maxScore = Math.max(...scores);
  const averageScore = Math.round((scores.reduce((sum, s) => sum + s, 0) / scores.length) * 10) / 10;
  const netDelta = latest.overallScore - first.overallScore;

  let direction: TrendDirection = 'stable';
  if (netDelta >= 5) {
    direction = 'improving';
  } else if (netDelta <= -5) {
    direction = 'degrading';
  }

  const latestIds = new Set(latest.findings.map((f) => f.id));
  const firstIds = new Set(first.findings.map((f) => f.id));

  const counts = new Map<string, { finding: SecurityFinding; occurrences: number }>();
  for (const report of ordered) {
    const seenInSnapshot = new Set<string>();
    for (const f of report.findings) {
      if (seenInSnapshot.has(f.id)) continue;
      seenInSnapshot.add(f.id);
      const existing = counts.get(f.id);
      if (existing) {
        existing.occurrences += 1;
        if (RISK_ORDER[f.risk] < RISK_ORDER[existing.finding.risk]) {
          existing.finding = f;
        }
      } else {
        counts.set(f.id, { finding: f, occurrences: 1 });
      }
    }
  }

  const recurringFindings: RecurringFindingSummary[] = [];
  for (const { finding, occurrences } of counts.values()) {
    if (occurrences < 2) continue;
    recurringFindings.push({
      id: finding.id,
      category: finding.category,
      title: finding.title,
      risk: finding.risk,
      occurrences,
      ratio: Math.round((occurrences / ordered.length) * 100) / 100,
      activeInLatest: latestIds.has(finding.id),
    });
  }

  recurringFindings.sort(
    (a, b) =>
      b.occurrences - a.occurrences ||
      RISK_ORDER[a.risk] - RISK_ORDER[b.risk] ||
      a.title.localeCompare(b.title),
  );

  const persistentRegressions =
    ordered.length >= 2
      ? latest.findings.filter((f) => f.risk !== 'safe' && !firstIds.has(f.id))
      : [];

  let trendRisk: RiskLevel = 'safe';
  if (
    latest.overallRisk === 'risky' ||
    netDelta <= -15 ||
    persistentRegressions.some((f) => f.risk === 'risky')
  ) {
    trendRisk = 'risky';
  } else if (
    direction === 'degrading' ||
    latest.overallRisk === 'caution' ||
    persistentRegressions.length > 0
  ) {
    trendRisk = 'caution';
  }

  const sign = netDelta >= 0 ? '+' : '';
  const summaryParts = [
    `${ordered.length} snapshot${ordered.length === 1 ? '' : 's'}`,
    `${direction} (${first.overallScore} -> ${latest.overallScore}, ${sign}${netDelta})`,
    `avg ${averageScore}/100`,
  ];
  if (recurringFindings.length > 0) {
    summaryParts.push(`${recurringFindings.length} recurring`);
  }
  if (persistentRegressions.length > 0) {
    summaryParts.push(`${persistentRegressions.length} new regression${persistentRegressions.length === 1 ? '' : 's'}`);
  }

  return {
    snapshotCount: ordered.length,
    firstAt: first.generatedAt,
    latestAt: latest.generatedAt,
    firstScore: first.overallScore,
    latestScore: latest.overallScore,
    minScore,
    maxScore,
    averageScore,
    netDelta,
    direction,
    trendRisk,
    recurringFindings,
    persistentRegressions,
    summary: summaryParts.join(', '),
  };
}

/**
 * Formats a SecurityTrendReport as Markdown for executive reviews and IT audits.
 */
export function formatSecurityTrendMarkdown(report: SecurityTrendReport): string {
  const sign = report.netDelta >= 0 ? '+' : '';
  const lines: string[] = [
    '# Optimizaticus Security Posture Trend Report',
    '',
    `- **Window:** ${report.firstAt} -> ${report.latestAt} (${report.snapshotCount} snapshots)`,
    `- **Direction:** ${report.direction.toUpperCase()} (${report.firstScore} -> ${report.latestScore}, ${sign}${report.netDelta})`,
    `- **Score Range:** min ${report.minScore}, avg ${report.averageScore}, max ${report.maxScore}`,
    `- **Trend Risk:** ${report.trendRisk.toUpperCase()}`,
    `- **Summary:** ${report.summary}`,
    '',
  ];

  if (report.recurringFindings.length > 0) {
    lines.push('## Recurring Findings', '');
    for (const f of report.recurringFindings) {
      const status = f.activeInLatest ? 'ACTIVE' : 'resolved';
      lines.push(
        `- [${f.risk.toUpperCase()}] **${f.category}**: ${f.title} — ${f.occurrences}/${report.snapshotCount} snapshots (${status})`,
      );
    }
    lines.push('');
  }

  if (report.persistentRegressions.length > 0) {
    lines.push('## New Regressions Active in Latest Snapshot', '');
    for (const f of report.persistentRegressions) {
      lines.push(`- [${f.risk.toUpperCase()}] **${f.category}**: ${f.title} — ${f.detail}`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}
