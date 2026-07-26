import type { ProjectDocument, SectionLine, Elevation } from '../domain/model';
import { indexProjectDocument } from '../domain/documentIndexes';
import { classifyPointInPolygon } from '../geometry/regionGeometry';

export interface SectionCutElement {
  kind: 'wall-cut' | 'wall-background' | 'slab-cut' | 'roof-cut' | 'opening-void' | 'stair-cut' | 'column-cut' | 'beam-cut';
  offsetX: number;    // offset along section line in metres
  baseElevation: number;
  width: number;      // thickness visible in section (m)
  height: number;     // vertical extent (m)
  label?: string;
}

export interface SectionCutResult {
  elements: SectionCutElement[];
  levelDatums: { elevation: number; label: string }[];
  label: string;
  totalWidth: number;   // total section line length (m)
  maxElevation: number;
  minElevation: number;
}

export interface ElevationViewResult {
  // Simplified — returns SVG string directly
  svg: string;
  label: string;
}

// Line segment intersection helper
function lineSegmentIntersection(
  p1x: number, p1y: number, p2x: number, p2y: number,
  p3x: number, p3y: number, p4x: number, p4y: number,
): { x: number; y: number; t: number } | null {
  const d1x = p2x - p1x, d1y = p2y - p1y;
  const d2x = p4x - p3x, d2y = p4y - p3y;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((p3x - p1x) * d2y - (p3y - p1y) * d2x) / denom;
  const u = ((p3x - p1x) * d1y - (p3y - p1y) * d1x) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: p1x + t * d1x, y: p1y + t * d1y, t };
}

// Project a point onto the section line, returning offset along it
function projectPointOnSectionLine(
  px: number, py: number,
  sx: number, sy: number, ex: number, ey: number,
): number {
  const dx = ex - sx, dy = ey - sy;
  const len = Math.hypot(dx, dy);
  if (len < 1e-12) return 0;
  return ((px - sx) * dx + (py - sy) * dy) / len;
}

// Distance from a point to the section line
function pointDistanceToSectionLine(
  px: number, py: number,
  sx: number, sy: number, ex: number, ey: number,
): number {
  const dx = ex - sx, dy = ey - sy;
  const len = Math.hypot(dx, dy);
  if (len < 1e-12) return Math.hypot(px - sx, py - sy);
  return Math.abs(dy * px - dx * py + ex * sy - ey * sx) / len;
}

export function deriveSectionCut(
  document: ProjectDocument,
  sectionLine: SectionLine,
): SectionCutResult {
  const { startX: sx, startY: sy, endX: ex, endY: ey, cutDepth, name, showBackground } = sectionLine;
  const totalWidth = Math.hypot(ex - sx, ey - sy);
  if (totalWidth < 1e-9) {
    return { elements: [], levelDatums: [], label: name, totalWidth: 0, maxElevation: 0, minElevation: 0 };
  }

  const indexes = indexProjectDocument(document);
  const layersById = new Map(document.layers.map((layer) => [layer.id, layer]));
  const elements: SectionCutElement[] = [];
  // Physical entity placement uses the owning layer's elevation (matching 3D).
  // Level datums are reserved for annotation only and read directly from `level.datumElevation`.
  const layerElevations = new Map<string, number>();
  const maxLevelElevation = document.levels.length > 0
    ? Math.max(...document.levels.map((l) => l.datumElevation))
    : 0;

  // Collect owning-layer elevations for physical entities
  for (const layer of document.layers) {
    layerElevations.set(layer.id, layer.elevation);
  }

  // Find walls intersecting the section line
  const cutWallIds = new Set<string>();
  for (const wall of document.walls) {
    const startV = indexes.verticesById.get(wall.startVertexId);
    const endV = indexes.verticesById.get(wall.endVertexId);
    if (!startV || !endV) continue;

    const intersection = lineSegmentIntersection(sx, sy, ex, ey, startV.x, startV.y, endV.x, endV.y);
    if (!intersection) continue;

    const offsetX = projectPointOnSectionLine(intersection.x, intersection.y, sx, sy, ex, ey);
    const wallLayer = layersById.get(wall.layerId);
    const baseElev = wallLayer ? (layerElevations.get(wallLayer.id) ?? 0) : 0;
    const wallAngle = Math.atan2(endV.y - startV.y, endV.x - startV.x);
    const sectionAngle = Math.atan2(ey - sy, ex - sx);
    let angleDiff = Math.abs(wallAngle - sectionAngle);
    // Get the acute angle
    angleDiff = Math.min(angleDiff, Math.PI - angleDiff);
    const isDirectCut = Math.abs(Math.sin(angleDiff)) > 0.2;

    // Only show background walls if showBackground is true
    if (!isDirectCut) {
      if (showBackground) {
        elements.push({
          kind: 'wall-background',
          offsetX,
          baseElevation: baseElev,
          width: 0.1,
          height: Math.min(wall.height, cutDepth),
          label: '',
        });
      }
      continue;
    }

    cutWallIds.add(wall.id);

    // Check for openings at this wall cut point
    const wallOpenings = indexes.openingsByWallId.get(wall.id) ?? [];
    const cutTOffset = Math.hypot(intersection.x - startV.x, intersection.y - startV.y);

    // If there's an opening at the cut point, split the wall element
    let hasOpeningAtCut = false;
    for (const opening of wallOpenings) {
      if (cutTOffset >= opening.offset - 0.05 && cutTOffset <= opening.offset + opening.width + 0.05) {
        hasOpeningAtCut = true;
        // Show sill below the opening
        if (opening.sillHeight > 0.01) {
          elements.push({
            kind: 'wall-cut',
            offsetX,
            baseElevation: baseElev,
            width: wall.thickness,
            height: opening.sillHeight,
            label: '',
          });
        }
        // Opening void
        elements.push({
          kind: 'opening-void',
          offsetX,
          baseElevation: baseElev + opening.sillHeight,
          width: wall.thickness + 0.05,
          height: opening.height,
          label: opening.kind === 'door' ? 'D' : 'W',
        });
        // Lintel above the opening
        elements.push({
          kind: 'wall-cut',
          offsetX,
          baseElevation: baseElev + opening.sillHeight + opening.height,
          width: wall.thickness,
          height: Math.min(wall.height, cutDepth) - opening.sillHeight - opening.height,
          label: '',
        });
        break;
      }
    }

    if (!hasOpeningAtCut) {
      elements.push({
        kind: 'wall-cut',
        offsetX,
        baseElevation: baseElev,
        width: wall.thickness,
        height: Math.min(wall.height, cutDepth),
        label: '',
      });
    }
  }

  // Find slabs crossing the section line
  for (const slab of document.slabs) {
    const layer = layersById.get(slab.layerId);
    const baseElev = layer ? (layerElevations.get(slab.layerId) ?? 0) + slab.elevation : 0;
    const openingBounds = slab.openings.map((opening) => ({
      opening,
      minX: Math.min(...opening.map((point) => point.x)), maxX: Math.max(...opening.map((point) => point.x)),
      minY: Math.min(...opening.map((point) => point.y)), maxY: Math.max(...opening.map((point) => point.y)),
    }));

    const crossings = [0, 1];
    for (const ring of [slab.vertices, ...slab.openings]) {
      for (let index = 0; index < ring.length; index += 1) {
        const start = ring[index];
        const end = ring[(index + 1) % ring.length];
        const intersection = lineSegmentIntersection(sx, sy, ex, ey, start.x, start.y, end.x, end.y);
        if (intersection) crossings.push(intersection.t);
      }
    }
    crossings.sort((a, b) => a - b);
    const uniqueCrossings = crossings.filter((value, index) => index === 0 || Math.abs(value - crossings[index - 1]) > 1e-9);
    for (let index = 0; index < uniqueCrossings.length - 1; index += 1) {
      const startT = uniqueCrossings[index];
      const endT = uniqueCrossings[index + 1];
      if (endT - startT <= 1e-9) continue;
      const middleT = (startT + endT) / 2;
      const middle = { x: sx + (ex - sx) * middleT, y: sy + (ey - sy) * middleT };
      const inOuterRing = classifyPointInPolygon(middle, slab.vertices) !== 'outside';
      const inOpening = openingBounds.some((bounds) => middle.x >= bounds.minX && middle.x <= bounds.maxX && middle.y >= bounds.minY && middle.y <= bounds.maxY
        && classifyPointInPolygon(middle, bounds.opening) !== 'outside');
      if (!inOuterRing || inOpening) continue;
      elements.push({
        kind: 'slab-cut',
        offsetX: middleT * totalWidth,
        baseElevation: baseElev,
        width: (endT - startT) * totalWidth,
        height: slab.thickness,
        label: '',
      });
    }
  }

  // Find stairs near the section line (by checking bounding area)
  for (const stair of document.stairs) {
    const layer = layersById.get(stair.layerId);
    const baseElev = layer ? (layerElevations.get(stair.layerId) ?? 0) : 0;
    const stairMidX = (stair.startX + stair.endX) / 2;
    const stairMidY = (stair.startY + stair.endY) / 2;
    const dist = pointDistanceToSectionLine(stairMidX, stairMidY, sx, sy, ex, ey);
    if (dist < 3) { // within 3m of the section line
      const offsetX = projectPointOnSectionLine(stairMidX, stairMidY, sx, sy, ex, ey);
      elements.push({
        kind: 'stair-cut',
        offsetX,
        baseElevation: baseElev,
        width: stair.width,
        height: Math.min(stair.totalRise, cutDepth),
        label: '',
      });
    }
  }

  // Find roofs near the section line
  for (const roof of document.roofs) {
    const layer = layersById.get(roof.layerId);
    const baseElev = layer ? (layerElevations.get(roof.layerId) ?? 0) + roof.elevation : 0;
    // Check if any roof edge intersects the section line
    for (let i = 0; i < roof.vertices.length; i++) {
      const vi = roof.vertices[i];
      const vj = roof.vertices[(i + 1) % roof.vertices.length];
      const intersection = lineSegmentIntersection(sx, sy, ex, ey, vi.x, vi.y, vj.x, vj.y);
      if (intersection) {
        const offsetX = projectPointOnSectionLine(intersection.x, intersection.y, sx, sy, ex, ey);
        const roofHeight = roof.roofType === 'flat' ? roof.thickness : Math.min(roof.thickness + Math.tan(roof.pitch * Math.PI / 180) * 2, cutDepth);
        elements.push({
          kind: 'roof-cut',
          offsetX,
          baseElevation: baseElev,
          width: 0.2,
          height: roofHeight,
          label: `${roof.roofType} roof`,
        });
      }
    }
  }

  // Find columns near the section line
  for (const column of document.columns) {
    const layer = layersById.get(column.layerId);
    const baseElev = layer ? (layerElevations.get(column.layerId) ?? 0) : 0;
    const dist = pointDistanceToSectionLine(column.x, column.y, sx, sy, ex, ey);
    if (dist < 0.5) {
      const offsetX = projectPointOnSectionLine(column.x, column.y, sx, sy, ex, ey);
      const colWidth = column.shape === 'circular' ? column.radius * 2 : column.width;
      elements.push({
        kind: 'column-cut',
        offsetX,
        baseElevation: baseElev,
        width: colWidth,
        height: Math.min(column.height, cutDepth),
        label: '',
      });
    }
  }

  // Find beams near the section line
  for (const beam of document.beams) {
    const beamMidX = (beam.startX + beam.endX) / 2;
    const beamMidY = (beam.startY + beam.endY) / 2;
    const dist = pointDistanceToSectionLine(beamMidX, beamMidY, sx, sy, ex, ey);
    if (dist < 0.5) {
      const offsetX = projectPointOnSectionLine(beamMidX, beamMidY, sx, sy, ex, ey);
      const layer = layersById.get(beam.layerId);
      const baseElev = layer ? (layerElevations.get(beam.layerId) ?? 0) + beam.elevation : 0;
      elements.push({
        kind: 'beam-cut',
        offsetX,
        baseElevation: baseElev,
        width: beam.width,
        height: beam.depth,
        label: '',
      });
    }
  }

  // Sort by offsetX
  elements.sort((a, b) => a.offsetX - b.offsetX);

  // Compute elevations
  const maxElev = Math.max(maxLevelElevation + 3, ...elements.map((e) => e.baseElevation + e.height), 0);
  const minElev = Math.min(0, ...elements.map((e) => e.baseElevation));

  // Level datums
  const levelDatums = document.levels
    .filter((l) => l.datumElevation <= maxElev)
    .map((l) => ({ elevation: l.datumElevation, label: l.name }));

  return { elements, levelDatums, label: name, totalWidth, maxElevation: maxElev, minElevation: minElev };
}

export function renderSectionToSvg(result: SectionCutResult): string {
  const { elements, levelDatums, label, totalWidth, maxElevation, minElevation } = result;
  if (totalWidth < 1e-9) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><text x="10" y="50" font-family="sans-serif" font-size="5">No section cut data</text></svg>`;
  }

  // SVG layout: viewBox in metres, 1 metre = 100px
  const scale = 100; // px per metre
  const margin = 30; // px
  const viewH = (maxElevation - minElevation) * scale + margin * 2;
  const viewW = totalWidth * scale + margin * 2;

  function toSvgX(offsetX: number): number {
    return margin + offsetX * scale;
  }
  function toSvgY(elev: number): number {
    return margin + (maxElevation - elev) * scale;
  }

  // Build SVG parts
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewW} ${viewH}" font-family="sans-serif">`);

  // Background
  parts.push(`<rect x="0" y="0" width="${viewW}" height="${viewH}" fill="#f8f8f6"/>`);

  // Level datums
  let lastY = Infinity;
  for (const dl of [...levelDatums].sort((a, b) => b.elevation - a.elevation)) {
    const y = toSvgY(dl.elevation);
    if (Math.abs(y - lastY) < 5) continue;
    lastY = y;
    parts.push(`<line x1="${margin - 5}" y1="${y}" x2="${viewW - margin + 5}" y2="${y}" stroke="#999" stroke-width="0.3" stroke-dasharray="4,3"/>`);
    parts.push(`<text x="${margin - 8}" y="${y + 2}" text-anchor="end" font-size="3" fill="#666">${dl.label} ${dl.elevation.toFixed(2)}m</text>`);
  }

  // Elements
  for (const el of elements) {
    const x = toSvgX(el.offsetX) - el.width * scale / 2;
    const y = toSvgY(el.baseElevation + el.height);
    const w = el.width * scale;
    const h = el.height * scale;
    if (h < 0.5) continue;

    switch (el.kind) {
      case 'wall-cut': {
        parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#d4dcd6" stroke="#314a40" stroke-width="0.5"/>`);
        // Add diagonal hatch pattern
        parts.push(`<defs><pattern id="hatch-cut" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="4" stroke="#314a40" stroke-width="0.2" opacity="0.3"/></pattern></defs>`);
        parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#hatch-cut)"/>`);
        break;
      }
      case 'wall-background': {
        parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#aaa" stroke-width="0.3" stroke-dasharray="2,2"/>`);
        break;
      }
      case 'slab-cut': {
        parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#b8c9b8" stroke="#314a40" stroke-width="0.5"/>`);
        break;
      }
      case 'roof-cut': {
        parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#d4c8b0" stroke="#8a7a6a" stroke-width="0.5" stroke-dasharray="1,0.8"/>`);
        if (el.label) {
          parts.push(`<text x="${x + w / 2}" y="${y - 1}" text-anchor="middle" font-size="2" fill="#8a7a6a">${el.label}</text>`);
        }
        break;
      }
      case 'opening-void': {
        parts.push(`<rect x="${x}" y="${y}" width="${Math.max(w, scale * 0.05)}" height="${h}" fill="white" stroke="#c15e3e" stroke-width="0.4"/>`);
        // Diagonal lines for void
        if (h > 5 && w > 3) {
          parts.push(`<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y + h}" stroke="#c15e3e" stroke-width="0.2" stroke-dasharray="1,1"/>`);
          parts.push(`<line x1="${x + w}" y1="${y}" x2="${x}" y2="${y + h}" stroke="#c15e3e" stroke-width="0.2" stroke-dasharray="1,1"/>`);
        }
        if (el.label) {
          parts.push(`<text x="${x + w / 2}" y="${y + h / 2 + 1.5}" text-anchor="middle" font-size="3" fill="#c15e3e">${el.label}</text>`);
        }
        break;
      }
      case 'stair-cut': {
        parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#e8e0d8" stroke="#8a7a6a" stroke-width="0.4"/>`);
        break;
      }
      case 'column-cut': {
        parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#c8c8d0" stroke="#606070" stroke-width="0.4"/>`);
        break;
      }
      case 'beam-cut': {
        parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#d0d0d8" stroke="#606070" stroke-width="0.4" stroke-dasharray="3,2"/>`);
        break;
      }
    }
  }

  // Ground line
  parts.push(`<line x1="${margin}" y1="${toSvgY(0)}" x2="${viewW - margin}" y2="${toSvgY(0)}" stroke="#333" stroke-width="0.6"/>`);

  // Title
  parts.push(`<text x="${viewW / 2}" y="${viewH - 5}" text-anchor="middle" font-size="4" fill="#333" font-weight="bold">${label}</text>`);

  // Scale bar
  const scaleBarX = margin + 10;
  const scaleBarY = viewH - 15;
  const scaleBarW = 20;
  parts.push(`<line x1="${scaleBarX}" y1="${scaleBarY}" x2="${scaleBarX + scaleBarW}" y2="${scaleBarY}" stroke="#333" stroke-width="0.5"/>`);
  parts.push(`<text x="${scaleBarX + scaleBarW / 2}" y="${scaleBarY - 2}" text-anchor="middle" font-size="2.5" fill="#333">${(scaleBarW / scale).toFixed(1)}m</text>`);

  parts.push('</svg>');
  return parts.join('\n');
}

export function deriveElevationView(
  document: ProjectDocument,
  elevation: Elevation,
): ElevationViewResult {
  const { viewpointX, viewpointY, direction, viewWidth, viewHeight, name } = elevation;
  const dirRad = direction * Math.PI / 180;
  const viewDirX = Math.cos(dirRad);
  const viewDirY = Math.sin(dirRad);
  // Perpendicular direction (horizontal in the elevation)
  const perpX = -viewDirY;
  const perpY = viewDirX;

  const indexes = indexProjectDocument(document);

  // Collect level datums
  const levelDatums = document.levels
    .filter((l) => l.datumElevation <= viewHeight)
    .sort((a, b) => a.datumElevation - b.datumElevation);

  // For each wall, project its face
  // We look at wall center and check if it's in view
  const wallFaces: { x: number; width: number; baseElev: number; height: number; distAlongView: number; color: string; openings: { x: number; h: number; w: number }[] }[] = [];

  for (const wall of document.walls) {
    const startV = indexes.verticesById.get(wall.startVertexId);
    const endV = indexes.verticesById.get(wall.endVertexId);
    if (!startV || !endV) continue;

    const wallMidX = (startV.x + endV.x) / 2;
    const wallMidY = (startV.y + endV.y) / 2;

    // Distance from viewpoint to wall midpoint, projected onto view direction and perpendicular
    const dx = wallMidX - viewpointX;
    const dy = wallMidY - viewpointY;
    const distAlongView = dx * viewDirX + dy * viewDirY;
    const distPerp = dx * perpX + dy * perpY;

    // Only include walls in front of the viewpoint and within the view width
    if (distAlongView < 0 || Math.abs(distPerp) > viewWidth / 2) continue;
    // Skip walls too far away
    if (distAlongView > viewWidth * 2) continue;

    // Project the wall endpoints onto the elevation perpendicular axis
    const startPerp = (startV.x - viewpointX) * perpX + (startV.y - viewpointY) * perpY;
    const endPerp = (endV.x - viewpointX) * perpX + (endV.y - viewpointY) * perpY;
    const faceX = Math.min(startPerp, endPerp) + viewWidth / 2;
    const faceW = Math.abs(startPerp - endPerp);

    if (faceW < 0.05) continue;

    const layer = document.layers.find((l) => l.id === wall.layerId);
    // Physical entity placement uses the owning layer's elevation (matching 3D and deriveSectionCut).
    const baseElev = layer ? layer.elevation : 0;

    // Check openings on this wall
    const wallOpenings = indexes.openingsByWallId.get(wall.id) ?? [];
    const wallLen = Math.hypot(endV.x - startV.x, endV.y - startV.y);

    // We need to project openings onto the perpendicular axis too
    const openingRects: { x: number; h: number; w: number }[] = [];
    for (const opening of wallOpenings) {
      const oRatio = opening.offset / Math.max(wallLen, 0.01);
      const oEndRatio = (opening.offset + opening.width) / Math.max(wallLen, 0.01);
      const oStartPerp = startPerp + (endPerp - startPerp) * oRatio;
      const oEndPerp = startPerp + (endPerp - startPerp) * oEndRatio;
      openingRects.push({
        x: Math.min(oStartPerp, oEndPerp) + viewWidth / 2,
        w: Math.abs(oStartPerp - oEndPerp),
        h: opening.height,
      });
    }

    wallFaces.push({
      x: faceX,
      width: faceW,
      baseElev,
      height: Math.min(wall.height, viewHeight),
      distAlongView,
      color: '#e0e8e0',
      openings: openingRects,
    });
  }

  // Generate SVG
  const scale = 80; // px per metre
  const margin = 30;
  const svgW = viewWidth * scale + margin * 2;
  const svgH = viewHeight * scale + margin * 2;

  function toSvgX(x: number): number {
    return margin + x * scale;
  }
  function toSvgY(elev: number): number {
    return margin + (Math.max(viewHeight, 1) - elev) * scale;
  }

  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" font-family="sans-serif">`);
  parts.push(`<rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#f8f8f6"/>`);

  // Level datum lines
  for (const dl of levelDatums) {
    const y = toSvgY(dl.datumElevation);
    parts.push(`<line x1="${margin}" y1="${y}" x2="${svgW - margin}" y2="${y}" stroke="#999" stroke-width="0.3" stroke-dasharray="4,3"/>`);
    parts.push(`<text x="${svgW - margin + 2}" y="${y + 2}" font-size="3" fill="#666">${dl.name} ${dl.datumElevation.toFixed(2)}m</text>`);
  }

  // Ground line at elevation 0
  parts.push(`<line x1="${margin}" y1="${toSvgY(0)}" x2="${svgW - margin}" y2="${toSvgY(0)}" stroke="#333" stroke-width="0.6"/>`);

  // Sort wall faces by distance along view direction (front to back)
  wallFaces.sort((a, b) => a.distAlongView - b.distAlongView);

  // Draw wall faces
  for (const face of wallFaces) {
    const x = toSvgX(face.x);
    const y = toSvgY(face.baseElev + face.height);
    const w = Math.max(face.width * scale, 2); // projected facade width, minimum 2px
    const h = face.height * scale;

    parts.push(`<rect x="${x - w / 2}" y="${y}" width="${w}" height="${h}" fill="${face.color}" stroke="#314a40" stroke-width="0.4"/>`);

    // Draw openings on this face
    for (const opening of face.openings) {
      const ox = margin + opening.x * scale;
      const oy = toSvgY(face.baseElev + opening.h);
      const ow = Math.max(opening.w * scale, 2);
      const oh = opening.h * scale;
      parts.push(`<rect x="${ox}" y="${oy}" width="${ow}" height="${oh}" fill="#c8d8c8" stroke="#314a40" stroke-width="0.3"/>`);
      // Cross for glass
      if (oh > 3 && ow > 3) {
        parts.push(`<line x1="${ox}" y1="${oy}" x2="${ox + ow}" y2="${oy + oh}" stroke="#314a40" stroke-width="0.2"/>`);
        parts.push(`<line x1="${ox + ow}" y1="${oy}" x2="${ox}" y2="${oy + oh}" stroke="#314a40" stroke-width="0.2"/>`);
      }
    }
  }

  // Title
  parts.push(`<text x="${svgW / 2}" y="${svgH - 5}" text-anchor="middle" font-size="4" fill="#333" font-weight="bold">${name}</text>`);

  parts.push('</svg>');
  return { svg: parts.join('\n'), label: name };
}
