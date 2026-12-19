import { describe, expect, it } from 'vitest';
import { PRESET_DEFINITIONS } from '../core/catalog/presets';
import { TWEAK_CATALOG } from '../core/catalog/tweaksCatalog';

describe('Tweak catalog & presets integrity', () => {
  it('ensures unique IDs and non-empty documentation for every tweak', () => {
    const ids = new Set<string>();
    for (const t of TWEAK_CATALOG) {
      expect(ids.has(t.id)).toBe(false);
      ids.add(t.id);
      expect(t.title.length).toBeGreaterThan(5);
      expect(t.technicalDetails.length).toBeGreaterThan(5);
      expect(t.sideEffects.length).toBeGreaterThan(5);
      expect(t.mitigation.length).toBeGreaterThan(5);
      expect(t.platforms.length).toBeGreaterThan(0);
    }
  });

  it('ensures risky tweaks are never included in default safe presets', () => {
    const risky = TWEAK_CATALOG.filter((t) => t.risk === 'risky');
    expect(risky.length).toBeGreaterThan(0);
    for (const r of risky) {
      expect(r.presets).not.toContain('recommended');
      expect(r.presets).not.toContain('minimal');
    }
  });

  it('defines presets with valid audience and descriptions', () => {
    expect(PRESET_DEFINITIONS.length).toBeGreaterThanOrEqual(4);
    for (const p of PRESET_DEFINITIONS) {
      expect(p.name.length).toBeGreaterThan(3);
      expect(p.description.length).toBeGreaterThan(10);
    }
  });
});
