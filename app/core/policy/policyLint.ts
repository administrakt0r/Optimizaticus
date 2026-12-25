import { TWEAK_CATALOG } from '../catalog/tweaksCatalog';
import type { PolicyProfile, RiskLevel, TweakDefinition } from '../types';

export type PolicyLintCode =
  | 'empty_profile'
  | 'duplicate_entry'
  | 'unknown_tweak'
  | 'platform_mismatch'
  | 'allow_risky_enabled'
  | 'risky_tweak_blocked'
  | 'protected_service';

export interface PolicyLintFinding {
  code: PolicyLintCode;
  risk: RiskLevel;
  target: string;
  message: string;
  remediation: string;
}

export interface PolicyLintReport {
  profileName: string;
  platform: PolicyProfile['platform'];
  valid: boolean;
  overallRisk: RiskLevel;
  riskBreakdown: {
    safe: number;
    caution: number;
    risky: number;
  };
  findings: PolicyLintFinding[];
}

const PROTECTED_SERVICES = new Set([
  'sshd',
  'ssh',
  'dbus',
  'dbus-daemon',
  'systemd-journald',
  'systemd-logind',
  'systemd-udevd',
  'networkmanager',
  'winmgmt',
  'rpcss',
  'eventlog',
  'lsm',
  'dcomlaunch',
  'cryptsvc',
  'windefend',
]);

function findDuplicates(values: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const raw of values) {
    const v = raw.trim();
    if (!v) continue;
    if (seen.has(v)) duplicates.add(v);
    seen.add(v);
  }
  return Array.from(duplicates).sort();
}

/**
 * Validates a PolicyProfile before import, merge, or rollout.
 * Pure, low-resource, cross-platform, and shell:false safe.
 */
export function lintPolicyProfile(
  profile: PolicyProfile,
  catalog: TweakDefinition[] = TWEAK_CATALOG,
): PolicyLintReport {
  const catalogMap = new Map(catalog.map((t) => [t.id, t]));
  const findings: PolicyLintFinding[] = [];

  if (
    profile.enabledTweakIds.length === 0 &&
    profile.disabledStartupNames.length === 0 &&
    profile.disabledServiceNames.length === 0
  ) {
    findings.push({
      code: 'empty_profile',
      risk: 'safe',
      target: profile.name,
      message: 'Policy profile has no enabled tweaks, disabled startups, or disabled services.',
      remediation: 'Add at least one tweak or startup/service directive before rolling out.',
    });
  }

  for (const dup of findDuplicates(profile.enabledTweakIds)) {
    findings.push({
      code: 'duplicate_entry',
      risk: 'safe',
      target: `enabledTweakIds:${dup}`,
      message: `Duplicate tweak ID "${dup}" in enabledTweakIds.`,
      remediation: 'Remove duplicate tweak entries to keep policy diffs deterministic.',
    });
  }
  for (const dup of findDuplicates(profile.disabledStartupNames)) {
    findings.push({
      code: 'duplicate_entry',
      risk: 'safe',
      target: `disabledStartupNames:${dup}`,
      message: `Duplicate startup name "${dup}" in disabledStartupNames.`,
      remediation: 'Remove duplicate startup entries.',
    });
  }
  for (const dup of findDuplicates(profile.disabledServiceNames)) {
    findings.push({
      code: 'duplicate_entry',
      risk: 'safe',
      target: `disabledServiceNames:${dup}`,
      message: `Duplicate service name "${dup}" in disabledServiceNames.`,
      remediation: 'Remove duplicate service entries.',
    });
  }

  if (profile.allowRiskyTweaks) {
    findings.push({
      code: 'allow_risky_enabled',
      risk: 'risky',
      target: 'allowRiskyTweaks',
      message: 'Policy explicitly sets allowRiskyTweaks=true, permitting risky system modifications.',
      remediation: 'Require change-advisory approval and a system snapshot prior to rollout.',
    });
  }

  for (const id of new Set(profile.enabledTweakIds)) {
    const def = catalogMap.get(id);
    if (!def) {
      findings.push({
        code: 'unknown_tweak',
        risk: 'caution',
        target: id,
        message: `Tweak ID "${id}" is not recognized in the current catalog.`,
        remediation: 'Verify the tweak ID spelling or remove deprecated tweak references.',
      });
      continue;
    }

    if (profile.platform !== 'all' && !def.platforms.includes(profile.platform)) {
      findings.push({
        code: 'platform_mismatch',
        risk: 'caution',
        target: id,
        message: `Tweak "${id}" does not support target platform "${profile.platform}" (supports: ${def.platforms.join(', ')}).`,
        remediation: `Change policy platform to match or remove "${id}".`,
      });
    }

    if (def.risk === 'risky' && !profile.allowRiskyTweaks) {
      findings.push({
        code: 'risky_tweak_blocked',
        risk: 'risky',
        target: id,
        message: `RISKY tweak "${id}" (${def.title}) is enabled while allowRiskyTweaks is false.`,
        remediation: 'Remove this risky tweak or explicitly authorize allowRiskyTweaks after review.',
      });
    }
  }

  for (const svc of new Set(profile.disabledServiceNames)) {
    if (PROTECTED_SERVICES.has(svc.toLowerCase())) {
      findings.push({
        code: 'protected_service',
        risk: 'risky',
        target: svc,
        message: `Attempting to disable critical system service "${svc}".`,
        remediation: `Remove "${svc}" from disabledServiceNames to avoid breaking remote access or OS stability.`,
      });
    }
  }

  const riskBreakdown = { safe: 0, caution: 0, risky: 0 };
  for (const f of findings) {
    riskBreakdown[f.risk] += 1;
  }

  const overallRisk: RiskLevel =
    riskBreakdown.risky > 0 ? 'risky' : riskBreakdown.caution > 0 ? 'caution' : 'safe';

  return {
    profileName: profile.name,
    platform: profile.platform,
    valid: riskBreakdown.risky === 0,
    overallRisk,
    riskBreakdown,
    findings,
  };
}

/**
 * Formats a PolicyLintReport as clean Markdown for change reviews and CI gates.
 */
export function formatPolicyLintMarkdown(report: PolicyLintReport): string {
  const lines: string[] = [
    `# Policy Lint Report: ${report.profileName}`,
    '',
    `- **Platform:** ${report.platform}`,
    `- **Valid for Rollout:** ${report.valid ? 'YES' : 'NO'}`,
    `- **Overall Risk:** ${report.overallRisk.toUpperCase()}`,
    `- **Findings:** ${report.riskBreakdown.safe} safe, ${report.riskBreakdown.caution} caution, ${report.riskBreakdown.risky} risky`,
    '',
    '## Findings',
    '',
  ];

  if (report.findings.length === 0) {
    lines.push('No issues detected.');
  } else {
    for (const f of report.findings) {
      lines.push(`- [${f.risk.toUpperCase()}] \`${f.code}\` (${f.target}) — ${f.message} *(Remediation: ${f.remediation})*`);
    }
  }

  return `${lines.join('\n')}\n`;
}
