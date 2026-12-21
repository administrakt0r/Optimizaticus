import type { RiskLevel, SystemTelemetry } from '../types';

export interface HealthIssue {
  id: string;
  category: 'performance' | 'security' | 'storage' | 'updates' | 'drivers';
  title: string;
  detail: string;
  risk: RiskLevel;
  deduction: number;
  fixAction: 'apply_safe_tweaks' | 'run_cleanup' | 'open_processes' | 'open_updates' | 'open_drivers' | 'none';
}

export interface HealthCheckInputs {
  telemetry: SystemTelemetry;
  pendingSafeTweaksCount: number;
  reclaimableBytes: number;
  suspiciousProcessesCount: number;
  outdatedSoftwareCount: number;
  driverUpdatesCount: number;
}

export interface HealthCheckReport {
  checkedAtIso: string;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  issues: HealthIssue[];
  summary: string;
}

export function computeHealthCheck(inputs: HealthCheckInputs): HealthCheckReport {
  const issues: HealthIssue[] = [];
  let score = 100;

  const memPct =
    inputs.telemetry.memTotalBytes > 0
      ? (inputs.telemetry.memUsedBytes / inputs.telemetry.memTotalBytes) * 100
      : 0;
  const diskPct =
    inputs.telemetry.diskTotalBytes > 0
      ? (inputs.telemetry.diskUsedBytes / inputs.telemetry.diskTotalBytes) * 100
      : 0;

  if (inputs.suspiciousProcessesCount > 0) {
    const deduction = Math.min(30, inputs.suspiciousProcessesCount * 10);
    score -= deduction;
    issues.push({
      id: 'suspicious_processes',
      category: 'security',
      title: `${inputs.suspiciousProcessesCount} suspicious process(es) flagged`,
      detail: 'Inspect flagged executables and command lines in Process Security Inspector.',
      risk: 'risky',
      deduction,
      fixAction: 'open_processes',
    });
  }

  if (inputs.telemetry.cpuLoadPercent >= 85) {
    score -= 12;
    issues.push({
      id: 'high_cpu',
      category: 'performance',
      title: `High CPU load (${inputs.telemetry.cpuLoadPercent}%)`,
      detail: 'Close resource-heavy background apps or inspect active processes.',
      risk: 'caution',
      deduction: 12,
      fixAction: 'open_processes',
    });
  }

  if (memPct >= 85) {
    score -= 12;
    issues.push({
      id: 'high_memory',
      category: 'performance',
      title: `High memory usage (${Math.round(memPct)}%)`,
      detail: 'Applying safe tweaks and closing idle apps can improve responsiveness.',
      risk: 'caution',
      deduction: 12,
      fixAction: 'apply_safe_tweaks',
    });
  }

  if (diskPct >= 90) {
    score -= 15;
    issues.push({
      id: 'low_disk',
      category: 'storage',
      title: `Primary disk nearly full (${Math.round(diskPct)}% used)`,
      detail: 'Free up temporary files, browser caches, and duplicates.',
      risk: 'caution',
      deduction: 15,
      fixAction: 'run_cleanup',
    });
  }

  if (inputs.pendingSafeTweaksCount > 0) {
    const deduction = Math.min(12, inputs.pendingSafeTweaksCount * 2);
    score -= deduction;
    issues.push({
      id: 'pending_safe_tweaks',
      category: 'performance',
      title: `${inputs.pendingSafeTweaksCount} safe optimization tweak(s) available`,
      detail: 'Low-risk tweaks can be applied automatically with a backup snapshot.',
      risk: 'safe',
      deduction,
      fixAction: 'apply_safe_tweaks',
    });
  }

  if (inputs.reclaimableBytes >= 256 * 1024 * 1024) {
    score -= 8;
    const mb = Math.round(inputs.reclaimableBytes / (1024 * 1024));
    issues.push({
      id: 'reclaimable_cache',
      category: 'storage',
      title: `${mb} MB reclaimable junk & cache files`,
      detail: 'Run Repair & Cleaner to reclaim temporary storage safely.',
      risk: 'safe',
      deduction: 8,
      fixAction: 'run_cleanup',
    });
  }

  if (inputs.outdatedSoftwareCount > 0) {
    const deduction = Math.min(15, inputs.outdatedSoftwareCount * 2);
    score -= deduction;
    issues.push({
      id: 'outdated_software',
      category: 'updates',
      title: `${inputs.outdatedSoftwareCount} software update(s) available`,
      detail: 'Updating apps reduces security weaknesses and stability issues.',
      risk: 'caution',
      deduction,
      fixAction: 'open_updates',
    });
  }

  if (inputs.driverUpdatesCount > 0) {
    const deduction = Math.min(12, inputs.driverUpdatesCount * 4);
    score -= deduction;
    issues.push({
      id: 'driver_updates',
      category: 'drivers',
      title: `${inputs.driverUpdatesCount} driver/hardware item(s) need attention`,
      detail: 'Review Driver Updater for recommended drivers or device warnings.',
      risk: 'caution',
      deduction,
      fixAction: 'open_drivers',
    });
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  const grade: 'A' | 'B' | 'C' | 'D' =
    finalScore >= 90 ? 'A' : finalScore >= 75 ? 'B' : finalScore >= 60 ? 'C' : 'D';

  return {
    checkedAtIso: new Date().toISOString(),
    score: finalScore,
    grade,
    issues,
    summary:
      issues.length === 0
        ? 'Your system passed all health checks with no issues detected.'
        : `Found ${issues.length} item(s) to review for peak performance and security.`,
  };
}
