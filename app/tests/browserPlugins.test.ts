import { describe, expect, it } from 'vitest';
import {
  removeUserExtensionOrMenuPath,
  scoreExtensionRisk,
} from '../core/browser/browserPlugins';

describe('browserPlugins', () => {
  it('classifies broad or dangerous extension permissions as caution', () => {
    expect(scoreExtensionRisk(['storage', 'activeTab'])).toBe('safe');
    expect(scoreExtensionRisk(['<all_urls>'])).toBe('caution');
    expect(scoreExtensionRisk(['webRequestBlocking'])).toBe('caution');
    expect(scoreExtensionRisk(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'])).toBe('caution');
  });

  it('blocks unsafe paths through pathGuard when removing entries', () => {
    const res = removeUserExtensionOrMenuPath('/etc/passwd');
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/pathGuard/i);
  });
});
