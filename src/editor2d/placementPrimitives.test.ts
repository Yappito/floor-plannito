import { describe, expect, it } from 'vitest';
import {
  MAX_POLYGON_PLACEMENT_POINTS,
  createPlacementSession,
  transitionPlacement,
  type PlacementCandidate,
} from './placementPrimitives';

const owner = { tool: 'test-tool', layerId: 'layer-snapshot' };
const point = (x: number, y: number, source: PlacementCandidate['source'] = 'pointer', kind: PlacementCandidate['snap']['kind'] = 'grid'): PlacementCandidate => ({
  point: { x, y },
  snap: { point: { x, y }, kind, targetId: kind === 'vertex' ? 'vertex-1' : undefined },
  source,
});

describe('placement primitives', () => {
  it('places a snapped point with pointer rotation without mutating prior states', () => {
    const initial = createPlacementSession({ mode: 'point-rotation', owner });
    const hovered = transitionPlacement(initial, { type: 'move', candidate: point(2, 3, 'pointer', 'vertex') });
    const anchored = transitionPlacement(hovered, { type: 'accept', candidate: hovered.preview! });
    const rotated = transitionPlacement(anchored, { type: 'move', candidate: point(2, 5) });
    const completed = transitionPlacement(rotated, { type: 'finish' });

    expect(initial.preview).toBeNull();
    expect(hovered.preview?.snap).toMatchObject({ kind: 'vertex', targetId: 'vertex-1' });
    expect(anchored.accepted).toHaveLength(1);
    expect(rotated.rotation).toBeCloseTo(Math.PI / 2);
    expect(completed.completion).toMatchObject({ mode: 'point-rotation', owner, point: point(2, 3, 'pointer', 'vertex'), rotation: Math.PI / 2 });
  });

  it('completes a two-point line once with a numeric-resolved snapped endpoint', () => {
    const initial = createPlacementSession({ mode: 'two-point-line', owner });
    const first = transitionPlacement(initial, { type: 'accept', candidate: point(0, 0) });
    const numeric = point(5, 0, 'numeric', 'none');
    const completed = transitionPlacement(first, { type: 'accept', candidate: numeric });
    const late = transitionPlacement(completed, { type: 'accept', candidate: point(9, 9) });

    expect(completed.completion).toMatchObject({ mode: 'two-point-line', owner, points: [point(0, 0), numeric] });
    expect(late).toBe(completed);
  });

  it('snapshots the owner tool and layer when the session starts', () => {
    const mutableOwner = { tool: 'wall', layerId: 'layer-a' };
    const session = createPlacementSession({ mode: 'two-point-line', owner: mutableOwner });
    mutableOwner.tool = 'select';
    mutableOwner.layerId = 'layer-b';
    expect(session.owner).toEqual({ tool: 'wall', layerId: 'layer-a' });
  });

  it('builds a bounded polygon and rejects invalid, duplicate, zero-length, and undersized completion', () => {
    let session = createPlacementSession({ mode: 'polygon', owner });
    session = transitionPlacement(session, { type: 'accept', candidate: point(0, 0) });
    expect(transitionPlacement(session, { type: 'finish' })).toBe(session);
    expect(transitionPlacement(session, { type: 'accept', candidate: point(0, 0) })).toBe(session);
    expect(transitionPlacement(session, { type: 'accept', candidate: point(Number.NaN, 1) })).toBe(session);
    session = transitionPlacement(session, { type: 'accept', candidate: point(2, 0) });
    session = transitionPlacement(session, { type: 'accept', candidate: point(2, 2) });
    const completed = transitionPlacement(session, { type: 'finish' });

    expect(completed.completion).toMatchObject({ mode: 'polygon', owner, points: [point(0, 0), point(2, 0), point(2, 2)] });
  });

  it('enforces the polygon maximum of 200 points', () => {
    let session = createPlacementSession({ mode: 'polygon', owner });
    for (let index = 0; index < MAX_POLYGON_PLACEMENT_POINTS; index += 1) {
      session = transitionPlacement(session, { type: 'accept', candidate: point(index, index % 2) });
    }
    const overflow = transitionPlacement(session, { type: 'accept', candidate: point(201, 1) });
    expect(session.accepted).toHaveLength(200);
    expect(overflow).toBe(session);
    expect(() => createPlacementSession({ mode: 'polygon', owner, maxPoints: 201 })).toThrow('between 3 and 200');
  });

  it('keeps parametric values transient through the parameter stage and completes placement once', () => {
    const initial = createPlacementSession<{ width: number; name: string }>({ mode: 'parametric-dialog-placement', owner });
    const ignored = transitionPlacement(initial, { type: 'move', candidate: point(1, 1) });
    const parameters = { width: 1.2, name: 'Custom table' } as const;
    const placing = transitionPlacement(initial, { type: 'set-parameters', parameters });
    const hovered = transitionPlacement(placing, { type: 'move', candidate: point(4, 5) });
    const rotated = transitionPlacement(hovered, { type: 'set-rotation', radians: Math.PI / 4 });
    const cleared = transitionPlacement(rotated, { type: 'clear-rotation' });
    const restored = transitionPlacement(cleared, { type: 'set-rotation', radians: Math.PI / 4 });
    const completed = transitionPlacement(restored, { type: 'finish' });

    expect(ignored).toBe(initial);
    expect(initial.parameters).toBeNull();
    expect(placing.parameters).toBe(parameters);
    expect(cleared).toMatchObject({ rotation: null, rotationExplicit: false });
    expect(completed.completion).toMatchObject({ mode: 'parametric-dialog-placement', owner, parameters, point: point(4, 5), rotation: Math.PI / 4 });
    expect(transitionPlacement(completed, { type: 'cancel' })).toBe(completed);
  });

  it('cancels every mode without a completion and ignores all late events', () => {
    for (const session of [
      createPlacementSession({ mode: 'point-rotation', owner }),
      createPlacementSession({ mode: 'two-point-line', owner }),
      createPlacementSession({ mode: 'polygon', owner }),
      createPlacementSession({ mode: 'parametric-dialog-placement', owner, parameters: { size: 2 } }),
    ]) {
      const moved = transitionPlacement(session, { type: 'move', candidate: point(1, 2) });
      const cancelled = transitionPlacement(moved, { type: 'cancel' });
      expect(cancelled.stage).toBe('cancelled');
      expect(cancelled.completion).toBeNull();
      expect(transitionPlacement(cancelled, { type: 'finish' })).toBe(cancelled);
    }
  });
});
