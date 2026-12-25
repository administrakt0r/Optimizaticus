import { TWEAK_CATALOG } from '../catalog/tweaksCatalog';
import type { PolicyProfile, RiskLevel, TweakDefinition } from '../types';

export type SanitizeActionKind =
  | 'deduplicated'
  | 'removed_unknown_tweak'
  | 'removed_platform_mismatch'
  | 'removed_exceeds_max_risk'
  | 'removed_protected_service'
  | 'downgraded_allow_risky';

export interface SanitizeAction {
  kind: SanitizeActionKind;
  target: string;
  risk: RiskLevel;
  reason: string;
}

export interface SanitizePolicyOptions {
  /** Maximum risk tier permitted in the sanitized profile. Defaults to 'caution'. */
  maxRisk?: RiskLevel;
  /** Remove tweak IDs not present in the catalog. Defaults to true. */
  removeUnknownTweaks?: boolean;
  /** Remove tweaks incompatible with profile.platform. Defaults to true. */
  removePlatformMismatches?: boolean;
  /** Remove critical OS services from disabledServiceNames. Defaults to true. */
  removeProtectedServices?: boolean;
  /** Optional catalog override for deterministic unit testing. */
  catalog?: TweakDefinition[];
  /** Optional timestamp override for deterministic unit testing. */
  exportedAt?: string;
}

export interface PolicySanitizeResult {
  sanitized: PolicyProfile;
  actions: SanitizeAction[];
  removedCount: number;
  overallRisk: RiskLevel;
}

const RISK_ORDER: Record<RiskLevel, number> = {
  safe: 0,
  caution: 1,
  risky: 2,
};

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

function dedupeAndSort(
  values: string[],
  fieldLabel: string,
  actions: SanitizeAction[],
): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const raw of values) {
    const v = raw.trim();
    if (!v) continue;
    if (seen.has(v)) duplicates.add(v);
    seen.add(v);
  }
  for (const dup of Array.from(duplicates).sort()) {
    actions.push({
      kind: 'deduplicated',
      target: `${fieldLabel}:${dup}`,
      risk: 'safe',
      reason: `Removed duplicate entry "${dup}" from ${fieldLabel}.`,
    });
  }
  return Array.from(seen).sort();
}

/**
 * Deterministically normalizes and hardens a PolicyProfile before import or rollout.
 * Pure, low-resource, cross-platform, and shell:false safe.
 */
export function sanitizePolicyProfile(
  profile: PolicyProfile,
  options: SanitizePolicyOptions = {},
): PolicySanitizeResult {
  const maxRisk: RiskLevel = options.maxRisk ?? 'caution';
  const removeUnknownTweaks = options.removeUnknownTweaks ?? true;
  const removePlatformMismatches = options.removePlatformMismatches ?? true;
  const removeProtectedServices = options.removeProtectedServices ?? true;
  const catalog = options.catalog ?? TWEAK_CATALOG;
  const catalogMap = new Map(catalog.map((t) => [t.id, t]));
  const actions: SanitizeAction[] = [];

  const uniqueTweaks = dedupeAndSort(profile.enabledTweakIds, 'enabledTweakIds', actions);
  const uniqueStartups = dedupeAndSort(profile.disabledStartupNames, 'disabledStartupNames', actions);
  const uniqueServices = dedupeAndSort(profile.disabledServiceNames, 'disabledServiceNames', actions);

  const keptTweaks: string[] = [];
  let maxKeptRisk: RiskLevel = 'safe';

  for (const id of uniqueTweaks) {
    const def = catalogMap.get(id);
    if (!def) {
      if (removeUnknownTweaks) {
        actions.push({
          kind: 'removed_unknown_tweak',
          target: id,
          risk: 'caution',
          reason: `Removed unknown tweak ID "${id}" not found in catalog.`,
        });
        continue;
      }
      keptTweaks.push(id);
      if (RISK_ORDER.caution > RISK_ORDER[maxKeptRisk]) maxKeptRisk = 'caution';
      continue;
    }

    if (
      removePlatformMismatches &&
      profile.platform !== 'all' &&
      !def.platforms.includes(profile.platform)
    ) {
      actions.push({
        kind: 'removed_platform_mismatch',
        target: id,
        risk: 'caution',
        reason: `Removed tweak "${id}" incompatible with platform "${profile.platform}".`,
      });
      continue;
    }

    if (RISK_ORDER[def.risk] > RISK_ORDER[maxRisk]) {
      actions.push({
        kind: 'removed_exceeds_max_risk',
        target: id,
        risk: def.risk,
        reason: `Removed ${def.risk.toUpperCase()} tweak "${id}" exceeding maxRisk="${maxRisk}".`,
      });
      continue;
    }

    keptTweaks.push(id);
    if (RISK_ORDER[def.risk] > RISK_ORDER[maxKeptRisk]) {
      maxKeptRisk = def.risk;
    }
  }

  const keptServices: string[] = [];
  for (const svc of uniqueServices) {
    if (removeProtectedServices && PROTECTED_SERVICES.has(svc.toLowerCase())) {
      actions.push({
        kind: 'removed_protected_service',
        target: svc,
        risk: 'risky',
        reason: `Removed critical system service "${svc}" from disabledServiceNames.`,
      });
      continue;
    }
    keptServices.push(svc);
  }

  let allowRiskyTweaks = profile.allowRiskyTweaks;
  if (allowRiskyTweaks && maxRisk !== 'risky') {
    allowRiskyTweaks = false;
    actions.push({
      kind: 'downgraded_allow_risky',
      target: 'allowRiskyTweaks',
      risk: 'risky',
      reason: `Downgraded allowRiskyTweaks to false to enforce maxRisk="${maxRisk}".`,
    });
  }

  const sanitized: PolicyProfile = {
    schemaVersion: 1,
    name: profile.name.trim(),
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    platform: profile.platform,
    enabledTweakIds: keptTweaks,
    disabledStartupNames: uniqueStartups,
    disabledServiceNames: keptServices,
    allowRiskyTweaks,
  };

  const removedCount = actions.filter((a) => a.kind !== 'deduplicated' && a.kind !== 'downgraded_allow_risky').length;

  return {
    sanitized,
    actions,
    removedCount,
    overallRisk: maxKeptRisk,
  };
}

/**
 * Formats a PolicySanitizeResult as clean Markdown for change reviews and audit archives.
 */
export function formatPolicySanitizeMarkdown(result: PolicySanitizeResult): string {
  const lines: string[] = [
    `# Policy Sanitization Report: ${result.sanitized.name}`,
    '',
    `- **Platform:** ${result.sanitized.platform}`,
    `- **Resulting Overall Risk:** ${result.overallRisk.toUpperCase()}`,
    `- **allowRiskyTweaks:** ${result.sanitized.allowRiskyTweaks ? 'true' : 'false'}`,
    `- **Entries Removed:** ${result.removedCount}`,
    `- **Total Actions:** ${result.actions.length}`,
    '',
    '## Sanitization Actions',
    '',
  ];

  if (result.actions.length === 0) {
    lines.push('No changes required; profile was already normalized.');
  } else {
    for (const a of result.actions) {
      lines.push(`- [${a.risk.toUpperCase()}] \`${a.kind}\` (${a.target}) — ${a.reason}`);
    }
  }

  return `${lines.join('\n')}\n`;
}
