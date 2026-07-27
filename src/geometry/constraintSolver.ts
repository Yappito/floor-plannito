import type { Constraint, ProjectDocument, Vertex, Wall } from '../domain/model';
import type { TopologyMutations } from '../editor2d/topologyEditing';
import { distance, type Vec2 } from './vector';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Resolve the two endpoints of a wall from the document. */
function wallEndpoints(
  document: Pick<ProjectDocument, 'vertices'>,
  wall: Wall,
): { start: Vertex; end: Vertex } | null {
  const start = document.vertices.find((v) => v.id === wall.startVertexId);
  const end = document.vertices.find((v) => v.id === wall.endVertexId);
  return start && end ? { start, end } : null;
}

/** Compute the angle (radians) of a segment defined by two points. */
function segmentAngle(p1: Vec2, p2: Vec2): number {
  return Math.atan2(p2.y - p1.y, p2.x - p1.x);
}

/** Normalize an angle to [0, 2π). */
function normalizeAngle(a: number): number {
  a = a % (Math.PI * 2);
  return a < 0 ? a + Math.PI * 2 : a;
}

/** Angle difference (shortest) between two normalized angles in [0, 2π). */
function angleDiff(a: number, b: number): number {
  let d = normalizeAngle(a) - normalizeAngle(b);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// ---------------------------------------------------------------------------
// Entity resolution
// ---------------------------------------------------------------------------

/**
 * Describes a geometric segment that a constraint can act on.
 * Both walls and vertex-pairs can be represented as a segment.
 */
interface SegmentEntity {
  type: 'wall' | 'vertexPair';
  /** IDs of the two endpoint vertices. */
  vertexIds: [string, string];
  /** Current positions of the two endpoints. */
  positions: [Vec2, Vec2];
  wallId?: string;
}

/**
 * Resolve an entityId to either a wall segment or a vertex.
 * Returns null if not found.
 */
function resolveEntity(
  document: Pick<ProjectDocument, 'vertices' | 'walls'>,
  entityId: string,
): SegmentEntity | null {
  // Try resolving as a wall first
  const wall = document.walls.find((w) => w.id === entityId);
  if (wall) {
    const eps = wallEndpoints(document, wall);
    if (!eps) return null;
    return {
      type: 'wall',
      vertexIds: [wall.startVertexId, wall.endVertexId],
      positions: [eps.start, eps.end],
      wallId: wall.id,
    };
  }

  // Try as a single vertex — return a degenerate segment (p1 == p2)
  // so unary constraints on a vertex still work.
  const vertex = document.vertices.find((v) => v.id === entityId);
  if (vertex) {
    return {
      type: 'vertexPair',
      vertexIds: [vertex.id, vertex.id],
      positions: [vertex, vertex],
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// Constraint check & project functions
// ---------------------------------------------------------------------------

interface CheckResult {
  satisfied: boolean;
  /** Vertex updates needed to satisfy the constraint. Empty if satisfied. */
  adjustments: Map<string, Vec2>;
}

function checkHorizontal(seg: SegmentEntity): CheckResult {
  const [p1, p2] = seg.positions;
  if (Math.abs(p1.y - p2.y) < 1e-9) return { satisfied: true, adjustments: new Map() };

  const avgY = (p1.y + p2.y) / 2;
  const adj = new Map<string, Vec2>();
  adj.set(seg.vertexIds[0], { x: p1.x, y: avgY });
  if (seg.vertexIds[1] !== seg.vertexIds[0]) {
    adj.set(seg.vertexIds[1], { x: p2.x, y: avgY });
  }
  return { satisfied: false, adjustments: adj };
}

function checkVertical(seg: SegmentEntity): CheckResult {
  const [p1, p2] = seg.positions;
  if (Math.abs(p1.x - p2.x) < 1e-9) return { satisfied: true, adjustments: new Map() };

  const avgX = (p1.x + p2.x) / 2;
  const adj = new Map<string, Vec2>();
  adj.set(seg.vertexIds[0], { x: avgX, y: p1.y });
  if (seg.vertexIds[1] !== seg.vertexIds[0]) {
    adj.set(seg.vertexIds[1], { x: avgX, y: p2.y });
  }
  return { satisfied: false, adjustments: adj };
}

function checkFixedLength(seg: SegmentEntity, value: number): CheckResult {
  if (value <= 0) return { satisfied: true, adjustments: new Map() };
  if (seg.vertexIds[0] === seg.vertexIds[1]) return { satisfied: true, adjustments: new Map() };

  const [p1, p2] = seg.positions;
  const currentLen = distance(p1, p2);
  if (Math.abs(currentLen - value) < 1e-9) return { satisfied: true, adjustments: new Map() };
  if (currentLen < 1e-12) return { satisfied: true, adjustments: new Map() }; // degenerate

  // Scale about midpoint
  const mid: Vec2 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const scale = value / currentLen;
  const half: Vec2 = { x: (p2.x - p1.x) / 2 * scale, y: (p2.y - p1.y) / 2 * scale };
  const adj = new Map<string, Vec2>();
  adj.set(seg.vertexIds[0], { x: mid.x - half.x, y: mid.y - half.y });
  adj.set(seg.vertexIds[1], { x: mid.x + half.x, y: mid.y + half.y });
  return { satisfied: false, adjustments: adj };
}

function checkFixedAngle(seg: SegmentEntity, value: number): CheckResult {
  if (seg.vertexIds[0] === seg.vertexIds[1]) return { satisfied: true, adjustments: new Map() };

  const [p1, p2] = seg.positions;
  const currentAngle = segmentAngle(p1, p2);
  if (Math.abs(angleDiff(currentAngle, value)) < 1e-9) return { satisfied: true, adjustments: new Map() };

  const len = distance(p1, p2);
  if (len < 1e-12) return { satisfied: true, adjustments: new Map() };

  // Rotate about midpoint
  const mid: Vec2 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const halfLen = len / 2;
  const dx = Math.cos(value) * halfLen;
  const dy = Math.sin(value) * halfLen;
  const adj = new Map<string, Vec2>();
  adj.set(seg.vertexIds[0], { x: mid.x - dx, y: mid.y - dy });
  adj.set(seg.vertexIds[1], { x: mid.x + dx, y: mid.y + dy });
  return { satisfied: false, adjustments: adj };
}

function checkParallel(segA: SegmentEntity, segB: SegmentEntity): CheckResult {
  if (segA.vertexIds[0] === segA.vertexIds[1] || segB.vertexIds[0] === segB.vertexIds[1]) {
    return { satisfied: true, adjustments: new Map() };
  }

  const angleA = segmentAngle(segA.positions[0], segA.positions[1]);
  const angleB = segmentAngle(segB.positions[0], segB.positions[1]);

  if (Math.abs(angleDiff(angleA, angleB)) < 1e-9) return { satisfied: true, adjustments: new Map() };

  // Rotate entityA to match entityB's angle (or anti-parallel)
  // Pick the smaller rotation
  const diff = angleDiff(angleA, angleB);
  const targetAngle = Math.abs(diff) < Math.abs(angleDiff(angleA + Math.PI, angleB))
    ? angleB
    : angleB + Math.PI;

  return checkFixedAngle(segA, targetAngle);
}

function checkPerpendicular(segA: SegmentEntity, segB: SegmentEntity): CheckResult {
  if (segA.vertexIds[0] === segA.vertexIds[1] || segB.vertexIds[0] === segB.vertexIds[1]) {
    return { satisfied: true, adjustments: new Map() };
  }

  const angleA = segmentAngle(segA.positions[0], segA.positions[1]);
  const angleB = segmentAngle(segB.positions[0], segB.positions[1]);

  // Check if already perpendicular (±90°)
  const diff = Math.abs(angleDiff(angleA, angleB));
  if (Math.abs(diff - Math.PI / 2) < 1e-9) return { satisfied: true, adjustments: new Map() };

  // Rotate entityA to be perpendicular to entityB
  return checkFixedAngle(segA, angleB + Math.PI / 2);
}

function checkEqualLength(segA: SegmentEntity, segB: SegmentEntity): CheckResult {
  if (segA.vertexIds[0] === segA.vertexIds[1] || segB.vertexIds[0] === segB.vertexIds[1]) {
    return { satisfied: true, adjustments: new Map() };
  }

  const lenA = distance(segA.positions[0], segA.positions[1]);
  const lenB = distance(segB.positions[0], segB.positions[1]);

  if (Math.abs(lenA - lenB) < 1e-9) return { satisfied: true, adjustments: new Map() };
  if (lenA < 1e-12 || lenB < 1e-12) return { satisfied: true, adjustments: new Map() };

  // Scale entityA to match entityB's length, preserving entityA's midpoint & angle
  const [p1, p2] = segA.positions;
  const mid: Vec2 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const angle = segmentAngle(p1, p2);
  const halfLen = lenB / 2;
  const dx = Math.cos(angle) * halfLen;
  const dy = Math.sin(angle) * halfLen;
  const adj = new Map<string, Vec2>();
  adj.set(segA.vertexIds[0], { x: mid.x - dx, y: mid.y - dy });
  adj.set(segA.vertexIds[1], { x: mid.x + dx, y: mid.y + dy });
  return { satisfied: false, adjustments: adj };
}

function checkCollinear(segA: SegmentEntity, segB: SegmentEntity): CheckResult {
  if (segA.vertexIds[0] === segA.vertexIds[1] || segB.vertexIds[0] === segB.vertexIds[1]) {
    return { satisfied: true, adjustments: new Map() };
  }

  const [a1, a2] = segA.positions;
  const [b1, b2] = segB.positions;

  // Check if they're already collinear within tolerance
  // For two segments to be collinear, the direction must match and
  // all points must lie on the same line.
  const dirA: Vec2 = { x: a2.x - a1.x, y: a2.y - a1.y };
  const lenA = Math.hypot(dirA.x, dirA.y);
  if (lenA < 1e-12) return { satisfied: true, adjustments: new Map() };

  // Normal direction
  const nx = -dirA.y / lenA;
  const ny = dirA.x / lenA;

  // Distance of b1 and b2 from the line through a1-a2
  const d1 = Math.abs((b1.x - a1.x) * nx + (b1.y - a1.y) * ny);
  const d2 = Math.abs((b2.x - a1.x) * nx + (b2.y - a1.y) * ny);

  // Also check that directions are parallel
  const dirB: Vec2 = { x: b2.x - b1.x, y: b2.y - b1.y };
  const lenB = Math.hypot(dirB.x, dirB.y);
  if (lenB < 1e-12) return { satisfied: true, adjustments: new Map() };

  const angleA = segmentAngle(a1, a2);
  const angleB = segmentAngle(b1, b2);

  if (d1 < 1e-9 && d2 < 1e-9 && Math.abs(angleDiff(angleA, angleB)) < 1e-9) {
    return { satisfied: true, adjustments: new Map() };
  }

  // Project entityB vertices onto the line of entityA
  const adj = new Map<string, Vec2>();
  const projectOntoLine = (p: Vec2): Vec2 => {
    const t = ((p.x - a1.x) * dirA.x + (p.y - a1.y) * dirA.y) / (lenA * lenA);
    return { x: a1.x + t * dirA.x, y: a1.y + t * dirA.y };
  };

  const newB1 = projectOntoLine(b1);
  const newB2 = projectOntoLine(b2);
  adj.set(segB.vertexIds[0], newB1);
  adj.set(segB.vertexIds[1], newB2);
  return { satisfied: false, adjustments: adj };
}

/**
 * Coincident: entityIdA (a vertex) should be at the same position as entityIdB
 * (a vertex). Moves entityIdA to entityIdB's position.
 */
function checkCoincident(segA: SegmentEntity, segB: SegmentEntity): CheckResult {
  if (segA.vertexIds[0] !== segA.vertexIds[1]) {
    // If entityA is a wall/segment, this constraint is for vertices only — treat as satisfied.
    return { satisfied: true, adjustments: new Map() };
  }
  const target = segB.positions[0]; // entityIdB's first position (for a vertex, p1 == p2)
  const current = segA.positions[0];
  if (Math.abs(current.x - target.x) < 1e-9 && Math.abs(current.y - target.y) < 1e-9) {
    return { satisfied: true, adjustments: new Map() };
  }
  const adj = new Map<string, Vec2>();
  adj.set(segA.vertexIds[0], { x: target.x, y: target.y });
  return { satisfied: false, adjustments: adj };
}

/**
 * Midpoint: entityIdA (a vertex) should be at the midpoint of entityIdB (a segment).
 * Moves entityIdA to the midpoint of entityIdB's two endpoints.
 */
function checkMidpoint(segA: SegmentEntity, segB: SegmentEntity): CheckResult {
  if (segA.vertexIds[0] !== segA.vertexIds[1]) {
    return { satisfied: true, adjustments: new Map() };
  }
  if (segB.vertexIds[0] === segB.vertexIds[1]) {
    return { satisfied: true, adjustments: new Map() };
  }
  const [b1, b2] = segB.positions;
  const mid: Vec2 = { x: (b1.x + b2.x) / 2, y: (b1.y + b2.y) / 2 };
  const current = segA.positions[0];
  if (Math.abs(current.x - mid.x) < 1e-9 && Math.abs(current.y - mid.y) < 1e-9) {
    return { satisfied: true, adjustments: new Map() };
  }
  const adj = new Map<string, Vec2>();
  adj.set(segA.vertexIds[0], { x: mid.x, y: mid.y });
  return { satisfied: false, adjustments: adj };
}

// ---------------------------------------------------------------------------
// Main solver
// ---------------------------------------------------------------------------

/**
 * Solve constraints after one or more entities have been moved.
 *
 * For each constraint referencing a moved entity, checks if the constraint is
 * still satisfied. For violated constraints, computes the minimum adjustment
 * (vertex position changes) to restore them.
 *
 * Uses a simple iterative projection approach (up to `maxIterations` passes)
 * to handle interconnected constraints.
 *
 * @returns TopologyMutations containing only vertex position updates.
 *   The caller applies these inside an Immer recipe.
 */
export function solveConstraints(
  document: Pick<ProjectDocument, 'vertices' | 'walls' | 'constraints'>,
  movedEntityIds: ReadonlySet<string>,
  maxIterations = 10,
): TopologyMutations {
  if (document.constraints.length === 0) {
    return { addVertices: [], addWalls: [], updateVertices: [], updateOpenings: [], removeWallIds: [], removeVertexIds: [] };
  }

  // Build a set of all constraint IDs that involve moved entities
  const activeConstraintIds = new Set<string>();
  for (const constraint of document.constraints) {
    if (
      movedEntityIds.has(constraint.entityIdA) ||
      (constraint.entityIdB !== null && movedEntityIds.has(constraint.entityIdB)) ||
      (constraint.entityIdC !== null && movedEntityIds.has(constraint.entityIdC))
    ) {
      activeConstraintIds.add(constraint.id);
    }
  }

  if (activeConstraintIds.size === 0) {
    return { addVertices: [], addWalls: [], updateVertices: [], updateOpenings: [], removeWallIds: [], removeVertexIds: [] };
  }

  // Accumulated vertex adjustments across all iterations
  const accumulated = new Map<string, Vec2>();

  // Provisionally updated positions (starting from current document state)
  const currentPositions = new Map<string, Vec2>();
  for (const v of document.vertices) {
    currentPositions.set(v.id, { x: v.x, y: v.y });
  }

  for (let iter = 0; iter < maxIterations; iter++) {
    let anyChange = false;

    for (const constraint of document.constraints) {
      if (!activeConstraintIds.has(constraint.id)) continue;

      const { kind, entityIdA, entityIdB, value } = constraint;

      // Build a snapshot of current positions for this constraint
      // using a document-like view with the accumulated positions
      const workingDocument = {
        vertices: document.vertices.map((v) => ({
          ...v,
          x: currentPositions.get(v.id)?.x ?? v.x,
          y: currentPositions.get(v.id)?.y ?? v.y,
        })),
        walls: document.walls,
      };

      const segA = resolveEntity(workingDocument, entityIdA);
      if (!segA) continue;

      let result: CheckResult | null = null;

      // Unary constraints
      if (kind === 'horizontal') {
        result = checkHorizontal(segA);
      } else if (kind === 'vertical') {
        result = checkVertical(segA);
      } else if (kind === 'fixedLength' && value !== null) {
        result = checkFixedLength(segA, value);
      } else if (kind === 'fixedAngle' && value !== null) {
        result = checkFixedAngle(segA, value);
      } else if (kind === 'parallel' && entityIdB !== null) {
        const segB = resolveEntity(workingDocument, entityIdB);
        if (segB) result = checkParallel(segA, segB);
      } else if (kind === 'perpendicular' && entityIdB !== null) {
        const segB = resolveEntity(workingDocument, entityIdB);
        if (segB) result = checkPerpendicular(segA, segB);
      } else if (kind === 'equalLength' && entityIdB !== null) {
        const segB = resolveEntity(workingDocument, entityIdB);
        if (segB) result = checkEqualLength(segA, segB);
      } else if (kind === 'collinear' && entityIdB !== null) {
        const segB = resolveEntity(workingDocument, entityIdB);
        if (segB) result = checkCollinear(segA, segB);
      } else if (kind === 'coincident' && entityIdB !== null) {
        const segB = resolveEntity(workingDocument, entityIdB);
        if (segB) result = checkCoincident(segA, segB);
      } else if (kind === 'midpoint' && entityIdB !== null) {
        const segB = resolveEntity(workingDocument, entityIdB);
        if (segB) result = checkMidpoint(segA, segB);
      }

      if (result && !result.satisfied) {
        for (const [vid, pos] of result.adjustments) {
          currentPositions.set(vid, { ...pos });
          accumulated.set(vid, { ...pos });
        }
        anyChange = true;
      }
    }

    if (!anyChange) break;
  }

  // Build vertex updates from accumulated adjustments
  const updateVertices: TopologyMutations['updateVertices'] = [];
  for (const [id, pos] of accumulated) {
    const orig = document.vertices.find((v) => v.id === id);
    if (orig && (Math.abs(orig.x - pos.x) > 1e-9 || Math.abs(orig.y - pos.y) > 1e-9)) {
      updateVertices.push({ id, x: pos.x, y: pos.y });
    }
  }

  return {
    addVertices: [],
    addWalls: [],
    updateVertices,
    updateOpenings: [],
    removeWallIds: [],
    removeVertexIds: [],
  };
}

/**
 * Check whether a single constraint is satisfied given the current document state.
 * Returns `true` if satisfied (or if the constraint cannot be evaluated), `false` otherwise.
 */
export function checkConstraint(
  document: Pick<ProjectDocument, 'vertices' | 'walls' | 'constraints'>,
  constraint: Constraint,
): boolean {
  const workingDocument = {
    vertices: document.vertices.map((v) => ({ ...v })),
    walls: document.walls,
  };

  const segA = resolveEntity(workingDocument, constraint.entityIdA);
  if (!segA) return true;

  let result: CheckResult | null = null;

  if (constraint.kind === 'horizontal') {
    result = checkHorizontal(segA);
  } else if (constraint.kind === 'vertical') {
    result = checkVertical(segA);
  } else if (constraint.kind === 'fixedLength' && constraint.value !== null) {
    result = checkFixedLength(segA, constraint.value);
  } else if (constraint.kind === 'fixedAngle' && constraint.value !== null) {
    result = checkFixedAngle(segA, constraint.value);
  } else if ((constraint.kind === 'parallel' || constraint.kind === 'perpendicular' || constraint.kind === 'equalLength' || constraint.kind === 'collinear' || constraint.kind === 'coincident' || constraint.kind === 'midpoint') && constraint.entityIdB !== null) {
    const segB = resolveEntity(workingDocument, constraint.entityIdB);
    if (!segB) return true;
    if (constraint.kind === 'parallel') {
      result = checkParallel(segA, segB);
    } else if (constraint.kind === 'perpendicular') {
      result = checkPerpendicular(segA, segB);
    } else if (constraint.kind === 'equalLength') {
      result = checkEqualLength(segA, segB);
    } else if (constraint.kind === 'collinear') {
      result = checkCollinear(segA, segB);
    } else if (constraint.kind === 'coincident') {
      result = checkCoincident(segA, segB);
    } else if (constraint.kind === 'midpoint') {
      result = checkMidpoint(segA, segB);
    }
  }

  return result ? result.satisfied : true;
}
