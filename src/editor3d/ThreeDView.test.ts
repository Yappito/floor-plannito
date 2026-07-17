import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createDefaultProject, createId } from '../domain/defaults';
import type { DoorOpening } from '../domain/model';
import { addDocumentScene } from './ThreeDView';

type Orientation = Pick<DoorOpening, 'hingeSide' | 'swingSide'>;

function sceneWithDoor(orientation: Orientation) {
  const document = createDefaultProject();
  const layerId = document.layers[0].id;
  const start = { id: createId(), layerId, x: 0, y: 0 };
  const end = { id: createId(), layerId, x: 4, y: 0 };
  const wallId = createId();
  const doorId = createId();
  document.vertices.push(start, end);
  document.walls.push({ id: wallId, layerId, startVertexId: start.id, endVertexId: end.id, thickness: .2, height: 2.7 });
  document.openings.push({ id: doorId, layerId, wallId, kind: 'door', offset: 1, width: .9, sillHeight: 0, height: 2.1, ...orientation });
  const scene = new THREE.Scene();
  addDocumentScene(scene, document, new Set([layerId]), []);
  const mesh = scene.getObjectByName(`door:${doorId}`);
  if (!(mesh instanceof THREE.Mesh)) throw new Error('Door mesh was not added to the scene');
  return mesh;
}

describe('3D door scene geometry', () => {
  it.each([
    ['start', 'positive', 1 + .9 * .46, -.2 * .55],
    ['start', 'negative', 1 + .9 * .46, .2 * .55],
    ['end', 'positive', 1.9 - .9 * .46, -.2 * .55],
    ['end', 'negative', 1.9 - .9 * .46, .2 * .55],
  ] as const)('mirrors the %s/%s closed slab consistently', (hingeSide, swingSide, x, z) => {
    const mesh = sceneWithDoor({ hingeSide, swingSide });
    expect(mesh.position.x).toBeCloseTo(x);
    expect(mesh.position.y).toBeCloseTo(1.05);
    expect(mesh.position.z).toBeCloseTo(z);
    const size = (mesh.geometry as THREE.BoxGeometry).parameters;
    expect([size.width, size.height, size.depth]).toEqual([.9 * .92, 2.1, .035]);
  });

  it('keeps the previous start/positive transform as the default', () => {
    const mesh = sceneWithDoor({ hingeSide: 'start', swingSide: 'positive' });
    expect(mesh.position.toArray()).toEqual([1 + .9 * .46, 2.1 / 2, -.2 * .55]);
  });
});
