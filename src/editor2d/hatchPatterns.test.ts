import { describe, expect, it } from 'vitest';
import { getHatchPatterns } from './hatchPatterns';

describe('hatchPatterns', () => {
  it('returns a non-empty SVG pattern string', () => {
    const result = getHatchPatterns();
    expect(result).toBeTruthy();
    expect(result.length).toBeGreaterThan(0);
  });

  it('contains all five hatch pattern IDs', () => {
    const result = getHatchPatterns();
    expect(result).toContain('id="hatch-diagonal"');
    expect(result).toContain('id="hatch-crosshatch"');
    expect(result).toContain('id="hatch-dots"');
    expect(result).toContain('id="hatch-brick"');
    expect(result).toContain('id="hatch-solid"');
  });

  it('wraps each pattern in an SVG pattern element', () => {
    const result = getHatchPatterns();
    const matches = result.match(/<pattern\s/g);
    expect(matches).toHaveLength(5);
    const closings = result.match(/<\/pattern>/g);
    expect(closings).toHaveLength(5);
  });

  it('each pattern has patternUnits attribute', () => {
    const result = getHatchPatterns();
    const units = result.match(/patternUnits="userSpaceOnUse"/g);
    expect(units).toHaveLength(5);
  });

  it('has matching open and close tags for every pattern element', () => {
    const result = getHatchPatterns();
    const patternOpens = (result.match(/<pattern[\s>]/g) ?? []).length;
    const patternCloses = (result.match(/<\/pattern>/g) ?? []).length;
    expect(patternOpens).toBe(5);
    expect(patternCloses).toBe(5);
  });

  it('patterns have width and height attributes', () => {
    const result = getHatchPatterns();
    expect(result).toMatch(/width="10"\s+height="10"/);
    expect(result).toMatch(/width="8"\s+height="8"/);
    expect(result).toMatch(/width="16"\s+height="8"/);
    expect(result).toMatch(/width="4"\s+height="4"/);
  });

  it('brick pattern has rect and line children', () => {
    const result = getHatchPatterns();
    const brickSection = result.match(/id="hatch-brick"[\s\S]*?<\/pattern>/);
    expect(brickSection).toBeTruthy();
    if (brickSection) {
      expect(brickSection[0]).toContain('<rect');
      expect(brickSection[0]).toContain('<line');
    }
  });

  it('solid pattern has a rect fill', () => {
    const result = getHatchPatterns();
    const solidSection = result.match(/id="hatch-solid"[\s\S]*?<\/pattern>/);
    expect(solidSection).toBeTruthy();
    if (solidSection) {
      expect(solidSection[0]).toContain('fill="#ddd"');
    }
  });
});
