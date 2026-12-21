import { describe, expect, it } from 'vitest';
import {
  deleteSystemRestorePoint,
  parseSnapperList,
  parseTimeshiftList,
  parseWindowsRestorePointsJson,
} from '../core/backup/systemRestore';

describe('systemRestore', () => {
  it('parses Windows restore points JSON', () => {
    const json = JSON.stringify([
      {
        SequenceNumber: 42,
        Description: 'Windows Update',
        CreationTime: '20261220120000.000000-000',
        RestorePointType: 0,
      },
    ]);
    const points = parseWindowsRestorePointsJson(json);
    expect(points).toHaveLength(1);
    expect(points[0].id).toBe('42');
    expect(points[0].provider).toBe('windows_vss');
  });

  it('parses Timeshift and Snapper snapshot listings', () => {
    const ts = [
      'Num     Name                 Tags  Description',
      '0    >  2026-12-20_18-00-00  O     Before upgrade',
    ].join('\n');
    const tsPoints = parseTimeshiftList(ts);
    expect(tsPoints).toHaveLength(1);
    expect(tsPoints[0].id).toBe('2026-12-20_18-00-00');
    expect(tsPoints[0].description).toBe('Before upgrade');

    const snapper = [
      ' # | Type   | Pre # | Date                     | User | Cleanup | Description',
      ' 0 | single |       |                          | root |         | current',
      '12 | single |       | Sun Dec 20 18:00:00 2026 | root | number  | Pre-Optimizaticus',
    ].join('\n');
    const snPoints = parseSnapperList(snapper);
    expect(snPoints).toHaveLength(1);
    expect(snPoints[0].id).toBe('12');
    expect(snPoints[0].description).toBe('Pre-Optimizaticus');
  });

  it('rejects unsafe restore point IDs', async () => {
    const res = await deleteSystemRestorePoint('bad;id', 'timeshift', 'linux');
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/invalid/i);
  });
});
