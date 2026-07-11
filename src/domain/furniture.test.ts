import { describe, expect, it } from 'vitest';
import { validateCustomFurnitureInput } from './furniture';

describe('custom furniture validation', () => {
  it('parses project-aware dimensions into metres', () => {
    expect(validateCustomFurnitureInput({ name: 'Bench', category: 'custom', width: '4', depth: '18 in', height: '2 ft', color: '#336655' }, 'imperial')).toMatchObject({ name: 'Bench', width: 1.2192, depth: .4572, height: .6096 });
  });

  it('rejects invalid dimensions', () => {
    expect(() => validateCustomFurnitureInput({ name: 'Bench', category: 'custom', width: '0', depth: '1', height: '1' }, 'metric')).toThrow(/positive lengths/);
  });
});
