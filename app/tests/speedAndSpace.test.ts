import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { quickCleanCandidates } from '../core/disk/quickClean';
import { FEATURE_DOCS } from '../core/docs/featureDocs';
import { groupMemory } from '../core/health/memoryUsage';
import type { CleanupTarget } from '../core/types';

const target = (id: string, extra: Partial<CleanupTarget>): CleanupTarget => ({
  id, title: id, description: '', path: `/x/${id}`, sizeBytes: 10, risk: 'safe', requiresAdmin: false, ...extra,
});

describe('one-click clean', () => {
  it('offers only safe, unprivileged folders, largest first', () => {
    const picked = quickCleanCandidates([
      target('small', {}),
      target('big', { sizeBytes: 99 }),
      target('trash', { risk: 'caution' }),
      target('apt', { requiresAdmin: true }),
      target('cmd', { commandBacked: true }),
      target('empty', { sizeBytes: 0 }),
    ]);
    expect(picked.map((t) => t.id)).toEqual(['big', 'small']);
  });
});

describe('memory usage', () => {
  it('groups processes by program', () => {
    expect(groupMemory(' 100 chrome\n 300 code\n 250 chrome\n', 2)).toEqual([
      { name: 'chrome', bytes: 350 * 1024, count: 2 },
      { name: 'code', bytes: 300 * 1024, count: 1 },
    ]);
  });
});

describe('documentation', () => {
  it('has a FEATURES.md section for every in-app guide', () => {
    const manual = fs.readFileSync(path.resolve(__dirname, '../../docs/FEATURES.md'), 'utf8');
    expect(FEATURE_DOCS.filter((d) => !manual.includes(`<a id="${d.id}"></a>`)).map((d) => d.id)).toEqual([]);
  });
});
