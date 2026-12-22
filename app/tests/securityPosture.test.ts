import { describe, expect, it } from 'vitest';
import { auditHostsContent } from '../core/security/hostsAudit';
import { buildNetworkAuditReport, classifyListeningPort } from '../core/security/networkAudit';
import {
  buildSecurityPostureReport,
  formatSecurityPostureMarkdown,
} from '../core/security/securityPosture';
import type { ProcessInspectionItem } from '../core/security/processInspector';

describe('securityPosture', () => {
  it('returns grade A and score 100 when all audited subsystems are clean', () => {
    const hosts = auditHostsContent('127.0.0.1 localhost\n::1 ip6-localhost\n');
    const network = buildNetworkAuditReport(
      [classifyListeningPort({ protocol: 'tcp', localAddress: '127.0.0.1', port: 5432 })],
      'linux',
    );
    const processes: ProcessInspectionItem[] = [
      {
        pid: 1200,
        ppid: 1,
        name: 'node',
        user: 'alice',
        cpuPercent: 1.2,
        memoryMb: 64,
        exePath: '/usr/bin/node',
        commandLine: 'node server.js',
        risk: 'safe',
        score: 0,
        flags: [],
        protected: false,
      },
    ];

    const report = buildSecurityPostureReport({ hosts, network, processes });
    expect(report.overallScore).toBe(100);
    expect(report.grade).toBe('A');
    expect(report.overallRisk).toBe('safe');
    expect(report.summary.totalFindings).toBe(0);
    expect(report.summary.safeChecks).toBe(3);
  });

  it('aggregates risky and caution findings across hosts, network, and processes', () => {
    const hosts = auditHostsContent('127.0.0.1 windowsupdate.com\n127.0.0.1 app.local\n127.0.0.1 app.local\n');
    const network = buildNetworkAuditReport(
      [
        classifyListeningPort({ protocol: 'tcp', localAddress: '0.0.0.0', port: 6379, processName: 'redis-server' }),
        classifyListeningPort({ protocol: 'tcp', localAddress: '0.0.0.0', port: 22, processName: 'sshd' }),
      ],
      'linux',
    );
    const processes: ProcessInspectionItem[] = [
      {
        pid: 4444,
        ppid: 1,
        name: 'xmrig',
        user: 'nobody',
        cpuPercent: 95,
        memoryMb: 512,
        exePath: '/tmp/xmrig',
        commandLine: '/tmp/xmrig --url stratum+tcp://pool',
        risk: 'risky',
        score: 95,
        flags: ['Executable launched from temporary/staging directory', 'Possible cryptominer signature'],
        protected: false,
      },
    ];

    const report = buildSecurityPostureReport({ hosts, network, processes, generatedAt: '2026-12-22T00:00:00.000Z' });
    expect(report.overallRisk).toBe('risky');
    expect(report.summary.riskyCount).toBe(3);
    expect(report.summary.cautionCount).toBe(2);
    expect(report.findings[0].risk).toBe('risky');

    const md = formatSecurityPostureMarkdown(report);
    expect(md).toContain('# Optimizaticus Security Posture Report');
    expect(md).toContain('[RISKY]');
    expect(md).toContain('redis-server');
    expect(md).toContain('xmrig');
  });

  it('handles hosts read errors as a caution finding', () => {
    const hosts = {
      hostsPath: '/etc/hosts',
      totalEntries: 0,
      riskyCount: 0,
      cautionCount: 0,
      safeCount: 0,
      duplicateHostnames: [],
      overallRisk: 'safe' as const,
      entries: [],
      readError: 'EACCES: permission denied',
    };

    const report = buildSecurityPostureReport({ hosts });
    expect(report.overallRisk).toBe('caution');
    expect(report.overallScore).toBe(95);
    expect(report.summary.byCategory.hosts.caution).toBe(1);
  });
});
