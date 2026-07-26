import { indexProjectDocument } from '../domain/documentIndexes';
import type { ProjectDocument } from '../domain/model';
import { doorGeometryBoundsPoints, doorPlanGeometry } from '../geometry/doors';
import { sourceToPlan } from '../geometry/transforms';
import type { Vec2 } from '../geometry/vector';
import { isCurvedWall, pointAtArcT } from '../geometry/arc';
import type { WorldBounds } from './viewport';
import { conservativeTextCorners } from './textBounds';

function rotatedItemCorners(item: ProjectDocument['items'][number]): Vec2[] {
  const cosine = Math.cos(item.transform.rotation);
  const sine = Math.sin(item.transform.rotation);
  return [
    [-item.width / 2, -item.depth / 2],
    [item.width / 2, -item.depth / 2],
    [item.width / 2, item.depth / 2],
    [-item.width / 2, item.depth / 2],
  ].map(([x, y]) => ({
    x: item.transform.x + x * cosine - y * sine,
    y: item.transform.y + x * sine + y * cosine,
  }));
}

export function boundsForDocument(document: ProjectDocument): WorldBounds {
  const points: Vec2[] = document.vertices.map((vertex) => ({ x: vertex.x, y: vertex.y }));
  const indexes = indexProjectDocument(document);
  // Add arc wall bounds (tessellate each curved wall).
  for (const wall of document.walls) {
    if (!isCurvedWall(wall)) continue;
    const start = indexes.verticesById.get(wall.startVertexId);
    const end = indexes.verticesById.get(wall.endVertexId);
    if (!start || !end) continue;
    for (let i = 0; i <= 8; i += 1) {
      const pt = pointAtArcT(wall.curve!, start, end, i / 8);
      points.push(pt);
    }
  }
  document.openings.forEach((opening) => {
    if (opening.kind !== 'door') return;
    const wall = indexes.wallsById.get(opening.wallId);
    const start = wall && indexes.verticesById.get(wall.startVertexId);
    const end = wall && indexes.verticesById.get(wall.endVertexId);
    if (!start || !end) return;
    const geometry = doorPlanGeometry(opening, start, end);
    points.push(...doorGeometryBoundsPoints(geometry, opening.width));
  });
  document.items.forEach((item) => points.push(...rotatedItemCorners(item)));
  document.labels.forEach((label) => points.push(...conservativeTextCorners({ text: label.text, position: label.position, rotation: label.rotation, fontSize: label.fontSize })));
  document.dimensions.forEach((dimension) => points.push(dimension.start, dimension.end));
  document.leaders.forEach((leader) => { for (const p of leader.points) points.push(p); });
  document.markers.forEach((marker) => points.push(marker.position));
  document.revisionClouds.forEach((cloud) => { for (const v of cloud.vertices) points.push(v); });
  document.slabs.forEach((slab) => { for (const vertex of slab.vertices) points.push(vertex); });
  document.zones.forEach((zone) => { if (zone.geometry) for (const vertex of zone.geometry.vertices) points.push(vertex); });
  document.roofs.forEach((roof) => { for (const vertex of roof.vertices) points.push(vertex); });
  document.settings.site.flatPads.forEach((pad) => { for (const vertex of pad.vertices) points.push(vertex); });
  document.backgrounds.forEach((background) => {
    points.push(...[
      { x: 0, y: 0 },
      { x: background.pixelWidth, y: 0 },
      { x: background.pixelWidth, y: background.pixelHeight },
      { x: 0, y: background.pixelHeight },
    ].map((point) => sourceToPlan(point, background)));
  });
  if (!points.length) return { minX: -5, minY: -3, maxX: 5, maxY: 3 };
  return points.reduce<WorldBounds>((bounds, point) => ({
    minX: Math.min(bounds.minX, point.x), minY: Math.min(bounds.minY, point.y),
    maxX: Math.max(bounds.maxX, point.x), maxY: Math.max(bounds.maxY, point.y),
  }), { minX: points[0].x, minY: points[0].y, maxX: points[0].x, maxY: points[0].y });
}
