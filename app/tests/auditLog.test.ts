import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AuditLogger } from '../core/audit/auditLog';

const tempDirs: string[] = [];

afterEach(() => {
  for (const d of tempDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('AuditLogger hash-chain integrity', () => {
  it('creates valid chained entries and detects tampering', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-audit-'));
    tempDirs.push(tmp);

    const logger = new AuditLogger(tmp);
    logger.append({ action: 'tweaks.dry_run', target: 'linux.fstrim_timer', risk: 'info', status: 'dry_run', details: 'Preview' });
    logger.append({ action: 'tweaks.apply', target: 'linux.fstrim_timer', risk: 'safe', status: 'success', details: 'Applied' });

    const validRes = logger.verifyIntegrity();
    expect(validRes.valid).toBe(true);
    expect(validRes.totalEntries).toBe(2);

    // Tamper with line 1
    const logPath = logger.getLogPath();
    const lines = fs.readFileSync(logPath, 'utf8').trim().split('\n');
    lines[0] = lines[0].replace('Preview', 'Tampered');
    fs.writeFileSync(logPath, `${lines.join('\n')}\n`, 'utf8');

    const tamperedRes = logger.verifyIntegrity();
    expect(tamperedRes.valid).toBe(false);
    expect(tamperedRes.brokenAtSeq).toBe(1);
  });
});
