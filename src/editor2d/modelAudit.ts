import { indexProjectDocument } from '../domain/documentIndexes';
import type { ProjectDocument } from '../domain/model';
import { findOverlappingWalls } from './topologyEditing';

const ORTHO_TOLERANCE_DEG = 2;
const LOOP_CLOSE_TOLERANCE = 0.05;

export type IssueCode =
  | 'overlapping-walls'
  | 'zero-area-room'
  | 'orphan-vertex'
  | 'near-ortho-wall'
  | 'opening-at-join'
  | 'unclosed-loop';

export interface ModelIssue {
  code: IssueCode;
  severity: 'error' | 'warning' | 'info';
  message: string;
  entityIds: string[];
  layerId: string;
  fix?: { description: string };
}

export interface AuditResult {
  issues: ModelIssue[];
  totalErrors: number;
  totalWarnings: number;
  totalInfos: number;
}

function detectOverlappingWalls(document: ProjectDocument): ModelIssue[] {
  const issues: ModelIssue[] = [];
  const overlaps = findOverlappingWalls(document);
  for (const { wallId1, wallId2 } of overlaps) {
    const wall = document.walls.find((w) => w.id === wallId1);
    issues.push({
      code: 'overlapping-walls',
      severity: 'error',
      message: `Overlapping walls: ${wallId1} and ${wallId2} occupy the same segment`,
      entityIds: [wallId1, wallId2],
      layerId: wall?.layerId ?? '',
      fix: { description: 'Merge or delete one of the overlapping walls' },
    });
  }
  return issues;
}

function detectOrphanVertices(document: ProjectDocument): ModelIssue[] {
  const usedIds = new Set<string>();
  for (const wall of document.walls) {
    usedIds.add(wall.startVertexId);
    usedIds.add(wall.endVertexId);
  }
  const issues: ModelIssue[] = [];
  for (const vertex of document.vertices) {
    if (!usedIds.has(vertex.id)) {
      issues.push({
        code: 'orphan-vertex',
        severity: 'warning',
        message: `Orphan vertex at (${vertex.x.toFixed(3)}, ${vertex.y.toFixed(3)})`,
        entityIds: [vertex.id],
        layerId: vertex.layerId,
        fix: { description: 'Delete the orphan vertex' },
      });
    }
  }
  return issues;
}

function detectZeroAreaRooms(document: ProjectDocument): ModelIssue[] {
  const issues: ModelIssue[] = [];
  for (const room of document.rooms) {
    if (room.wallIds.length < 3) {
      issues.push({
        code: 'zero-area-room',
        severity: 'error',
        message: `Room "${room.name}" has ${room.wallIds.length} wall(s); minimum is 3`,
        entityIds: [room.id],
        layerId: room.layerId,
        fix: { description: 'Delete or redraw the room' },
      });
    }
  }
  return issues;
}

function detectNearOrthoWalls(document: ProjectDocument): ModelIssue[] {
  const issues: ModelIssue[] = [];
  const indexes = indexProjectDocument(document);
  const toleranceRad = ORTHO_TOLERANCE_DEG * Math.PI / 180;
  for (const wall of document.walls) {
    const start = indexes.verticesById.get(wall.startVertexId);
    const end = indexes.verticesById.get(wall.endVertexId);
    if (!start || !end) continue;
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const normalized = ((angle % (Math.PI / 2)) + (Math.PI / 2)) % (Math.PI / 2);
    const distFromOrtho = Math.min(normalized, Math.PI / 2 - normalized);
    if (distFromOrtho > 0.001 && distFromOrtho < toleranceRad) {
      const deg = angle * 180 / Math.PI;
      issues.push({
        code: 'near-ortho-wall',
        severity: 'info',
        message: `Wall is nearly orthogonal (${deg.toFixed(1)}°)`,
        entityIds: [wall.id],
        layerId: wall.layerId,
        fix: { description: 'Snap to nearest orthogonal angle' },
      });
    }
  }
  return issues;
}

function detectOpeningsAtJoins(document: ProjectDocument): ModelIssue[] {
  const issues: ModelIssue[] = [];
  const indexes = indexProjectDocument(document);
  for (const wall of document.walls) {
    const start = indexes.verticesById.get(wall.startVertexId);
    const end = indexes.verticesById.get(wall.endVertexId);
    if (!start || !end) continue;
    for (const opening of indexes.openingsByWallId.get(wall.id) ?? []) {
      if (opening.offset < 0.01 || opening.offset + opening.width > Math.hypot(end.x - start.x, end.y - start.y) - 0.01) {
        issues.push({
          code: 'opening-at-join',
          severity: 'warning',
          message: `Opening at wall join`,
          entityIds: [opening.id, wall.id],
          layerId: wall.layerId,
          fix: { description: 'Move the opening away from the wall end' },
        });
      }
    }
  }
  return issues;
}

function detectUnclosedLoops(document: ProjectDocument): ModelIssue[] {
  const issues: ModelIssue[] = [];
  const indexes = indexProjectDocument(document);
  const vertexUseCount = new Map<string, number>();
  for (const wall of document.walls) {
    vertexUseCount.set(wall.startVertexId, (vertexUseCount.get(wall.startVertexId) ?? 0) + 1);
    vertexUseCount.set(wall.endVertexId, (vertexUseCount.get(wall.endVertexId) ?? 0) + 1);
  }
  // Check endpoint vertices that are only used once
  for (const wall of document.walls) {
    for (const vid of [wall.startVertexId, wall.endVertexId]) {
      if ((vertexUseCount.get(vid) ?? 0) === 1) {
        const v = indexes.verticesById.get(vid);
        if (!v) continue;
        // Check if there's a nearby vertex
        let hasNearby = false;
        for (const otherV of document.vertices) {
          if (otherV.id === vid) continue;
          const dx = otherV.x - v.x;
          const dy = otherV.y - v.y;
          if (Math.hypot(dx, dy) < LOOP_CLOSE_TOLERANCE) {
            hasNearby = true;
            break;
          }
        }
        if (!hasNearby) {
          issues.push({
            code: 'unclosed-loop',
            severity: 'warning',
            message: `Dangling wall endpoint at (${v.x.toFixed(3)}, ${v.y.toFixed(3)})`,
            entityIds: [vid, wall.id],
            layerId: wall.layerId,
            fix: { description: 'Extend or join this endpoint to close the loop' },
          });
        }
      }
    }
  }
  return issues;
}

export function auditModel(document: ProjectDocument): AuditResult {
  const issues: ModelIssue[] = [
    ...detectOverlappingWalls(document),
    ...detectOrphanVertices(document),
    ...detectZeroAreaRooms(document),
    ...detectNearOrthoWalls(document),
    ...detectOpeningsAtJoins(document),
    ...detectUnclosedLoops(document),
  ];
  const totalErrors = issues.filter((i) => i.severity === 'error').length;
  const totalWarnings = issues.filter((i) => i.severity === 'warning').length;
  const totalInfos = issues.filter((i) => i.severity === 'info').length;
  return { issues, totalErrors, totalWarnings, totalInfos };
}
