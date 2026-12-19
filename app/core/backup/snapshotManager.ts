import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getAppDataDir } from '../audit/auditLog';
import type { PlatformId, SnapshotArtifact, SnapshotRecord } from '../types';

export class SnapshotManager {
  private readonly backupsDir: string;

  constructor(baseDir?: string) {
    this.backupsDir = path.join(getAppDataDir(baseDir), 'backups');
    fs.mkdirSync(this.backupsDir, { recursive: true, mode: 0o700 });
  }

  getBackupsDir(): string {
    return this.backupsDir;
  }

  private computeChecksum(artifacts: SnapshotArtifact[], reason: string, createdAt: string): string {
    return crypto
      .createHash('sha256')
      .update(JSON.stringify({ reason, createdAt, artifacts }), 'utf8')
      .digest('hex');
  }

  createSnapshot(params: {
    reason: string;
    tweakIds: string[];
    artifacts: SnapshotArtifact[];
  }): SnapshotRecord {
    const id = `snap_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const createdAt = new Date().toISOString();
    const platform: PlatformId = process.platform === 'win32' ? 'win32' : 'linux';
    const checksum = this.computeChecksum(params.artifacts, params.reason, createdAt);

    const record: SnapshotRecord = {
      id,
      createdAt,
      platform,
      reason: params.reason,
      tweakIds: params.tweakIds,
      checksum,
      itemCount: params.artifacts.length,
      artifacts: params.artifacts,
    };

    const snapDir = path.join(this.backupsDir, id);
    fs.mkdirSync(snapDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(snapDir, 'manifest.json'), JSON.stringify(record, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    return record;
  }

  listSnapshots(): SnapshotRecord[] {
    if (!fs.existsSync(this.backupsDir)) return [];
    const dirs = fs.readdirSync(this.backupsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    const results: SnapshotRecord[] = [];
    for (const dir of dirs) {
      const manifestPath = path.join(this.backupsDir, dir.name, 'manifest.json');
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as SnapshotRecord;
        results.push(parsed);
      } catch {
        // skip corrupted manifest
      }
    }
    return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getSnapshot(id: string): SnapshotRecord | null {
    if (!/^snap_[a-zA-Z0-9_]+$/.test(id)) return null;
    const manifestPath = path.join(this.backupsDir, id, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return null;
    const record = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as SnapshotRecord;
    const expected = this.computeChecksum(record.artifacts, record.reason, record.createdAt);
    if (expected !== record.checksum) {
      throw new Error(`Snapshot ${id} failed SHA-256 integrity verification`);
    }
    return record;
  }

  markRestored(id: string): void {
    const record = this.getSnapshot(id);
    if (!record) return;
    record.restoredAt = new Date().toISOString();
    const manifestPath = path.join(this.backupsDir, id, 'manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
  }

  deleteSnapshot(id: string): boolean {
    if (!/^snap_[a-zA-Z0-9_]+$/.test(id)) return false;
    const snapDir = path.join(this.backupsDir, id);
    if (!fs.existsSync(snapDir)) return false;
    fs.rmSync(snapDir, { recursive: true, force: true });
    return true;
  }

  /**
   * Returns a lightweight summary of available snapshots for compliance reporting
   * without reading or verifying full artifact payloads.
   */
  getHealthSummary(): { totalSnapshots: number; latestSnapshotId?: string; latestSnapshotAt?: string } {
    const snapshots = this.listSnapshots();
    const latest = snapshots[0];
    return {
      totalSnapshots: snapshots.length,
      latestSnapshotId: latest?.id,
      latestSnapshotAt: latest?.createdAt,
    };
  }
}
