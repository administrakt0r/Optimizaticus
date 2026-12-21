import { describe, expect, it } from 'vitest';
import {
  buildNetworkAuditReport,
  classifyListeningPort,
  parseLinuxSsOutput,
  parseWin32NetstatOutput,
} from '../core/security/networkAudit';

describe('networkAudit', () => {
  it('classifies loopback ports as safe and exposed high-risk ports as risky', () => {
    const local = classifyListeningPort({
      protocol: 'tcp',
      localAddress: '127.0.0.1',
      port: 6379,
      processName: 'redis-server',
    });
    expect(local.risk).toBe('safe');
    expect(local.exposedAllInterfaces).toBe(false);

    const exposed = classifyListeningPort({
      protocol: 'tcp',
      localAddress: '0.0.0.0',
      port: 6379,
      processName: 'redis-server',
    });
    expect(exposed.risk).toBe('risky');
    expect(exposed.exposedAllInterfaces).toBe(true);
    expect(exposed.reason).toContain('Redis');
  });

  it('parses Linux ss output and extracts process name and PID', () => {
    const sample = [
      'Netid State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process',
      'tcp   LISTEN 0      128    0.0.0.0:22         0.0.0.0:*         users:(("sshd",pid=901,fd=3))',
      'tcp   LISTEN 0      511    127.0.0.1:8080     0.0.0.0:*         users:(("node",pid=1234,fd=19))',
      'udp   UNCONN 0      0      0.0.0.0:5353       0.0.0.0:*',
    ].join('\n');

    const ports = parseLinuxSsOutput(sample);
    expect(ports).toHaveLength(3);
    expect(ports[0].port).toBe(22);
    expect(ports[0].processName).toBe('sshd');
    expect(ports[0].pid).toBe(901);
    expect(ports[0].risk).toBe('caution');
    expect(ports[1].port).toBe(8080);
    expect(ports[1].risk).toBe('safe');
    expect(ports[2].protocol).toBe('udp');
    expect(ports[2].port).toBe(5353);
  });

  it('parses Windows netstat -ano output and builds summary report', () => {
    const sample = [
      '  TCP    0.0.0.0:3389           0.0.0.0:0              LISTENING       1100',
      '  TCP    127.0.0.1:5000         0.0.0.0:0              LISTENING       2200',
      '  UDP    0.0.0.0:5353           *:*                                    3300',
    ].join('\n');

    const ports = parseWin32NetstatOutput(sample);
    const report = buildNetworkAuditReport(ports, 'win32');
    expect(report.totalListening).toBe(3);
    expect(report.riskyCount).toBe(1);
    expect(report.cautionCount).toBe(1);
    expect(report.safeCount).toBe(1);
    expect(report.exposureScore).toBe(30);
    expect(report.ports[0].port).toBe(3389);
  });
});
