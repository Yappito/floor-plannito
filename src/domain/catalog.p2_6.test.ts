import { describe, expect, it } from 'vitest';
import { ORIGINAL_CATALOG } from './catalog';

describe('P2.6 MEP catalog items', () => {
  it('includes mep-electrical category items', () => {
    const electrical = ORIGINAL_CATALOG.filter((item) => item.category === 'mep-electrical');
    expect(electrical.length).toBeGreaterThanOrEqual(10);
    expect(electrical[0].id).toMatch(/^mep-/);
  });

  it('includes mep-plumbing category items', () => {
    const plumbing = ORIGINAL_CATALOG.filter((item) => item.category === 'mep-plumbing');
    expect(plumbing.length).toBeGreaterThanOrEqual(5);
    expect(plumbing[0].id).toMatch(/^mep-/);
  });

  it('includes mep-hvac category items', () => {
    const hvac = ORIGINAL_CATALOG.filter((item) => item.category === 'mep-hvac');
    expect(hvac.length).toBeGreaterThanOrEqual(5);
    expect(hvac[0].id).toMatch(/^mep-/);
  });

  it('has unique IDs across all MEP items', () => {
    const mepItems = ORIGINAL_CATALOG.filter((item) => item.category.startsWith('mep-'));
    const ids = mepItems.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has valid primitives for MEP items', () => {
    const mepItems = ORIGINAL_CATALOG.filter((item) => item.category.startsWith('mep-'));
    for (const item of mepItems) {
      expect(['box', 'circle', 'cylinder']).toContain(item.primitive);
    }
  });
});
