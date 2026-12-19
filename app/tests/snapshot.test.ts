import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SnapshotManager } from '../core/backup/snapshotManager';

const tempDirs: string[] = [];

afterEach(() => {
  for (const d of tempDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('SnapshotManager backup & integrity', () => {
  it('creates checksummed snapshot, lists it, and detects manifest tampering', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-snap-'));
    tempDirs.push(tmp);

    const mgr = new SnapshotManager(tmp);
    const created = mgr.createSnapshot({
      reason: 'Unit test pre-change backup',
      tweakIds: ['linux.fstrim_timer'],
      artifacts: [{ kind: 'tweak_state', key: 'linux.fstrim_timer', previousValue: 'disabled' }],
    });

    const list = mgr.listSnapshots();
    expect(list.length).toBe(1);
    expect(list[0].id).toBe(created.id);

    const loaded = mgr.getSnapshot(created.id);
    expect(loaded?.checksum).toBe(created.checksum);

    mgr.markRestored(created.id);
    expect(mgr.getSnapshot(created.id)?.restoredAt).toBeTruthy();

    // Tamper manifest
    const manifestPath = path.join(mgr.getBackupsDir(), created.id, 'manifest.json');
    const modified = fs.readFileSync(manifestPath, 'utf8').replace('disabled', 'tampered');
    fs.writeFileSync(manifestPath, modified, 'utf8');
    expect(() => mgr.getSnapshot(created.id)).toThrow(/integrity verification/i);
  });

  it('returns an accurate health summary for empty and populated snapshot stores', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-snap-health-'));
    tempDirs.push(tmp);

    const mgr = new SnapshotManager(tmp);
    expect(mgr.getHealthSummary()).toEqual({
      totalSnapshots: 0,
      latestSnapshotId: undefined,
      latestSnapshotAt: undefined,
    });

    const snap = mgr.createSnapshot({
      reason: 'Baseline',
      tweakIds: ['linux.fstrim_timer'],
      artifacts: [],
    });
    const summary = mgr.getHealthSummary();
    expect(summary.totalSnapshots).toBe(1);
    expect(summary.latestSnapshotId).toBe(snap.id);
    expect(summary.latestSnapshotAt).toBe(snap.createdAt);
  });
});
