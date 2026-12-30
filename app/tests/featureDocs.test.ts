import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEATURE_DOCS } from '../core/docs/featureDocs';

describe('featureDocs consistency', () => {
  it('ensures every FEATURE_DOCS id has a matching anchor in docs/FEATURES.md', () => {
    const docsMdPath = path.resolve(__dirname, '../../docs/FEATURES.md');
    const md = fs.readFileSync(docsMdPath, 'utf8');
    for (const doc of FEATURE_DOCS) {
      expect(md).toContain(`<a id="${doc.id}"></a>`);
    }
  });

  it('ensures every docId referenced in app/src exists in FEATURE_DOCS', () => {
    const knownIds = new Set(FEATURE_DOCS.map((d) => d.id));
    const srcDir = path.resolve(__dirname, '../src');

    const walk = (dir: string): string[] => {
      const files: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...walk(full));
        else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) files.push(full);
      }
      return files;
    };

    for (const file of walk(srcDir)) {
      const content = fs.readFileSync(file, 'utf8');
      const matches = content.matchAll(/docId="([a-z0-9-]+)"/g);
      for (const m of matches) {
        expect(knownIds.has(m[1]), `Unknown docId "${m[1]}" in ${file}`).toBe(true);
      }
    }
  });
});
