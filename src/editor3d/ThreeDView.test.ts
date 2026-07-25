import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createDefaultProject, createId } from '../domain/defaults';
import type { DoorOpening, ProjectDocument } from '../domain/model';
import { deriveClosedRooms } from '../geometry/rooms';
import { addDocumentScene, addFloors } from './ThreeDView';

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
  document.openings.push({ id: doorId, layerId, wallId, kind: 'door', offset: 1, width: .9, sillHeight: 0, height: 2.1, ...orientation, subtype: 'hinged' as const });
  const modelRoot = new THREE.Group();
  addDocumentScene(modelRoot, document, new Set([layerId]), []);
  const mesh = modelRoot.getObjectByName(`door:${doorId}`);
  if (!(mesh instanceof THREE.Mesh)) throw new Error('Door mesh was not added to the scene');
  return mesh;
}

function floorMeshes(parent: THREE.Object3D): { position: number[]; geometry: number[] }[] {
  const floors: { position: number[]; geometry: number[] }[] = [];
  parent.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry instanceof THREE.ShapeGeometry) {
      floors.push({
        position: [mesh.position.x, mesh.position.y, mesh.position.z],
        geometry: Array.from((mesh.geometry.attributes.position as THREE.BufferAttribute).array),
      });
    }
  });
  return floors;
}

function rectangleWithRooms(): ProjectDocument {
  const document = createDefaultProject();
  const layerId = document.layers[0].id;
  const vertices = [[0, 0], [4, 0], [4, 3], [0, 3]].map(([x, y]) => ({ id: createId(), layerId, x, y }));
  document.vertices.push(...vertices);
  for (let index = 0; index < vertices.length; index += 1) {
    document.walls.push({ id: `wall-${index}`, layerId, startVertexId: vertices[index].id, endVertexId: vertices[(index + 1) % vertices.length].id, thickness: .2, height: 2.7 });
  }
  return document;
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

describe('3D scene floor parity between addFloors and inline derivation', () => {
  it('produces identical floor meshes when rooms are derived separately via addFloors', () => {
    const document = rectangleWithRooms();
    const layerIds = new Set(document.layers.map((layer) => layer.id));

    // Reference: derive rooms inline and build floors directly (the old monolithic path).
    const referenceScene = new THREE.Scene();
    const referenceLayerId = document.layers[0].id;
    for (const room of deriveClosedRooms(document, referenceLayerId)) {
      const shape = new THREE.Shape();
      room.points.forEach((point, index) => (index ? shape.lineTo(point.x, point.y) : shape.moveTo(point.x, point.y)));
      shape.closePath();
      const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: '#d8d0bf' }));
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = document.layers[0].elevation + .008;
      referenceScene.add(floor);
    }

    // Test: new split path — addDocumentScene (no floors) then addFloors with pre-derived rooms.
    const testGroup = new THREE.Group();
    addDocumentScene(testGroup, document, layerIds, []);
    const roomsByLayer = new Map<string, ReturnType<typeof deriveClosedRooms>>();
    for (const layerId of layerIds) roomsByLayer.set(layerId, deriveClosedRooms(document, layerId));
    addFloors(testGroup, document, layerIds, roomsByLayer);

    const referenceFloors = floorMeshes(referenceScene);
    const testFloors = floorMeshes(testGroup);

    expect(testFloors).toHaveLength(referenceFloors.length);
    for (let index = 0; index < referenceFloors.length; index += 1) {
      expect(testFloors[index].position).toEqual(referenceFloors[index].position);
      expect(testFloors[index].geometry).toEqual(referenceFloors[index].geometry);
    }
  });

  it('addDocumentScene no longer adds floor meshes', () => {
    const document = rectangleWithRooms();
    const layerIds = new Set(document.layers.map((layer) => layer.id));
    const parent = new THREE.Group();
    addDocumentScene(parent, document, layerIds, []);
    expect(floorMeshes(parent)).toHaveLength(0);
  });
});
