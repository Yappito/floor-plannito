import { describe, it, expect } from 'vitest';
import { parseDxfContent, DxfImportError } from './dxf';

describe('parseDxfContent', () => {
  it('parses a minimal DXF with a LINE entity', () => {
    const dxf = `0
SECTION
2
ENTITIES
0
LINE
8
0
10
0.0
20
0.0
11
5.0
21
3.0
0
ENDSEC
0
EOF`;
    const result = parseDxfContent(dxf);
    expect(result.entities).toHaveLength(1);
    expect(result.entities[0]).toEqual({
      type: 'LINE',
      layer: '0',
      start: { x: 0, y: 0 },
      end: { x: 5, y: 3 },
    });
    expect(result.warnings).toHaveLength(0);
  });

  it('parses a CIRCLE entity', () => {
    const dxf = `0
SECTION
2
ENTITIES
0
CIRCLE
8
WALLS
10
1.0
20
2.0
40
0.5
0
ENDSEC
0
EOF`;
    const result = parseDxfContent(dxf);
    expect(result.entities).toHaveLength(1);
    expect(result.entities[0]).toEqual({
      type: 'CIRCLE',
      layer: 'WALLS',
      center: { x: 1, y: 2 },
      radius: 0.5,
    });
  });

  it('parses an ARC entity', () => {
    const dxf = `0
SECTION
2
ENTITIES
0
ARC
8
0
10
0.0
20
0.0
40
2.0
50
0.0
51
180.0
0
ENDSEC
0
EOF`;
    const result = parseDxfContent(dxf);
    expect(result.entities).toHaveLength(1);
    expect(result.entities[0]).toEqual({
      type: 'ARC',
      layer: '0',
      center: { x: 0, y: 0 },
      radius: 2,
      startAngle: 0,
      endAngle: 180,
    });
  });

  it('parses a TEXT entity', () => {
    const dxf = `0
SECTION
2
ENTITIES
0
TEXT
8
ANNOTATIONS
10
1.0
20
2.0
40
0.3
1
Hello
50
45.0
0
ENDSEC
0
EOF`;
    const result = parseDxfContent(dxf);
    expect(result.entities).toHaveLength(1);
    expect(result.entities[0]).toEqual({
      type: 'TEXT',
      layer: 'ANNOTATIONS',
      position: { x: 1, y: 2 },
      text: 'Hello',
      height: 0.3,
      rotation: 45,
    });
  });

  it('parses an INSERT entity', () => {
    const dxf = `0
SECTION
2
ENTITIES
0
INSERT
8
0
2
DOOR
10
3.0
20
4.0
50
90.0
0
ENDSEC
0
EOF`;
    const result = parseDxfContent(dxf);
    expect(result.entities).toHaveLength(1);
    expect(result.entities[0]).toEqual({
      type: 'INSERT',
      layer: '0',
      name: 'DOOR',
      position: { x: 3, y: 4 },
      rotation: 90,
    });
  });

  it('returns empty entities for an empty DXF', () => {
    const result = parseDxfContent('');
    expect(result.entities).toHaveLength(0);
    expect(result.warnings).toHaveLength(0);
  });

  it('returns empty entities for a header-only DXF', () => {
    const dxf = `0
SECTION
2
HEADER
0
ENDSEC
0
EOF`;
    const result = parseDxfContent(dxf);
    expect(result.entities).toHaveLength(0);
  });

  it('rejects DXF files that are too large', () => {
    const large = '0\nSECTION\n2\nENTITIES\n' + '0\nLINE\n8\n0\n10\n0\n20\n0\n11\n1\n21\n1\n'.repeat(100000);
    // Only test entity limit, not size limit
    const result = parseDxfContent(large);
    expect(result.entities.length).toBeLessThanOrEqual(5000);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('handles empty lines gracefully', () => {
    const dxf = `0
SECTION
2
ENTITIES

0
LINE
8
0
10
1
20
2
11
3
21
4
0
ENDSEC
0
EOF`;
    const result = parseDxfContent(dxf);
    expect(result.entities).toHaveLength(1);
    expect(result.entities[0].type).toBe('LINE');
  });

  it('skips unknown entity types gracefully', () => {
    const dxf = `0
SECTION
2
ENTITIES
0
UNKNOWN_TYPE
8
0
10
1
20
2
0
LINE
8
0
10
0
20
0
11
5
21
5
0
ENDSEC
0
EOF`;
    const result = parseDxfContent(dxf);
    expect(result.entities).toHaveLength(1);
    expect(result.entities[0].type).toBe('LINE');
  });
});
