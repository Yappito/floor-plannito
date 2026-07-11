import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import { cameraSideHiddenWallIds, deriveClosedRooms } from './rooms';

function rectangle() {
  const document = createDefaultProject();
  const layerId = document.layers[0].id;
  const vertices = [[0, 0], [4, 0], [4, 3], [0, 3]].map(([x, y]) => ({ id: createId(), layerId, x, y }));
  document.vertices.push(...vertices);
  for (let index = 0; index < vertices.length; index += 1) {
    document.walls.push({ id: `wall-${index}`, layerId, startVertexId: vertices[index].id, endVertexId: vertices[(index + 1) % vertices.length].id, thickness: .2, height: 2.7 });
  }
  return document;
}

describe('closed rooms and camera-side cutaway', () => {
  it('derives an ordinary closed wall loop but not dangling walls', () => {
    const document = rectangle();
    expect(deriveClosedRooms(document, document.layers[0].id)).toHaveLength(1);
    document.walls.pop();
    expect(deriveClosedRooms(document, document.layers[0].id)).toEqual([]);
  });

  it('hides the room boundary nearest the camera', () => {
    const document = rectangle();
    const rooms = deriveClosedRooms(document, document.layers[0].id);
    expect(cameraSideHiddenWallIds(rooms, { x: 2, y: -5 }, { x: 2, y: 1.5 })).toEqual(['wall-0']);
    expect(cameraSideHiddenWallIds(rooms, { x: 8, y: 1.5 }, { x: 2, y: 1.5 })).toEqual(['wall-1']);
    expect(cameraSideHiddenWallIds(rooms, { x: 2, y: 1.5 }, { x: 8, y: 1.5 })).toEqual([]);
  });
});
