import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { Background, Opening, Vertex, Wall } from '../domain/model';
import { distance } from '../geometry/vector';
import { sourceToPlan } from '../geometry/transforms';
import { calibrateBackground } from './calibration';
import { constrainOrthogonal, snapPoint } from './snapping';
import { cameraViewBox, clientToWorld, fitCamera, worldToClient, zoomAroundClient } from './viewport';
import { wallPlanSegments } from './wallGeometry';
import { boundsForDocument } from './documentBounds';

describe('editor viewport', () => {
  it('round-trips coordinates and keeps the pointer world point fixed while zooming', () => {
    const camera = { x: 80, y: 50, zoom: 40 };
    const client = worldToClient({ x: 3, y: -2 }, camera, { x: 10, y: 20 });
    expect(clientToWorld(client, camera, { x: 10, y: 20 })).toEqual({ x: 3, y: -2 });
    const zoomed = zoomAroundClient(camera, client, 1.5, { x: 10, y: 20 });
    expect(clientToWorld(client, zoomed, { x: 10, y: 20 })).toEqual({ x: 3, y: -2 });
    const viewBox = cameraViewBox(zoomed, { width: 1000, height: 600 });
    expect(viewBox[0] + (client.x - 10) / zoomed.zoom).toBeCloseTo(3);
    expect(viewBox[1] + (client.y - 20) / zoomed.zoom).toBeCloseTo(-2);
    expect(viewBox[2] * zoomed.zoom).toBeCloseTo(1000);
    expect(viewBox[3] * zoomed.zoom).toBeCloseTo(600);
  });

  it('fits world bounds with padding', () => {
    const camera = fitCamera({ minX: 0, minY: 0, maxX: 10, maxY: 5 }, { width: 1000, height: 600 }, 50);
    expect(camera.zoom).toBe(90);
    expect(worldToClient({ x: 0, y: 0 }, camera).x).toBe(50);
  });

  it('includes every transformed background and rotated item corner in fit bounds', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    document.items.push({
      id: createId(), layerId, category: 'desk', catalogItemId: 'desk-writing', customItemId: null,
      transform: { x: 0, y: 0, elevation: 0, rotation: Math.PI / 4 }, width: 4, depth: 2, height: 1,
      locked: false, color: null, materialTag: null,
    });
    document.backgrounds.push({
      id: createId(), layerId, assetId: createId(), kind: 'image', pageNumber: null, pixelWidth: 4, pixelHeight: 2,
      opacity: 1, metresPerPixel: 1, transform: { x: 10, y: 0, rotation: Math.PI / 2, scaleX: 1, scaleY: 1 },
    });
    const bounds = boundsForDocument(document);
    expect(bounds.minX).toBeCloseTo(-Math.sqrt(4.5));
    expect(bounds.minY).toBeCloseTo(-Math.sqrt(4.5));
    expect(bounds.maxX).toBeCloseTo(10);
    expect(bounds.maxY).toBeCloseTo(4);
  });

  it('includes long rotated label text extents in fit bounds', () => {
    const document = createDefaultProject();
    document.labels.push({ id: createId(), layerId: document.layers[0].id, text: 'A very long room label', position: { x: 0, y: 0 }, rotation: Math.PI / 2, fontSize: .5 });
    const bounds = boundsForDocument(document);
    expect(bounds.minX).toBeLessThan(-.1);
    expect(bounds.maxY).toBeGreaterThan(10);
  });

  it('includes oriented door swing points in fit bounds', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const start: Vertex = { id: createId(), layerId, x: 0, y: 0 };
    const end: Vertex = { id: createId(), layerId, x: 4, y: 0 };
    const wall: Wall = { id: createId(), layerId, startVertexId: start.id, endVertexId: end.id, thickness: .2, height: 2.7 };
    document.vertices.push(start, end);
    document.walls.push(wall);
    document.openings.push({ id: createId(), layerId, wallId: wall.id, kind: 'door', offset: 1, width: .9, sillHeight: 0, height: 2.1, hingeSide: 'end', swingSide: 'negative', subtype: 'hinged' as const });
    expect(boundsForDocument(document)).toEqual({ minX: 0, minY: -.9, maxX: 4, maxY: 0 });
  });

  it('includes a rotated door swing arc interior extremum in fit bounds', () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const start: Vertex = { id: createId(), layerId, x: 0, y: 0 };
    const end: Vertex = { id: createId(), layerId, x: Math.sqrt(50), y: Math.sqrt(50) };
    const wall: Wall = { id: createId(), layerId, startVertexId: start.id, endVertexId: end.id, thickness: .2, height: 2.7 };
    document.vertices.push(start, end);
    document.walls.push(wall);
    document.openings.push({ id: createId(), layerId, wallId: wall.id, kind: 'door', offset: 1, width: 9, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' as const });
    expect(boundsForDocument(document).maxY).toBeCloseTo(Math.SQRT1_2 + 9);
  });
});

describe('editor snapping and wall rendering', () => {
  it('prioritizes vertices, constrains orthogonally, and projects to walls', () => {
    const layerId = createId();
    const vertex: Vertex = { id: createId(), layerId, x: 1, y: 1 };
    expect(snapPoint({ point: { x: 1.04, y: 1.02 }, gridSpacing: 0.5, tolerance: 0.1, vertices: [vertex] })).toMatchObject({ kind: 'vertex', targetId: vertex.id });
    expect(constrainOrthogonal({ x: 0, y: 0 }, { x: 2, y: 0.4 })).toEqual({ x: 2, y: 0 });
    // With snapV2, midpoint has higher priority than wall.
    expect(snapPoint({ point: { x: 2, y: 0.05 }, gridSpacing: 1, tolerance: 0.1, vertices: [], grid: false, snapWalls: true, snapV2: true, walls: [{ id: 'wall', start: { x: 0, y: 0 }, end: { x: 4, y: 0 } }] })).toMatchObject({ kind: 'midpoint', point: { x: 2, y: 0 } });
    // Non-midpoint wall snap returns 'wall' kind (no snapV2).
    expect(snapPoint({ point: { x: 1, y: 0.05 }, gridSpacing: 1, tolerance: 0.1, vertices: [], grid: false, snapWalls: true, walls: [{ id: 'wall', start: { x: 0, y: 0 }, end: { x: 4, y: 0 } }] })).toMatchObject({ kind: 'wall', point: { x: 1, y: 0 } });
  });

  it('leaves physical gaps for opening intervals', () => {
    const layerId = createId();
    const start: Vertex = { id: createId(), layerId, x: 0, y: 0 };
    const end: Vertex = { id: createId(), layerId, x: 5, y: 0 };
    const wall: Wall = { id: createId(), layerId, startVertexId: start.id, endVertexId: end.id, thickness: 0.2, height: 2.7 };
    const opening: Opening = { id: createId(), layerId, wallId: wall.id, kind: 'door', offset: 1, width: 0.9, sillHeight: 0, height: 2.1, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' as const };
    expect(wallPlanSegments(wall, start, end, [opening])).toEqual([
      { start: { x: 0, y: 0 }, end: { x: 1, y: 0 } },
      { start: { x: 1.9, y: 0 }, end },
    ]);
  });
});

describe('background calibration', () => {
  it('preserves the first world point and makes the measured line exact', () => {
    const background = {
      id: createId(), layerId: createId(), assetId: createId(), kind: 'image', pageNumber: null,
      pixelWidth: 1000, pixelHeight: 800, opacity: 1, metresPerPixel: 0.01,
      transform: { x: 4, y: 3, rotation: 0.2, scaleX: 1.5, scaleY: 0.8 },
    } satisfies Background;
    const first = sourceToPlan({ x: 100, y: 120 }, background);
    const second = sourceToPlan({ x: 500, y: 120 }, background);
    const result = calibrateBackground(background, first, second, 8);
    const calibrated = { ...background, ...result };
    const newFirst = sourceToPlan({ x: 100, y: 120 }, calibrated);
    const newSecond = sourceToPlan({ x: 500, y: 120 }, calibrated);
    expect(newFirst.x).toBeCloseTo(first.x);
    expect(newFirst.y).toBeCloseTo(first.y);
    expect(distance(newFirst, newSecond)).toBeCloseTo(8);
  });
});
