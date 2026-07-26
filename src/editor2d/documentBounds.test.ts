import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import { boundsForDocument } from './documentBounds';

describe('document region bounds', () => {
  it('includes slab, geometric zone, roof, and global site-pad outer vertices but not slab holes', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    document.slabs.push({
      id: createId(), layerId, thickness: 0.2, elevation: 0,
      vertices: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
      openings: [[{ x: -100, y: -100 }, { x: 100, y: -100 }, { x: 0, y: 100 }]],
    });
    document.zones.push({
      id: createId(), name: 'West zone', color: '#335577',
      geometry: { layerId, vertices: [{ x: -20, y: 0 }, { x: -18, y: 0 }, { x: -19, y: 2 }] },
    });
    document.roofs.push({
      id: createId(), layerId, roofType: 'flat', vertices: [{ x: 0, y: 30 }, { x: 2, y: 30 }, { x: 1, y: 32 }],
      pitch: 0, overhang: 0.3, fasciaDepth: 0.15, elevation: 3, thickness: 0.2, ridgeDirection: 0,
    });
    document.settings.site.flatPads.push({
      id: createId(), name: 'East pad', elevation: 0,
      vertices: [{ x: 40, y: -7 }, { x: 42, y: -7 }, { x: 41, y: -5 }],
    });

    expect(boundsForDocument(document)).toEqual({ minX: -20, minY: -7, maxX: 42, maxY: 32 });
  });

  it('ignores metadata-only zones', () => {
    const document = createDefaultProject();
    document.zones.push({ id: createId(), name: 'Unplaced', color: '#335577', geometry: null });
    expect(boundsForDocument(document)).toEqual({ minX: -5, minY: -3, maxX: 5, maxY: 3 });
  });
});
