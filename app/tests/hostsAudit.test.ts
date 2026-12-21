import { describe, expect, it } from 'vitest';
import { auditHostsContent, getHostsFilePath } from '../core/security/hostsAudit';

describe('hostsAudit', () => {
  it('returns standard platform hosts path', () => {
    expect(getHostsFilePath('linux')).toBe('/etc/hosts');
    expect(getHostsFilePath('win32').toLowerCase()).toContain('drivers\\etc\\hosts');
  });

  it('marks standard loopback entries as safe', () => {
    const sample = [
      '# Comment line',
      '127.0.0.1 localhost',
      '::1 ip6-localhost ip6-loopback',
      '127.0.1.1 my-workstation',
    ].join('\n');

    const report = auditHostsContent(sample, '/etc/hosts');
    expect(report.totalEntries).toBe(3);
    expect(report.safeCount).toBe(3);
    expect(report.riskyCount).toBe(0);
    expect(report.cautionCount).toBe(0);
    expect(report.overallRisk).toBe('safe');
    expect(report.duplicateHostnames).toEqual([]);
  });

  it('flags critical security domain hijacks and localhost redirects as risky', () => {
    const sample = [
      '0.0.0.0 windowsupdate.com',
      '203.0.113.10 www.google.com',
      '198.51.100.7 localhost',
      '127.0.0.1 dev.local',
      '192.168.1.50 dev.local',
    ].join('\n');

    const report = auditHostsContent(sample, '/etc/hosts');
    expect(report.riskyCount).toBe(3);
    expect(report.overallRisk).toBe('risky');
    expect(report.duplicateHostnames).toEqual(['dev.local']);
    expect(report.entries[0].flags.some((f) => f.includes('windowsupdate.com'))).toBe(true);
    expect(report.entries[1].flags.some((f) => f.includes('external IP'))).toBe(true);
    expect(report.entries[2].flags.some((f) => f.includes('non-loopback'))).toBe(true);
  });

  it('flags non-critical public IP mappings as caution', () => {
    const sample = '93.184.216.34 custom-app.internal';
    const report = auditHostsContent(sample, '/etc/hosts');
    expect(report.cautionCount).toBe(1);
    expect(report.overallRisk).toBe('caution');
  });
});
