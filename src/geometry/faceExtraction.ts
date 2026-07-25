import type { ProjectDocument } from '../domain/model';
import type { DerivedRoom } from './rooms';
import type { Vec2 } from './vector';

/**
 * Deterministic planar face extraction. Replaces the degree-two loop walk in
 * `deriveClosedRooms` with a DCEL (doubly-connected edge list) construction
 * followed by bounded-face traversal, so shared, branched, intersecting, and
 * nested wall networks produce the correct set of rooms.
 *
 * Algorithm:
 *  1. Merge coincident vertices into nodes (within `POINT_EPSILON`).
 *  2. Split walls at every segment-segment intersection (including endpoints
 *     lying on another wall's interior) into sub-segments tagged with the
 *     original wall id.
 *  3. Build a DCEL: each sub-segment becomes two twin half-edges; half-edges
 *     are linked around each node by polar angle.
 *  4. Traverse every half-edge once into a face cycle.
 *  5. Emit bounded faces with `|area| > AREA_EPSILON` as `DerivedRoom`s, with
 *     CCW-oriented `points` and a deterministic start vertex.
 *
 * Arc walls (walls with a `curve` property) are tessellated into straight
 * sub-segments before intersection detection and DCEL construction.
 *
 * Deterministic limits prevent runaway complexity:
 *   - 1,000,000 wall-pair intersection tests
 *   - 100,000 intersections found
 *   - 100,000 derived nodes
 *   - 200,000 half-edges / sub-segments
 *   - 10,000 faces
 * When a limit is crossed `extractRooms` returns a typed `TooComplexResult`
 * rather than partial geometry.
 */

const POINT_EPSILON = 1e-9;
const AREA_EPSILON = 1e-8;

// Limits protect against OOM on adversarial data. They are set high enough to
// handle documents at the entity caps (5,000 walls → ~25M wall-pair tests worst case)
// and the pro performance fixture (8,016 walls → ~64M wall-pair tests).
const MAX_WALL_PAIR_TESTS = 100_000_000;
const MAX_INTERSECTIONS = 1_000_000;
const MAX_NODES = 200_000;
const MAX_HALF_EDGES = 500_000;
const MAX_FACES = 50_000;

// ---------------------------------------------------------------------------
// Typed result types
// ---------------------------------------------------------------------------

export type TooComplexReason =
  | 'too-many-wall-pair-tests'
  | 'too-many-intersections'
  | 'too-many-derived-nodes'
  | 'too-many-half-edges'
  | 'too-many-faces';

export interface TooComplexResult {
  kind: 'too-complex';
  reason: TooComplexReason;
}

export interface SuccessResult {
  kind: 'success';
  rooms: DerivedRoom[];
}

export type ExtractRoomsResult = TooComplexResult | SuccessResult;

function tooComplex(reason: TooComplexReason): TooComplexResult {
  return { kind: 'too-complex', reason };
}

interface Node {
  index: number;
  x: number;
  y: number;
}

interface SubSegment {
  from: number;
  to: number;
  wallId: string;
  wallOrder: number;
}

interface HalfEdge {
  index: number;
  from: number;
  to: number;
  wallId: string;
  wallOrder: number;
  twin: number;
  next: number;
  visited: boolean;
}

function pointsEqual(a: Vec2, b: Vec2): boolean {
  return Math.abs(a.x - b.x) <= POINT_EPSILON && Math.abs(a.y - b.y) <= POINT_EPSILON;
}

function shoelaceArea(points: readonly Vec2[]): number {
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    area += current.x * next.y - next.x * current.y;
  }
  return area / 2;
}

/**
 * Compute the intersection parameters of segment `a→b` with segment `c→d`.
 * Returns `null` when parallel/collinear or no overlap. Otherwise `{ t, u }`
 * where `a + t·(b-a) = c + u·(d-c)`, clamped to `[0, 1]`.
 */
function segmentIntersection(a: Vec2, b: Vec2, c: Vec2, d: Vec2): { t: number; u: number } | null {
  const rayX = b.x - a.x;
  const rayY = b.y - a.y;
  const edgeX = d.x - c.x;
  const edgeY = d.y - c.y;
  const denominator = rayX * edgeY - rayY * edgeX;
  if (Math.abs(denominator) < POINT_EPSILON) return null;
  // Offset from a to c (NOT a-c): the standard formula uses c - a.
  const offsetX = c.x - a.x;
  const offsetY = c.y - a.y;
  const t = (offsetX * edgeY - offsetY * edgeX) / denominator;
  const u = (offsetX * rayY - offsetY * rayX) / denominator;
  if (t < -POINT_EPSILON || t > 1 + POINT_EPSILON || u < -POINT_EPSILON || u > 1 + POINT_EPSILON) return null;
  return { t: Math.max(0, Math.min(1, t)), u: Math.max(0, Math.min(1, u)) };
}

/** Strictly-interior test: is `point` on the open segment `start→end`? */
function pointOnOpenSegment(point: Vec2, start: Vec2, end: Vec2): boolean {
  const cross = (end.x - start.x) * (point.y - start.y) - (end.y - start.y) * (point.x - start.x);
  if (Math.abs(cross) > POINT_EPSILON) return false;
  const dot = (point.x - start.x) * (end.x - start.x) + (point.y - start.y) * (end.y - start.y);
  if (dot < POINT_EPSILON) return false;
  const lengthSquared = (end.x - start.x) ** 2 + (end.y - start.y) ** 2;
  return dot < lengthSquared - POINT_EPSILON;
}

function parameterAlong(point: Vec2, start: Vec2, end: Vec2): number {
  const lengthSquared = (end.x - start.x) ** 2 + (end.y - start.y) ** 2;
  if (lengthSquared <= POINT_EPSILON) return 0;
  return ((point.x - start.x) * (end.x - start.x) + (point.y - start.y) * (end.y - start.y)) / lengthSquared;
}

/**
 * Tessellate an arc wall into a polyline of straight segments. Returns
 * the sequence of points along the arc from `start` to `end` following
 * the sweep direction. The number of segments is bounded by the sweep
 * angle (≈ 8 segments per half-turn).
 */
function tessellateArcPoints(start: Vec2, end: Vec2, curve: { centerX: number; centerY: number; sweep: 1 | -1 }): Vec2[] {
  const cx = curve.centerX;
  const cy = curve.centerY;
  const startAngle = Math.atan2(start.y - cy, start.x - cx);
  const endAngle = Math.atan2(end.y - cy, end.x - cx);
  let delta = endAngle - startAngle;
  if (curve.sweep === 1 && delta < 0) delta += Math.PI * 2;
  if (curve.sweep === -1 && delta > 0) delta -= Math.PI * 2;
  const numSegments = Math.max(4, Math.ceil(Math.abs(delta) / (Math.PI / 8)));
  const radius = Math.hypot(start.x - cx, start.y - cy);
  const points: Vec2[] = [start];
  for (let i = 1; i < numSegments; i++) {
    const angle = startAngle + delta * (i / numSegments);
    points.push({ x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) });
  }
  if (numSegments > 1) points.push(end);
  return points;
}

function buildNodesAndVertexPoints(document: Pick<ProjectDocument, 'vertices' | 'walls'>, layerId: string): { nodes: Node[]; vertexToPoint: Map<string, Vec2> } {
  const layerVertices = document.vertices.filter((vertex) => vertex.layerId === layerId);
  const vertexToPoint = new Map<string, Vec2>();
  for (const vertex of layerVertices) vertexToPoint.set(vertex.id, { x: vertex.x, y: vertex.y });

  const nodes: Node[] = [];
  for (const vertex of layerVertices) {
    const existing = nodes.find((node) => Math.abs(node.x - vertex.x) <= POINT_EPSILON && Math.abs(node.y - vertex.y) <= POINT_EPSILON);
    if (existing) continue;
    nodes.push({ index: nodes.length, x: vertex.x, y: vertex.y });
  }
  return { nodes, vertexToPoint };
}

function findOrCreateNode(nodes: Node[], x: number, y: number): number {
  for (const node of nodes) {
    if (Math.abs(node.x - x) <= POINT_EPSILON && Math.abs(node.y - y) <= POINT_EPSILON) return node.index;
  }
  const index = nodes.length;
  nodes.push({ index, x, y });
  return index;
}

interface WallGeometry {
  wallId: string;
  wallOrder: number;
  start: Vec2;
  end: Vec2;
  splits: number[];
}

/**
 * Split walls into sub-segments at every segment-segment intersection and at
 * every endpoint lying on another wall's interior. Each sub-segment keeps the
 * original wall id; a wall id can legitimately repeat within a single room's
 * `wallIds` when the room boundary follows two sub-segments of the same wall
 * (e.g. at a T-junction).
 *
 * Arc walls (walls with a `curve` property) are first tessellated into a
 * polyline of straight segments that participate in intersection detection.
 *
 * Returns a result type so the caller can detect limit breaches early
 * without building partial geometry.
 */
function splitWalls(
  document: Pick<ProjectDocument, 'vertices' | 'walls'>,
  layerId: string,
  nodes: Node[],
  vertexToPoint: Map<string, Vec2>,
): { kind: 'ok'; subSegments: SubSegment[] } | { kind: 'too-complex'; reason: TooComplexReason } {
  const layerWalls = document.walls.filter((wall) => wall.layerId === layerId);
  const geometries: WallGeometry[] = [];

  for (let order = 0; order < layerWalls.length; order += 1) {
    const wall = layerWalls[order];
    const start = vertexToPoint.get(wall.startVertexId);
    const end = vertexToPoint.get(wall.endVertexId);
    if (!start || !end || pointsEqual(start, end)) continue;

    if (wall.curve) {
      // Tessellate arc wall into straight segments.
      const arcPoints = tessellateArcPoints(start, end, wall.curve);
      for (let i = 0; i < arcPoints.length - 1; i++) {
        const segStart = arcPoints[i];
        const segEnd = arcPoints[i + 1];
        findOrCreateNode(nodes, segStart.x, segStart.y);
        findOrCreateNode(nodes, segEnd.x, segEnd.y);
        geometries.push({ wallId: wall.id, wallOrder: order, start: segStart, end: segEnd, splits: [] });
      }
    } else {
      geometries.push({ wallId: wall.id, wallOrder: order, start, end, splits: [] });
    }
  }

  let wallPairTests = 0;
  let intersectionCount = 0;

  for (let i = 0; i < geometries.length; i += 1) {
    const gi = geometries[i];
    for (let j = 0; j < geometries.length; j += 1) {
      if (i === j) continue;
      wallPairTests += 1;
      if (wallPairTests > MAX_WALL_PAIR_TESTS) return { kind: 'too-complex', reason: 'too-many-wall-pair-tests' };
      const gj = geometries[j];
      // Endpoint-on-interior: gi's endpoint splits gj.
      if (pointOnOpenSegment(gi.start, gj.start, gj.end)) gj.splits.push(parameterAlong(gi.start, gj.start, gj.end));
      if (pointOnOpenSegment(gi.end, gj.start, gj.end)) gj.splits.push(parameterAlong(gi.end, gj.start, gj.end));
      // Proper crossing: split both.
      const intersection = segmentIntersection(gi.start, gi.end, gj.start, gj.end);
      if (intersection) {
        intersectionCount += 1;
        if (intersectionCount > MAX_INTERSECTIONS) return { kind: 'too-complex', reason: 'too-many-intersections' };
        if (intersection.t > POINT_EPSILON && intersection.t < 1 - POINT_EPSILON) gi.splits.push(intersection.t);
        if (intersection.u > POINT_EPSILON && intersection.u < 1 - POINT_EPSILON) gj.splits.push(intersection.u);
      }
    }
  }

  const subSegments: SubSegment[] = [];
  for (const geometry of geometries) {
    const sortedSplits = Array.from(new Set(geometry.splits.map((t) => Math.max(0, Math.min(1, t)))))
      .filter((t) => t > POINT_EPSILON && t < 1 - POINT_EPSILON)
      .sort((a, b) => a - b);
    const cutPoints = [0, ...sortedSplits, 1];
    for (let k = 0; k < cutPoints.length - 1; k += 1) {
      const t0 = cutPoints[k];
      const t1 = cutPoints[k + 1];
      const p0: Vec2 = { x: geometry.start.x + t0 * (geometry.end.x - geometry.start.x), y: geometry.start.y + t0 * (geometry.end.y - geometry.start.y) };
      const p1: Vec2 = { x: geometry.start.x + t1 * (geometry.end.x - geometry.start.x), y: geometry.start.y + t1 * (geometry.end.y - geometry.start.y) };
      if (pointsEqual(p0, p1)) continue;
      const from = findOrCreateNode(nodes, p0.x, p0.y);
      const to = findOrCreateNode(nodes, p1.x, p1.y);
      if (from === to) continue;
      subSegments.push({ from, to, wallId: geometry.wallId, wallOrder: geometry.wallOrder });
    }
  }
  return { kind: 'ok', subSegments };
}

/**
 * Build the DCEL half-edge structure and link `twin.next` so that walking
 * `e, e.next, e.next.next, …` traces a single face boundary with the face on
 * the same side throughout.
 *
 * For each node we sort its outgoing half-edges by their own direction angle
 * (`atan2(dy, dx)`). `twin.next` is then the cyclic predecessor of `twin` in
 * that sorted list, which keeps the face on the left of every walked half-edge.
 */
function buildHalfEdges(subSegments: readonly SubSegment[], nodes: readonly Node[]): HalfEdge[] {
  const halfEdges: HalfEdge[] = [];
  for (const segment of subSegments) {
    const forwardIndex = halfEdges.length;
    const twinIndex = forwardIndex + 1;
    halfEdges.push({ index: forwardIndex, from: segment.from, to: segment.to, wallId: segment.wallId, wallOrder: segment.wallOrder, twin: twinIndex, next: -1, visited: false });
    halfEdges.push({ index: twinIndex, from: segment.to, to: segment.from, wallId: segment.wallId, wallOrder: segment.wallOrder, twin: forwardIndex, next: -1, visited: false });
  }

  // Group outgoing half-edges by origin.
  const outgoingByNode = new Map<number, number[]>();
  for (const halfEdge of halfEdges) {
    const bucket = outgoingByNode.get(halfEdge.from);
    if (bucket) bucket.push(halfEdge.index);
    else outgoingByNode.set(halfEdge.from, [halfEdge.index]);
  }

  // For each node, sort outgoing half-edges by the angle of their direction.
  for (const [origin, outgoing] of outgoingByNode) {
    const ox = nodes[origin].x;
    const oy = nodes[origin].y;
    outgoing.sort((aIndex, bIndex) => {
      const a = halfEdges[aIndex];
      const b = halfEdges[bIndex];
      const angleA = Math.atan2(nodes[a.to].y - oy, nodes[a.to].x - ox);
      const angleB = Math.atan2(nodes[b.to].y - oy, nodes[b.to].x - ox);
      if (Math.abs(angleA - angleB) > POINT_EPSILON) return angleA - angleB;
      // Tie-break on wall order then wallId for determinism.
      if (a.wallOrder !== b.wallOrder) return a.wallOrder - b.wallOrder;
      return a.wallId.localeCompare(b.wallId);
    });
  }

  // For each half-edge e, find twin.next: the outgoing half-edge from e.to
  // whose direction is immediately clockwise from e's direction. In terms of
  // the sorted outgoing list at e.to, e.twin is in that list (it goes from
  // e.to to e.from); twin.next is the previous entry in the cyclic sorted
  // order (the next one clockwise).
  for (const halfEdge of halfEdges) {
    const outgoing = outgoingByNode.get(halfEdge.to) ?? [];
    const twinIndex = halfEdge.twin;
    const position = outgoing.indexOf(twinIndex);
    if (position === -1) continue; // should not happen for a well-formed DCEL
    const nextPosition = (position - 1 + outgoing.length) % outgoing.length;
    halfEdge.next = outgoing[nextPosition];
  }

  return halfEdges;
}

/** Traverse every half-edge once into face cycles. */
function traverseFaces(halfEdges: HalfEdge[], nodes: readonly Node[]): { points: Vec2[]; wallIds: string[] }[] {
  const faces: { points: Vec2[]; wallIds: string[] }[] = [];
  // Iterate half-edges in stable index order for determinism.
  for (let start = 0; start < halfEdges.length; start += 1) {
    if (halfEdges[start].visited) continue;
    const points: Vec2[] = [];
    const wallIds: string[] = [];
    let current = start;
    do {
      const edge = halfEdges[current];
      if (edge.visited) break;
      edge.visited = true;
      points.push({ x: nodes[edge.from].x, y: nodes[edge.from].y });
      wallIds.push(edge.wallId);
      current = edge.next;
      if (current === -1) break;
    } while (current !== start && !halfEdges[current].visited);
    // A closed face cycle returns to start with an unvisited-cleared walk.
    if (current === start && points.length >= 3) faces.push({ points, wallIds });
  }
  return faces;
}

/** Rotate `points`/`wallIds` so they start at the lexicographically smallest point. Preserves the `wallIds[i] ↔ edge points[i]→points[i+1]` invariant. Does NOT reverse orientation: callers are responsible for emitting only CCW (positive-area) faces. */
function normalizeRoomStart(points: Vec2[], wallIds: string[]): { points: Vec2[]; wallIds: string[] } {
  let startIndex = 0;
  for (let index = 1; index < points.length; index += 1) {
    if (points[index].x < points[startIndex].x || (points[index].x === points[startIndex].x && points[index].y < points[startIndex].y)) startIndex = index;
  }
  return {
    points: points.slice(startIndex).concat(points.slice(0, startIndex)),
    wallIds: wallIds.slice(startIndex).concat(wallIds.slice(0, startIndex)),
  };
}

/**
 * Extract the deterministic set of bounded rooms (faces) from the wall network
 * on `layerId`. Replaces `deriveClosedRooms` with full support for shared,
 * branched, intersecting, and nested walls.
 *
 * Face orientation selects rooms: the DCEL `twin.next` linkage keeps each face
 * on the left of every walked half-edge, so bounded interior faces traverse
 * CCW (positive shoelace area) and the unbounded outer face plus any hole
 * boundaries traverse CW (negative area). Only positive-area faces with
 * `|area| > AREA_EPSILON` are emitted, which excludes the outer face and hole
 * rings without needing a separate exterior-point test.
 */
export function extractRooms(document: Pick<ProjectDocument, 'vertices' | 'walls'>, layerId: string): ExtractRoomsResult {
  const { nodes, vertexToPoint } = buildNodesAndVertexPoints(document, layerId);
  if (nodes.length > MAX_NODES) return tooComplex('too-many-derived-nodes');

  const splitResult = splitWalls(document, layerId, nodes, vertexToPoint);
  if (splitResult.kind === 'too-complex') return splitResult;
  const subSegments = splitResult.subSegments;

  if (subSegments.length > MAX_HALF_EDGES) return tooComplex('too-many-half-edges');
  if (!subSegments.length) return { kind: 'success', rooms: [] };
  const halfEdges = buildHalfEdges(subSegments, nodes);
  const faces = traverseFaces(halfEdges, nodes);
  if (faces.length > MAX_FACES) return tooComplex('too-many-faces');

  const rooms: DerivedRoom[] = [];
  for (const face of faces) {
    if (face.points.length < 3) continue;
    const area = shoelaceArea(face.points);
    // Emit only CCW (positive-area) faces; CW faces are the outer face or hole boundaries.
    if (area <= AREA_EPSILON) continue;
    const oriented = normalizeRoomStart(face.points, face.wallIds);
    rooms.push({ layerId, wallIds: oriented.wallIds, points: oriented.points });
  }

  // Deterministic room order: by first point lexicographically, then by joined wallIds.
  rooms.sort((a, b) => {
    if (a.points[0].x !== b.points[0].x) return a.points[0].x - b.points[0].x;
    if (a.points[0].y !== b.points[0].y) return a.points[0].y - b.points[0].y;
    return a.wallIds.join(',').localeCompare(b.wallIds.join(','));
  });
  return { kind: 'success', rooms };
}