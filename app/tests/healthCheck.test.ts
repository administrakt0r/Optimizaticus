import { describe, expect, it } from 'vitest';
import { computeHealthCheck } from '../core/health/healthCheck';
import type { SystemTelemetry } from '../core/types';

const baseTelemetry: SystemTelemetry = {
  platform: 'linux',
  osName: 'Ubuntu',
  osVersion: '24.04',
  hostname: 'test-host',
  arch: 'x64',
  isAdmin: false,
  cpuModel: 'Test CPU',
  cpuCores: 4,
  cpuLoadPercent: 20,
  memTotalBytes: 16 * 1024 ** 3,
  memUsedBytes: 6 * 1024 ** 3,
  diskTotalBytes: 500 * 1024 ** 3,
  diskUsedBytes: 200 * 1024 ** 3,
  uptimeSeconds: 3600,
  isLaptop: false,
  postureScore: 95,
};

describe('healthCheck', () => {
  it('returns grade A and zero issues on a clean system', () => {
    const report = computeHealthCheck({
      telemetry: baseTelemetry,
      pendingSafeTweaksCount: 0,
      reclaimableBytes: 0,
      suspiciousProcessesCount: 0,
      outdatedSoftwareCount: 0,
      driverUpdatesCount: 0,
    });
    expect(report.score).toBe(100);
    expect(report.grade).toBe('A');
    expect(report.issues).toHaveLength(0);
  });

  it('deducts points and emits actionable issues across categories', () => {
    const report = computeHealthCheck({
      telemetry: {
        ...baseTelemetry,
        cpuLoadPercent: 95,
        memUsedBytes: 15 * 1024 ** 3,
        diskUsedBytes: 470 * 1024 ** 3,
      },
      pendingSafeTweaksCount: 3,
      reclaimableBytes: 512 * 1024 * 1024,
      suspiciousProcessesCount: 2,
      outdatedSoftwareCount: 4,
      driverUpdatesCount: 1,
    });
    expect(report.score).toBeLessThan(40);
    expect(report.grade).toBe('D');
    expect(report.issues.some((i) => i.fixAction === 'open_processes')).toBe(true);
    expect(report.issues.some((i) => i.fixAction === 'open_updates')).toBe(true);
    expect(report.issues.some((i) => i.fixAction === 'open_drivers')).toBe(true);
  });
});
