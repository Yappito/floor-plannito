import type { ProjectDocument } from '../domain/model';
import { indexProjectDocument } from '../domain/documentIndexes';


/**
 * Export a project document to ASCII DXF format.
 * Output is a documented layered subset: walls→LINE/ARC, doors→BLOCK,
 * windows→LINE, items→INSERT, labels→TEXT, columns→CIRCLE/RECT,
 * beams→LINE, slab/zone/site-pad loops→LINE, stairs→LINE, railings→LINE.
 */
export function exportToDxf(document: ProjectDocument): string {
  const lines: string[] = [];
  const p = (...args: (string | number)[]) => { lines.push(...args.map(String)); };
  const n = (value: number) => String(Number(value.toFixed(6)));

  // ── Collect entity layers before writing TABLE ──────────────
  const usedLayers = new Set<string>();
  const layerIdToName = new Map(document.layers.map((l) => [l.id, safeLayerName(l.name)]));
  const getLayer = (layerId: string): string => layerIdToName.get(layerId) ?? '0';

  // Walls use document layer names
  for (const wall of document.walls) {
    usedLayers.add(getLayer(wall.layerId));
  }

  // Doors (always DOORS)
  for (const op of document.openings) {
    if (op.kind === 'door') { usedLayers.add('DOORS'); break; }
  }

  // Windows
  for (const op of document.openings) {
    if (op.kind === 'window') { usedLayers.add('WINDOWS'); break; }
  }

  // Items
  if (document.items.length > 0) usedLayers.add('FURNITURE');

  // Labels / Wiring
  if (document.labels.length > 0 || document.wiringPolylines.length > 0) usedLayers.add('ANNOTATIONS');

  // Columns
  if (document.columns.length > 0) usedLayers.add('COLUMNS');

  // Beams
  if (document.beams.length > 0) usedLayers.add('BEAMS');

  // Slabs
  if (document.slabs.length > 0) usedLayers.add('SLABS');

  // Stairs
  if (document.stairs.length > 0) usedLayers.add('STAIRS');

  // Railings
  if (document.railings.length > 0) usedLayers.add('RAILINGS');

  // Roofs
  if (document.roofs.length > 0) usedLayers.add('ROOFS');

  // Geometric zones / project-global site pads
  if (document.zones.some((zone) => zone.geometry)) usedLayers.add('ZONES');
  if (document.settings.site.flatPads.length > 0) usedLayers.add('SITE-PADS');

  // Ensure at least one layer exists
  if (usedLayers.size === 0) usedLayers.add('0');

  // -- HEADER section --
  p('0', 'SECTION', '2', 'HEADER');
  p('9', '$ACADVER', '1', 'AC1009'); // AutoCAD R12
  p('9', '$INSUNITS', '70', '6'); // Metres
  p('9', '$EXTMIN', '10', '-1000', '20', '-1000', '30', '-1000');
  p('9', '$EXTMAX', '10', '1000', '20', '1000', '30', '1000');
  p('0', 'ENDSEC');

  // -- TABLES section --
  p('0', 'SECTION', '2', 'TABLES');

  // Linetype table
  p('0', 'TABLE', '2', 'LTYPE', '70', '3');
  p('0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0');
  p('0', 'LTYPE', '2', 'DASHED', '70', '0', '3', 'Dashed __ __ __', '72', '65', '73', '2', '40', '10',
    '49', '5', '49', '-5');
  p('0', 'LTYPE', '2', 'DOT', '70', '0', '3', 'Dot . . . .', '72', '65', '73', '2', '40', '5',
    '49', '0', '49', '-5');
  p('0', 'ENDTAB');

  // Layer table — only layers that are actually used
  const sortedLayers = [...usedLayers].sort();
  p('0', 'TABLE', '2', 'LAYER', '70', String(sortedLayers.length));
  for (const name of sortedLayers) {
    p('0', 'LAYER', '2', name, '70', '0', '62', '7', '6', 'CONTINUOUS');
  }
  p('0', 'ENDTAB');

  p('0', 'ENDSEC');

  // -- BLOCKS section --
  p('0', 'SECTION', '2', 'BLOCKS');

  // Door block definition: simple door swing
  p('0', 'BLOCK', '8', 'DOORS', '2', 'DOOR-SWING', '70', '0', '10', '0', '20', '0', '30', '0');
  p('0', 'LINE', '8', '0', '10', '0', '20', '0', '30', '0', '11', '0.8', '21', '0', '31', '0');
  p('0', 'LINE', '8', '0', '10', '0', '20', '0', '30', '0', '11', '0', '21', '0.8', '31', '0');
  p('0', 'ARC', '8', '0', '10', '0', '20', '0', '40', '0.8', '50', '0', '51', '90');
  p('0', 'ENDBLK');

  p('0', 'ENDSEC');

  // -- ENTITIES section --
  p('0', 'SECTION', '2', 'ENTITIES');

  const indexes = indexProjectDocument(document);

  // Resolve owning-layer elevations for entities that carry a relative elevation.
  const layerElevationById = new Map<string, number>();
  for (const layer of document.layers) layerElevationById.set(layer.id, layer.elevation);
  const owningLayerElevation = (layerId: string): number => layerElevationById.get(layerId) ?? 0;

  const emitClosedLoop = (vertices: readonly { x: number; y: number }[], layer: string, elevation: number) => {
    for (let index = 0; index < vertices.length; index += 1) {
      const next = (index + 1) % vertices.length;
      p('0', 'LINE', '8', layer);
      p('10', n(vertices[index].x), '20', n(vertices[index].y), '30', n(elevation));
      p('11', n(vertices[next].x), '21', n(vertices[next].y), '31', n(elevation));
    }
  };

  // Walls
  for (const wall of document.walls) {
    const start = indexes.verticesById.get(wall.startVertexId);
    const end = indexes.verticesById.get(wall.endVertexId);
    if (!start || !end) continue;

    if (wall.curve) {
      // Curved wall: export as ARC entity
      const cx = wall.curve.centerX;
      const cy = wall.curve.centerY;
      const radius = Math.hypot(start.x - cx, start.y - cy);
      const a1 = Math.atan2(start.y - cy, start.x - cx) * 180 / Math.PI;
      const a2 = Math.atan2(end.y - cy, end.x - cx) * 180 / Math.PI;
      const sweep = wall.curve.sweep;
      // DXF ARC goes counterclockwise; handle sweep direction
      let startAngle: number;
      let endAngle: number;
      if (sweep === 1) {
        startAngle = a1;
        endAngle = a2;
      } else {
        startAngle = a2;
        endAngle = a1;
      }
      // Normalise angles
      if (startAngle < 0) startAngle += 360;
      if (endAngle < 0) endAngle += 360;

      p('0', 'ARC', '8', getLayer(wall.layerId));
      p('10', n(cx), '20', n(cy), '30', '0');  // Center
      p('40', n(radius));
      p('50', n(startAngle), '51', n(endAngle));
      p('39', n(wall.thickness)); // Thickness
    } else {
      // Straight wall
      p('0', 'LINE', '8', getLayer(wall.layerId));
      p('10', n(start.x), '20', n(start.y), '30', '0');
      p('11', n(end.x), '21', n(end.y), '31', '0');
      p('39', n(wall.thickness)); // Thickness
    }
  }

  // Doors — world-space geometry
  for (const opening of document.openings) {
    if (opening.kind !== 'door') continue;
    const wall = indexes.wallsById.get(opening.wallId);
    if (!wall) continue;
    const wallStart = indexes.verticesById.get(wall.startVertexId);
    const wallEnd = indexes.verticesById.get(wall.endVertexId);
    if (!wallStart || !wallEnd) continue;

    const wLen = Math.hypot(wallEnd.x - wallStart.x, wallEnd.y - wallStart.y);
    if (wLen < 1e-9) continue;
    const ux = (wallEnd.x - wallStart.x) / wLen;
    const uy = (wallEnd.y - wallStart.y) / wLen;
    const nx = -uy;
    const ny = ux;

    // Wall direction angle (for world-space arc)
    const wallAngleDeg = Math.atan2(uy, ux) * 180 / Math.PI;

    // Hinge position
    const hingeOffset = opening.hingeSide === 'start' ? opening.offset : opening.offset + opening.width;
    const hingeX = wallStart.x + ux * hingeOffset;
    const hingeY = wallStart.y + uy * hingeOffset;

    // Closed leaf end
    const closedEndX = wallStart.x + ux * (opening.hingeSide === 'start' ? opening.offset + opening.width : opening.offset);
    const closedEndY = wallStart.y + uy * (opening.hingeSide === 'start' ? opening.offset + opening.width : opening.offset);

    // Open leaf end (world-space)
    const swingSign = opening.swingSide === 'positive' ? 1 : -1;
    const openEndX = hingeX + nx * swingSign * opening.width;
    const openEndY = hingeY + ny * swingSign * opening.width;

    // Door leaf
    p('0', 'LINE', '8', 'DOORS');
    p('10', n(hingeX), '20', n(hingeY), '30', '0');
    p('11', n(closedEndX), '21', n(closedEndY), '31', '0');

    // Open leaf indicator
    p('0', 'LINE', '8', 'DOORS');
    p('10', n(hingeX), '20', n(hingeY), '30', '0');
    p('11', n(openEndX), '21', n(openEndY), '31', '0');

    // Swing arc in world-space angles
    const arcBase = opening.hingeSide === 'start' ? wallAngleDeg : wallAngleDeg + 180;
    const arcStartDeg = arcBase;
    const arcEndDeg = arcBase + swingSign * 90;
    p('0', 'ARC', '8', 'DOORS');
    p('10', n(hingeX), '20', n(hingeY), '30', '0');
    p('40', n(opening.width));
    if (swingSign > 0) {
      p('50', n(arcStartDeg < 0 ? arcStartDeg + 360 : arcStartDeg), '51', n(arcEndDeg < 0 ? arcEndDeg + 360 : arcEndDeg));
    } else {
      p('50', n(arcEndDeg < 0 ? arcEndDeg + 360 : arcEndDeg), '51', n(arcStartDeg < 0 ? arcStartDeg + 360 : arcStartDeg));
    }
  }

  // Windows
  for (const opening of document.openings) {
    if (opening.kind !== 'window') continue;
    const wall = indexes.wallsById.get(opening.wallId);
    if (!wall) continue;
    const start = indexes.verticesById.get(wall.startVertexId);
    const end = indexes.verticesById.get(wall.endVertexId);
    if (!start || !end) continue;

    const wLen = Math.hypot(end.x - start.x, end.y - start.y);
    if (wLen < 1e-9) continue;
    const ux = (end.x - start.x) / wLen;
    const uy = (end.y - start.y) / wLen;
    const nx = -uy * (wall.thickness * 0.28);
    const ny = ux * (wall.thickness * 0.28);

    const x1 = start.x + ux * opening.offset;
    const y1 = start.y + uy * opening.offset;
    const x2 = start.x + ux * (opening.offset + opening.width);
    const y2 = start.y + uy * (opening.offset + opening.width);

    // Two lines: offset on each side of wall
    p('0', 'LINE', '8', 'WINDOWS');
    p('10', n(x1 + nx), '20', n(y1 + ny), '30', '0');
    p('11', n(x2 + nx), '21', n(y2 + ny), '31', '0');
    p('0', 'LINE', '8', 'WINDOWS');
    p('10', n(x1 - nx), '20', n(y1 - ny), '30', '0');
    p('11', n(x2 - nx), '21', n(y2 - ny), '31', '0');
  }

  // Items (furniture)
  for (const item of document.items) {
    const cos = Math.cos(item.transform.rotation);
    const sin = Math.sin(item.transform.rotation);
    const halfW = item.width / 2;
    const halfD = item.depth / 2;
    const corners = [
      [-halfW, -halfD],
      [halfW, -halfD],
      [halfW, halfD],
      [-halfW, halfD],
    ].map(([x, y]) => ({
      x: item.transform.x + x * cos - y * sin,
      y: item.transform.y + x * sin + y * cos,
    }));

    // Closed polyline
    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      p('0', 'LINE', '8', 'FURNITURE');
      p('10', n(corners[i].x), '20', n(corners[i].y), '30', '0');
      p('11', n(corners[next].x), '21', n(corners[next].y), '31', '0');
    }
  }

  // Labels
  for (const label of document.labels) {
    p('0', 'TEXT', '8', 'ANNOTATIONS');
    p('10', n(label.position.x), '20', n(label.position.y), '30', '0');
    p('40', n(label.fontSize));
    p('1', sanitizeDxfText(label.text));
    p('50', n(label.rotation * 180 / Math.PI));
  }

  // Columns
  for (const col of document.columns) {
    if (col.shape === 'circular') {
      p('0', 'CIRCLE', '8', 'COLUMNS');
      p('10', n(col.x), '20', n(col.y), '30', '0');
      p('40', n(col.radius));
    } else {
      const cos = Math.cos(col.rotation);
      const sin = Math.sin(col.rotation);
      const halfW = col.width / 2;
      const halfD = col.depth / 2;
      const corners = [
        [-halfW, -halfD],
        [halfW, -halfD],
        [halfW, halfD],
        [-halfW, halfD],
      ];
      for (let i = 0; i < 4; i++) {
        const next = (i + 1) % 4;
        const x1 = col.x + corners[i][0] * cos - corners[i][1] * sin;
        const y1 = col.y + corners[i][0] * sin + corners[i][1] * cos;
        const x2 = col.x + corners[next][0] * cos - corners[next][1] * sin;
        const y2 = col.y + corners[next][0] * sin + corners[next][1] * cos;
        p('0', 'LINE', '8', 'COLUMNS');
        p('10', n(x1), '20', n(y1), '30', '0');
        p('11', n(x2), '21', n(y2), '31', '0');
      }
    }
  }

  // Beams
  for (const beam of document.beams) {
    p('0', 'LINE', '8', 'BEAMS');
    p('10', n(beam.startX), '20', n(beam.startY), '30', n(beam.elevation));
    p('11', n(beam.endX), '21', n(beam.endY), '31', n(beam.elevation));
  }

  // Slabs
  for (const slab of document.slabs) {
    if (slab.vertices.length < 2) continue;
    const slabZ = owningLayerElevation(slab.layerId) + slab.elevation;
    emitClosedLoop(slab.vertices, 'SLABS', slabZ);
    for (const opening of slab.openings) emitClosedLoop(opening, 'SLABS', slabZ);
  }

  // Stairs
  for (const stair of document.stairs) {
    const dx = stair.endX - stair.startX;
    const dy = stair.endY - stair.startY;
    const length = Math.hypot(dx, dy);
    if (length < 1e-9) continue;
    const ux = dx / length;
    const uy = dy / length;
    const nx = -uy * stair.width;
    const ny = ux * stair.width;

    // Body
    p('0', 'LINE', '8', 'STAIRS');
    p('10', n(stair.startX), '20', n(stair.startY), '30', '0');
    p('11', n(stair.endX), '21', n(stair.endY), '31', '0');

    // Tread lines
    const numRisers = Math.min(stair.numRisers, 50);
    for (let i = 1; i < numRisers; i++) {
      const t = i / numRisers;
      const tx = stair.startX + ux * length * t;
      const ty = stair.startY + uy * length * t;
      p('0', 'LINE', '8', 'STAIRS');
      p('10', n(tx), '20', n(ty), '30', '0');
      p('11', n(tx + nx), '21', n(ty + ny), '31', '0');
    }
  }

  // Railings
  for (const railing of document.railings) {
    for (let i = 0; i < railing.vertices.length - 1; i++) {
      p('0', 'LINE', '8', 'RAILINGS');
      p('10', n(railing.vertices[i].x), '20', n(railing.vertices[i].y), '30', '0');
      p('11', n(railing.vertices[i + 1].x), '21', n(railing.vertices[i + 1].y), '31', '0');
    }
  }

  // Roofs
  for (const roof of document.roofs) {
    if (roof.vertices.length < 2) continue;
    const roofZ = owningLayerElevation(roof.layerId) + roof.elevation;
    for (let i = 0; i < roof.vertices.length; i++) {
      const next = (i + 1) % roof.vertices.length;
      p('0', 'LINE', '8', 'ROOFS');
      p('10', n(roof.vertices[i].x), '20', n(roof.vertices[i].y), '30', n(roofZ));
      p('11', n(roof.vertices[next].x), '21', n(roof.vertices[next].y), '31', n(roofZ));
    }
  }

  // Zone and site-pad footprints
  for (const zone of document.zones) {
    if (zone.geometry) emitClosedLoop(zone.geometry.vertices, 'ZONES', 0);
  }
  for (const pad of document.settings.site.flatPads) emitClosedLoop(pad.vertices, 'SITE-PADS', pad.elevation);

  // Wiring polylines
  for (const wire of document.wiringPolylines) {
    for (let i = 0; i < wire.points.length - 1; i++) {
      p('0', 'LINE', '8', 'ANNOTATIONS');
      p('10', n(wire.points[i].x), '20', n(wire.points[i].y), '30', '0');
      p('11', n(wire.points[i + 1].x), '21', n(wire.points[i + 1].y), '31', '0');
    }
  }

  p('0', 'ENDSEC');
  p('0', 'EOF');

  return lines.join('\n');
}

function safeLayerName(name: string): string {
  const safe = name.replace(/[^ -~]/g, '_');
  return safe.slice(0, 255) || 'LAYER';
}

/**
 * Sanitize a DXF text value by removing CR, LF, NUL, and any ASCII
 * control characters that would break the DXF group-code stream.
 * Replaces them with a space, which is safe for most CAD tools.
 */
function sanitizeDxfText(raw: string): string {
  let result = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    // Keep printable ASCII and Unicode above U+001F
    if (code === 0 || code === 0x0a || code === 0x0d || code < 0x20) {
      result += ' ';
    } else {
      result += raw[i];
    }
  }
  return result;
}
