import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AuditEntry, PlatformId, RiskLevel } from '../types';

const GENESIS_HASH = '0'.repeat(64);

export function getAppDataDir(customBaseDir?: string): string {
  if (customBaseDir) return customBaseDir;
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'Optimizaticus');
  }
  const xdgData = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(xdgData, 'optimizaticus');
}

function computeEntryHash(entryWithoutHash: Omit<AuditEntry, 'entryHash'>): string {
  const canonical = JSON.stringify({
    seq: entryWithoutHash.seq,
    timestamp: entryWithoutHash.timestamp,
    user: entryWithoutHash.user,
    platform: entryWithoutHash.platform,
    action: entryWithoutHash.action,
    target: entryWithoutHash.target,
    risk: entryWithoutHash.risk,
    snapshotId: entryWithoutHash.snapshotId ?? null,
    status: entryWithoutHash.status,
    details: entryWithoutHash.details,
    prevHash: entryWithoutHash.prevHash,
  });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export class AuditLogger {
  private readonly logPath: string;

  constructor(baseDir?: string) {
    const dir = path.join(getAppDataDir(baseDir), 'logs');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.logPath = path.join(dir, 'audit.jsonl');
  }

  getLogPath(): string {
    return this.logPath;
  }

  readAll(): AuditEntry[] {
    if (!fs.existsSync(this.logPath)) return [];
    const raw = fs.readFileSync(this.logPath, 'utf8');
    const entries: AuditEntry[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        entries.push(JSON.parse(trimmed) as AuditEntry);
      } catch {
        // Preserve parse failure visibility by returning partial entries; verifyIntegrity catches tampering
      }
    }
    return entries;
  }

  append(params: {
    action: string;
    target: string;
    risk: RiskLevel | 'info';
    status: AuditEntry['status'];
    details: string;
    snapshotId?: string;
  }): AuditEntry {
    const existing = this.readAll();
    const last = existing[existing.length - 1];
    const seq = last ? last.seq + 1 : 1;
    const prevHash = last ? last.entryHash : GENESIS_HASH;
    const platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux';

    let username = 'unknown';
    try {
      username = os.userInfo().username;
    } catch {
      username = process.env.USER || process.env.USERNAME || 'unknown';
    }

    const base: Omit<AuditEntry, 'entryHash'> = {
      seq,
      timestamp: new Date().toISOString(),
      user: username,
      platform,
      action: params.action,
      target: params.target,
      risk: params.risk,
      snapshotId: params.snapshotId,
      status: params.status,
      details: params.details,
      prevHash,
    };

    const entry: AuditEntry = {
      ...base,
      entryHash: computeEntryHash(base),
    };

    fs.appendFileSync(this.logPath, `${JSON.stringify(entry)}\n`, { encoding: 'utf8', mode: 0o600 });
    return entry;
  }

  verifyIntegrity(): { valid: boolean; totalEntries: number; brokenAtSeq?: number; reason?: string } {
    if (!fs.existsSync(this.logPath)) {
      return { valid: true, totalEntries: 0 };
    }

    const lines = fs
      .readFileSync(this.logPath, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    let expectedPrev = GENESIS_HASH;
    let expectedSeq = 1;

    for (const line of lines) {
      let entry: AuditEntry;
      try {
        entry = JSON.parse(line) as AuditEntry;
      } catch {
        return { valid: false, totalEntries: lines.length, brokenAtSeq: expectedSeq, reason: 'Malformed JSONL record' };
      }

      if (entry.seq !== expectedSeq) {
        return {
          valid: false,
          totalEntries: lines.length,
          brokenAtSeq: expectedSeq,
          reason: `Sequence mismatch: expected ${expectedSeq}, got ${entry.seq}`,
        };
      }

      if (entry.prevHash !== expectedPrev) {
        return {
          valid: false,
          totalEntries: lines.length,
          brokenAtSeq: entry.seq,
          reason: 'Previous hash link broken (record deleted or reordered)',
        };
      }

      const { entryHash, ...rest } = entry;
      const computed = computeEntryHash(rest);
      if (computed !== entryHash) {
        return {
          valid: false,
          totalEntries: lines.length,
          brokenAtSeq: entry.seq,
          reason: 'Entry SHA-256 mismatch (record modified)',
        };
      }

      expectedPrev = entryHash;
      expectedSeq += 1;
    }

    return { valid: true, totalEntries: lines.length };
  }
}
