import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from './defaults';
import { indexProjectDocument } from './documentIndexes';

describe('project document indexes', () => {
  it('indexes vertices and walls and groups openings in document order', () => {
    const document = createDefaultProject(); const layerId = document.layers[0].id;
    const start = { id: createId(), layerId, x: 0, y: 0 }; const end = { id: createId(), layerId, x: 4, y: 0 }; const wallId = createId();
    document.vertices.push(start, end); document.walls.push({ id: wallId, layerId, startVertexId: start.id, endVertexId: end.id, thickness: .2, height: 2.7 });
    const first = { id: createId(), layerId, wallId, kind: 'door' as const, offset: 1, width: .8, sillHeight: 0, height: 2, hingeSide: 'start' as const, swingSide: 'positive' as const, subtype: 'hinged' as const };
    const second = { id: createId(), layerId, wallId, kind: 'window' as const, offset: 2, width: 1, sillHeight: .8, height: 1, subtype: 'fixed' as const };
    document.openings.push(first, second);

    const indexes = indexProjectDocument(document);
    expect(indexes.verticesById.get(start.id)).toBe(start);
    expect(indexes.wallsById.get(wallId)).toBe(document.walls[0]);
    expect(indexes.openingsByWallId.get(wallId)).toEqual([first, second]);
    expect(indexes.openingsByWallId.get(createId())).toBeUndefined();
  });
});
