import type { ProjectDocument } from '../domain/model';
import type { Vec2 } from './vector';

export interface DerivedRoom {
  layerId: string;
  wallIds: string[];
  points: Vec2[];
}

export function deriveClosedRooms(document: Pick<ProjectDocument, 'vertices' | 'walls'>, layerId: string): DerivedRoom[] {
  const vertices = new Map(document.vertices.filter((vertex) => vertex.layerId === layerId).map((vertex) => [vertex.id, vertex]));
  const walls = document.walls.filter((wall) => wall.layerId === layerId && vertices.has(wall.startVertexId) && vertices.has(wall.endVertexId));
  const adjacency = new Map<string, { vertexId: string; wallId: string }[]>();
  for (const wall of walls) {
    adjacency.set(wall.startVertexId, [...(adjacency.get(wall.startVertexId) ?? []), { vertexId: wall.endVertexId, wallId: wall.id }]);
    adjacency.set(wall.endVertexId, [...(adjacency.get(wall.endVertexId) ?? []), { vertexId: wall.startVertexId, wallId: wall.id }]);
  }

  const rooms: DerivedRoom[] = [];
  const visited = new Set<string>();
  for (const wall of walls) {
    if (visited.has(wall.id)) continue;
    const componentWalls: string[] = [];
    const componentVertices = new Set<string>();
    const pending = [wall.startVertexId];
    while (pending.length) {
      const vertexId = pending.pop()!;
      if (componentVertices.has(vertexId)) continue;
      componentVertices.add(vertexId);
      for (const edge of adjacency.get(vertexId) ?? []) {
        componentWalls.push(edge.wallId);
        pending.push(edge.vertexId);
      }
    }
    const uniqueWalls = [...new Set(componentWalls)];
    uniqueWalls.forEach((id) => visited.add(id));
    if (componentVertices.size < 3 || uniqueWalls.length !== componentVertices.size || [...componentVertices].some((id) => adjacency.get(id)?.length !== 2)) continue;

    const firstVertex = wall.startVertexId;
    const points: Vec2[] = [];
    const wallIds: string[] = [];
    let current = firstVertex;
    let previousWall: string | null = null;
    do {
      const vertex = vertices.get(current)!;
      points.push({ x: vertex.x, y: vertex.y });
      const next = adjacency.get(current)!.find((edge) => edge.wallId !== previousWall);
      if (!next) break;
      wallIds.push(next.wallId);
      previousWall = next.wallId;
      current = next.vertexId;
    } while (current !== firstVertex && wallIds.length <= uniqueWalls.length);
    if (current === firstVertex && wallIds.length === uniqueWalls.length && Math.abs(polygonArea(points)) > 1e-8) rooms.push({ layerId, wallIds, points });
  }
  return rooms;
}

export function pointInPolygon(point: Vec2, polygon: readonly Vec2[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[index];
    const b = polygon[previous];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function polygonArea(points: readonly Vec2[]): number {
  return points.reduce((area, point, index) => {
    const next = points[(index + 1) % points.length];
    return area + point.x * next.y - next.x * point.y;
  }, 0) / 2;
}

function segmentIntersectionParameter(from: Vec2, to: Vec2, a: Vec2, b: Vec2): number | null {
  const ray = { x: to.x - from.x, y: to.y - from.y };
  const edge = { x: b.x - a.x, y: b.y - a.y };
  const denominator = ray.x * edge.y - ray.y * edge.x;
  if (Math.abs(denominator) < 1e-9) return null;
  const offset = { x: a.x - from.x, y: a.y - from.y };
  const t = (offset.x * edge.y - offset.y * edge.x) / denominator;
  const u = (offset.x * ray.y - offset.y * ray.x) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

export function cameraSideHiddenWallIds(rooms: readonly DerivedRoom[], camera: Vec2, target: Vec2): string[] {
  const room = rooms.find((entry) => pointInPolygon(target, entry.points));
  if (!room) return [];
  const hits = room.points.flatMap((point, index) => {
    const t = segmentIntersectionParameter(camera, target, point, room.points[(index + 1) % room.points.length]);
    return t === null ? [] : [{ wallId: room.wallIds[index], t }];
  });
  if (!hits.length) return [];
  const closest = Math.min(...hits.map((hit) => hit.t));
  return [...new Set(hits.filter((hit) => Math.abs(hit.t - closest) < 1e-7).map((hit) => hit.wallId))];
}
