import { MAX_PROJECT_ENTITIES, type Background, type PlanItem, type ProjectDocument } from '../domain/model';
import { doorGeometryBoundsPoints, doorPlanGeometry } from '../geometry/doors';
import { formatLength } from '../geometry/units';
import { normalize, perpendicular } from '../geometry/vector';
import { sourceToPlan } from '../geometry/transforms';
import { pointAtWallOffset, wallPlanSegments } from '../editor2d/wallGeometry';
import { wallJoinPatches } from '../editor2d/wallJoins';
import { isCurvedWall, signedArcLength, arcTangentAtT } from '../geometry/arc';
import { conservativeTextCorners } from '../editor2d/textBounds';
import { indexProjectDocument } from '../domain/documentIndexes';
import { validateSimpleNonzeroRing } from '../geometry/regionGeometry';

export interface PlanExportOptions {
  layerMode: 'active' | 'visible';
  activeLayerId: string;
  includeBackground: boolean;
}

export interface PlanSvgResult { svg: string; width: number; height: number; viewBox: [number, number, number, number] }
type Point = { x: number; y: number };
const MAX_EXPORT_EXTENT = 1_000_000;
const n = (value: number) => String(Number(value.toFixed(5)));
export const escapeXml = (value: string): string => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]!);

function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const value = (bytes[index] << 16) | ((bytes[index + 1] ?? 0) << 8) | (bytes[index + 2] ?? 0);
    result += alphabet[(value >>> 18) & 63] + alphabet[(value >>> 12) & 63] + (index + 1 < bytes.length ? alphabet[(value >>> 6) & 63] : '=') + (index + 2 < bytes.length ? alphabet[value & 63] : '=');
  }
  return result;
}

function rotatedCorners(item: PlanItem): Point[] {
  const cosine = Math.cos(item.transform.rotation); const sine = Math.sin(item.transform.rotation);
  return [[-item.width / 2, -item.depth / 2], [item.width / 2, -item.depth / 2], [item.width / 2, item.depth / 2], [-item.width / 2, item.depth / 2]].map(([x, y]) => ({ x: item.transform.x + x * cosine - y * sine, y: item.transform.y + x * sine + y * cosine }));
}

function backgroundCorners(background: Background): Point[] {
  return [{ x: 0, y: 0 }, { x: background.pixelWidth, y: 0 }, { x: background.pixelWidth, y: background.pixelHeight }, { x: 0, y: background.pixelHeight }].map((point) => sourceToPlan(point, background));
}

function closedPath(ring: readonly Point[]): string {
  return ring.map((point, index) => `${index === 0 ? 'M' : 'L'} ${n(point.x)} ${n(point.y)}`).join(' ') + ' Z';
}

function furnitureMarkup(item: PlanItem): string {
  const transform = `translate(${n(item.transform.x)} ${n(item.transform.y)}) rotate(${n(item.transform.rotation * 180 / Math.PI)})`;
  const footprint = `<rect x="${n(-item.width / 2)}" y="${n(-item.depth / 2)}" width="${n(item.width)}" height="${n(item.depth)}" rx="${n(Math.min(item.width, item.depth) * 0.05)}"/>`;
  const detail = item.category === 'bed' ? `<line x1="${n(-item.width / 2)}" y1="${n(-item.depth * .12)}" x2="${n(item.width / 2)}" y2="${n(-item.depth * .12)}"/>`
    : item.category === 'chair' || item.category === 'plant' ? `<circle r="${n(Math.min(item.width, item.depth) * .25)}"/>`
      : item.category === 'stairs' ? Array.from({ length: 7 }, (_, index) => `<line x1="${n(-item.width / 2)}" y1="${n(-item.depth / 2 + item.depth * index / 6)}" x2="${n(item.width / 2)}" y2="${n(-item.depth / 2 + item.depth * index / 6)}"/>`).join('')
        : `<line x1="${n(-item.width * .35)}" y1="0" x2="${n(item.width * .35)}" y2="0"/>`;
  const phaseClass = item.phase && item.phase !== 'existing' ? ` phase-${item.phase}` : '';
  return `<g class="furniture furniture-${escapeXml(item.category)}${phaseClass}" transform="${transform}">${footprint}${detail}</g>`;
}

export async function generatePlanSvg(document: ProjectDocument, options: PlanExportOptions, assetBlobs = new Map<string, Blob>()): Promise<PlanSvgResult> {
  const entityCount = document.walls.length + document.openings.length + document.items.length + document.labels.length + document.dimensions.length + document.backgrounds.length
    + document.slabs.length + document.zones.length + document.roofs.length + document.settings.site.flatPads.length;
  if (entityCount > MAX_PROJECT_ENTITIES) throw new Error('The plan contains too many entities to export safely.');
  const indexes = indexProjectDocument(document);
  const layerIds = new Set(document.layers.filter((layer) => options.layerMode === 'active' ? layer.id === options.activeLayerId : layer.visible).map((layer) => layer.id));
  if (!layerIds.size) throw new Error('There are no layers selected for export.');
  const points: Point[] = [];
  const markup: string[] = [];
  for (const pad of document.settings.site.flatPads) {
    const valid = validateSimpleNonzeroRing(pad.vertices).valid;
    markup.push(`<path class="site-pad${valid ? '' : ' site-pad-invalid'}" data-pad="${escapeXml(pad.id)}" d="${closedPath(pad.vertices)}"${valid ? '' : ' fill="none"'}/>`);
    points.push(...pad.vertices);
  }
  for (const layer of document.layers.filter((entry) => layerIds.has(entry.id))) {
    const layerMarkup: string[] = [];
    if (options.includeBackground) {
      for (const background of document.backgrounds.filter((entry) => entry.layerId === layer.id)) {
        const blob = assetBlobs.get(background.assetId);
        if (!blob) throw new Error('A local background asset needed for export is missing.');
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(blob.type)) throw new Error('An unsupported background type cannot be embedded.');
        const href = `data:${blob.type};base64,${bytesToBase64(new Uint8Array(await blob.arrayBuffer()))}`;
        const transform = `translate(${n(background.transform.x)} ${n(background.transform.y)}) rotate(${n(background.transform.rotation * 180 / Math.PI)}) scale(${n(background.metresPerPixel * background.transform.scaleX)} ${n(background.metresPerPixel * background.transform.scaleY)})`;
        layerMarkup.push(`<image class="background" href="${href}" width="${background.pixelWidth}" height="${background.pixelHeight}" opacity="${n(background.opacity)}" transform="${transform}"/>`);
        points.push(...backgroundCorners(background));
      }
    }
    for (const zone of document.zones.filter((entry) => entry.geometry?.layerId === layer.id)) {
      layerMarkup.push(`<path class="zone" data-zone="${escapeXml(zone.id)}" d="${closedPath(zone.geometry!.vertices)}" fill="${zone.color}"/>`);
      points.push(...zone.geometry!.vertices);
    }
    const layerWalls = document.walls.filter((entry) => entry.layerId === layer.id);
    // Mitred corner patches close the notches left by the butt-capped wall strokes.
    for (const patch of wallJoinPatches(layerWalls, indexes.verticesById)) {
      layerMarkup.push(`<polygon class="wall-join" points="${patch.points.map((p) => `${n(p.x)},${n(p.y)}`).join(' ')}"/>`);
    }
    for (const wall of layerWalls) {
      const start = indexes.verticesById.get(wall.startVertexId); const end = indexes.verticesById.get(wall.endVertexId);
      if (!start || !end) continue;
      const openings = indexes.openingsByWallId.get(wall.id) ?? [];
      const isCurved = isCurvedWall(wall);
      const wallPhase = wall.phase && wall.phase !== 'existing' ? ` phase-${wall.phase}` : '';
      if (isCurved) {
        // Curved wall: export as SVG path with arc commands.
        const segments = wallPlanSegments(wall, start, end, openings);
        if (segments.length > 0) {
          let pathD = `M ${n(segments[0].start.x)} ${n(segments[0].start.y)}`;
          for (const seg of segments) {
            pathD += ` L ${n(seg.end.x)} ${n(seg.end.y)}`;
          }
          layerMarkup.push(`<path class="wall${wallPhase}" d="${pathD}" stroke-width="${n(wall.thickness)}"/>`);
        }
      } else {
        for (const segment of wallPlanSegments(wall, start, end, openings)) layerMarkup.push(`<line class="wall${wallPhase}" x1="${n(segment.start.x)}" y1="${n(segment.start.y)}" x2="${n(segment.end.x)}" y2="${n(segment.end.y)}" stroke-width="${n(wall.thickness)}"/>`);
      }
      // Bounds points: include tessellated arc bounds for curved walls.
      if (isCurved) {
        const arcLen = signedArcLength(wall.curve!, start, end);
        for (let i = 0; i <= 8; i += 1) {
          const t = i / 8;
          const pt = pointAtWallOffset(start, end, t * arcLen, wall);
          points.push({ x: pt.x - wall.thickness / 2, y: pt.y - wall.thickness / 2 });
          points.push({ x: pt.x + wall.thickness / 2, y: pt.y + wall.thickness / 2 });
        }
      } else {
        const halfThickness = wall.thickness / 2;
        for (const endpoint of [start, end]) points.push(
          { x: endpoint.x - halfThickness, y: endpoint.y - halfThickness }, { x: endpoint.x + halfThickness, y: endpoint.y - halfThickness },
          { x: endpoint.x + halfThickness, y: endpoint.y + halfThickness }, { x: endpoint.x - halfThickness, y: endpoint.y + halfThickness },
        );
      }
      const direction = normalize({ x: end.x - start.x, y: end.y - start.y });
      const openWallTangent = isCurved
        ? (offset: number) => {
            const arcLen = signedArcLength(wall.curve!, start, end);
            const t = arcLen > 0 ? Math.max(0, Math.min(1, offset / arcLen)) : 0;
            return arcTangentAtT(wall.curve!, start, end, t);
          }
        : () => direction;
      for (const opening of openings) {
        const begin = pointAtWallOffset(start, end, opening.offset, wall);
        const finish = pointAtWallOffset(start, end, opening.offset + opening.width, wall);
        const openingPhase = opening.phase && opening.phase !== 'existing' ? ` phase-${opening.phase}` : '';
        if (opening.kind === 'door') {
          const geometry = doorPlanGeometry(opening, start, end, wall);
          layerMarkup.push(`<g class="opening door${openingPhase}"><line x1="${n(geometry.hinge.x)}" y1="${n(geometry.hinge.y)}" x2="${n(geometry.openLeafEnd.x)}" y2="${n(geometry.openLeafEnd.y)}"/><path d="M ${n(geometry.closedLeafEnd.x)} ${n(geometry.closedLeafEnd.y)} A ${n(opening.width)} ${n(opening.width)} 0 0 ${geometry.arcSweepFlag} ${n(geometry.openLeafEnd.x)} ${n(geometry.openLeafEnd.y)}"/></g>`);
          points.push(...doorGeometryBoundsPoints(geometry, opening.width));
        } else {
          const tangent = openWallTangent(opening.offset + opening.width / 2);
          const angle = Math.atan2(tangent.y, tangent.x) * 180 / Math.PI;
          layerMarkup.push(`<g class="opening window${openingPhase}" transform="translate(${n(begin.x)} ${n(begin.y)}) rotate(${n(angle)})"><line x1="0" y1="${n(-wall.thickness * .28)}" x2="${n(opening.width)}" y2="${n(-wall.thickness * .28)}"/><line x1="0" y1="${n(wall.thickness * .28)}" x2="${n(opening.width)}" y2="${n(wall.thickness * .28)}"/></g>`);
          points.push(begin, finish);
        }
      }
    }
    for (const item of document.items.filter((entry) => entry.layerId === layer.id)) { layerMarkup.push(furnitureMarkup(item)); points.push(...rotatedCorners(item)); }
    for (const label of document.labels.filter((entry) => entry.layerId === layer.id)) {
      layerMarkup.push(`<text class="label" x="${n(label.position.x)}" y="${n(label.position.y)}" font-size="${n(label.fontSize)}" transform="rotate(${n(label.rotation * 180 / Math.PI)} ${n(label.position.x)} ${n(label.position.y)})">${escapeXml(label.text)}</text>`);
      points.push(...conservativeTextCorners({ text: label.text, position: label.position, rotation: label.rotation, fontSize: label.fontSize }));
    }
    for (const dimension of document.dimensions.filter((entry) => entry.layerId === layer.id)) {
      const delta = { x: dimension.end.x - dimension.start.x, y: dimension.end.y - dimension.start.y };
      const normal = delta.x === 0 && delta.y === 0 ? { x: 0, y: -1 } : perpendicular(normalize(delta));
      const start = { x: dimension.start.x + normal.x * dimension.offset, y: dimension.start.y + normal.y * dimension.offset }; const end = { x: dimension.end.x + normal.x * dimension.offset, y: dimension.end.y + normal.y * dimension.offset };
      const label = dimension.labelOverride ?? formatLength(Math.hypot(dimension.end.x - dimension.start.x, dimension.end.y - dimension.start.y), document.settings.displayUnit);
      const labelPosition = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 - .08 };
      layerMarkup.push(`<g class="dimension"><line x1="${n(dimension.start.x)}" y1="${n(dimension.start.y)}" x2="${n(start.x)}" y2="${n(start.y)}"/><line x1="${n(dimension.end.x)}" y1="${n(dimension.end.y)}" x2="${n(end.x)}" y2="${n(end.y)}"/><line x1="${n(start.x)}" y1="${n(start.y)}" x2="${n(end.x)}" y2="${n(end.y)}"/><text x="${n(labelPosition.x)}" y="${n(labelPosition.y)}" text-anchor="middle">${escapeXml(label)}</text></g>`);
      points.push(dimension.start, dimension.end, start, end);
      points.push(...conservativeTextCorners({ text: label, position: labelPosition, rotation: 0, fontSize: .16, anchor: 'middle' }));
    }
    /* Columns */
    for (const column of document.columns.filter((entry) => entry.layerId === layer.id)) {
      if (column.shape === 'rectangular') {
        layerMarkup.push(`<rect class="column" x="${n(column.x - column.width / 2)}" y="${n(column.y - column.depth / 2)}" width="${n(column.width)}" height="${n(column.depth)}" transform="rotate(${n(column.rotation * 180 / Math.PI)} ${n(column.x)} ${n(column.y)})"/>`);
        // Include rotated column corners in bounds
        const cosR = Math.cos(column.rotation);
        const sinR = Math.sin(column.rotation);
        const hw = column.width / 2;
        const hd = column.depth / 2;
        for (const [cx, cy] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) {
          points.push({ x: column.x + cx * cosR - cy * sinR, y: column.y + cx * sinR + cy * cosR });
        }
      } else {
        layerMarkup.push(`<circle class="column" cx="${n(column.x)}" cy="${n(column.y)}" r="${n(column.radius)}"/>`);
        // Include full circular extent in bounds
        points.push({ x: column.x - column.radius, y: column.y - column.radius });
        points.push({ x: column.x + column.radius, y: column.y + column.radius });
      }
    }
    /* Beams */
    for (const beam of document.beams.filter((entry) => entry.layerId === layer.id)) {
      layerMarkup.push(`<line class="beam" x1="${n(beam.startX)}" y1="${n(beam.startY)}" x2="${n(beam.endX)}" y2="${n(beam.endY)}" stroke-width="${n(beam.width)}"/>`);
      layerMarkup.push(`<line class="beam-overhead" x1="${n(beam.startX)}" y1="${n(beam.startY)}" x2="${n(beam.endX)}" y2="${n(beam.endY)}" stroke-width="${n(beam.width * 0.3)}" stroke-dasharray="0.1 0.1"/>`);
      // Include beam width extents in bounds
      const bDx = beam.endX - beam.startX;
      const bDy = beam.endY - beam.startY;
      const bLen = Math.hypot(bDx, bDy);
      if (bLen > 1e-9) {
        const bNx = -bDy / bLen * beam.width / 2;
        const bNy = bDx / bLen * beam.width / 2;
        points.push({ x: beam.startX - bNx, y: beam.startY - bNy });
        points.push({ x: beam.startX + bNx, y: beam.startY + bNy });
        points.push({ x: beam.endX - bNx, y: beam.endY - bNy });
        points.push({ x: beam.endX + bNx, y: beam.endY + bNy });
      } else {
        points.push({ x: beam.startX, y: beam.startY }, { x: beam.endX, y: beam.endY });
      }
    }
    /* Wiring polylines */
    for (const polyline of document.wiringPolylines.filter((entry) => entry.layerId === layer.id)) {
      if (polyline.points.length < 2) continue;
      const d = polyline.points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${n(p.x)} ${n(p.y)}`).join(' ');
      layerMarkup.push(`<path class="wiring" d="${d}" fill="none"/>`);
      for (const p of polyline.points) points.push(p);
    }
    /* Slabs */
    for (const slab of document.slabs.filter((entry) => entry.layerId === layer.id)) {
      const path = [closedPath(slab.vertices), ...slab.openings.map(closedPath)].join(' ');
      layerMarkup.push(`<path class="slab" d="${path}" fill-rule="evenodd"/>`);
      for (const p of slab.vertices) points.push(p);
    }
    /* Roofs */
    for (const roof of document.roofs.filter((entry) => entry.layerId === layer.id)) {
      const pts = roof.vertices.map(p => `${n(p.x)},${n(p.y)}`).join(' ');
      const dash = roof.roofType === 'flat' ? '' : ` stroke-dasharray="${n(0.1)} ${n(0.05)}"`;
      layerMarkup.push(`<polygon class="roof" points="${pts}"${dash}/>`);
      for (const p of roof.vertices) points.push(p);
      if (roof.roofType !== 'flat') {
        const cx = roof.vertices.reduce((s, p) => s + p.x, 0) / roof.vertices.length;
        const cy = roof.vertices.reduce((s, p) => s + p.y, 0) / roof.vertices.length;
        const arrowLen = 0.5;
        const adx = Math.cos(roof.ridgeDirection) * arrowLen;
        const ady = Math.sin(roof.ridgeDirection) * arrowLen;
        layerMarkup.push(`<line x1="${n(cx - adx)}" y1="${n(cy - ady)}" x2="${n(cx + adx)}" y2="${n(cy + ady)}" stroke="#666" stroke-width="${n(0.02)}" marker-end="url(#arrowhead)"/>`);
        layerMarkup.push(`<text x="${n(cx + adx + 0.1)}" y="${n(cy + ady)}" fill="#666" font-size="${n(0.2)}">${roof.pitch}°</text>`);
      }
    }
    /* Stairs */
    for (const stair of document.stairs.filter((entry) => entry.layerId === layer.id)) {
      const dx = stair.endX - stair.startX;
      const dy = stair.endY - stair.startY;
      const len = Math.hypot(dx, dy);
      if (len > 0.001) {
        const nx = -dy / len;
        const ny = dx / len;
        const hw = stair.width / 2;
        const pts = `${n(stair.startX + nx * hw)},${n(stair.startY + ny * hw)} ${n(stair.startX - nx * hw)},${n(stair.startY - ny * hw)} ${n(stair.endX - nx * hw)},${n(stair.endY - ny * hw)} ${n(stair.endX + nx * hw)},${n(stair.endY + ny * hw)}`;
        layerMarkup.push(`<polygon class="stair" points="${pts}"/>`);
      }
      points.push({ x: stair.startX, y: stair.startY }, { x: stair.endX, y: stair.endY });
    }
    /* Railings */
    for (const railing of document.railings.filter((entry) => entry.layerId === layer.id)) {
      if (railing.vertices.length < 2) continue;
      const d = railing.vertices.map((p, i) => `${i === 0 ? 'M' : 'L'} ${n(p.x)} ${n(p.y)}`).join(' ');
      layerMarkup.push(`<path class="railing" d="${d}" fill="none"/>`);
      for (const p of railing.vertices) points.push(p);
    }
    /* Leaders */
    for (const leader of document.leaders.filter((entry) => entry.layerId === layer.id)) {
      if (leader.points.length < 2) continue;
      const d = leader.points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${n(p.x)} ${n(p.y)}`).join(' ');
      layerMarkup.push(`<path class="leader-line" d="${d}" fill="none"/>`);
      if (leader.text && leader.textPosition) {
        layerMarkup.push(`<text class="leader-text" x="${n(leader.textPosition.x)}" y="${n(leader.textPosition.y)}" transform="rotate(${n(leader.textRotation * 180 / Math.PI)} ${n(leader.textPosition.x)} ${n(leader.textPosition.y)})">${escapeXml(leader.text)}</text>`);
        points.push(...conservativeTextCorners({ text: leader.text, position: leader.textPosition, rotation: leader.textRotation, fontSize: 0.16 }));
      }
      for (const p of leader.points) points.push(p);
    }
    /* Markers */
    for (const marker of document.markers.filter((entry) => entry.layerId === layer.id)) {
      if (marker.kind === 'north-arrow') {
        const s = marker.size;
        layerMarkup.push(`<g class="marker north-arrow" transform="translate(${n(marker.position.x)} ${n(marker.position.y)}) rotate(${n(marker.rotation * 180 / Math.PI)})"><polygon points="0,${n(s)} ${n(s * 0.4)},${n(-s)} 0,${n(-s * 0.6)} ${n(-s * 0.4)},${n(-s)}" fill="#263d34"/><text x="0" y="${n(-s - 0.04)}" text-anchor="middle" font-size="0.12" fill="#263d34">N</text></g>`);
        // North-arrow bounds: approximate square of side 2*s
        const cosR = Math.cos(marker.rotation);
        const sinR = Math.sin(marker.rotation);
        for (const [lx, ly] of [[-s, -s], [s, -s], [s, s], [-s, s]]) {
          points.push({ x: marker.position.x + lx * cosR - ly * sinR, y: marker.position.y + lx * sinR + ly * cosR });
        }
      } else if (marker.kind === 'scale-bar') {
        const segLen = marker.length / marker.segments;

        const barY = 0;
        const barHeight = 0.04;
        let barMarkup = `<line x1="0" y1="${n(barY)}" x2="${n(marker.length)}" y2="${n(barY)}" stroke="#263d34" stroke-width="0.02"/>`;
        for (let i = 0; i <= marker.segments; i += 1) {
          const x = i * segLen;
          const tickHeight = i === 0 || i === marker.segments ? 0.08 : 0.06;
          barMarkup += `<line x1="${n(x)}" y1="${n(barY)}" x2="${n(x)}" y2="${n(barY + tickHeight)}" stroke="#263d34" stroke-width="0.02"/>`;
          if (i < marker.segments) {
            const fillColor = i % 2 === 0 ? '#263d34' : '#fffdf8';
            barMarkup += `<rect x="${n(x)}" y="${n(barY)}" width="${n(segLen)}" height="${n(barHeight)}" fill="${fillColor}" stroke="none"/>`;
          }
        }
        barMarkup += `<text x="${n(marker.length / 2)}" y="${n(barY + 0.14)}" text-anchor="middle" font-size="0.12" fill="#263d34">${escapeXml(`${marker.length} m`)}</text>`;
        layerMarkup.push(`<g class="marker scale-bar" transform="translate(${n(marker.position.x)} ${n(marker.position.y)}) rotate(${n(marker.rotation * 180 / Math.PI)})">${barMarkup}</g>`);
        // Scale-bar bounds: length × 0.2m height, rotated
        const cosR = Math.cos(marker.rotation);
        const sinR = Math.sin(marker.rotation);
        for (const [lx, ly] of [[0, -0.1], [marker.length, -0.1], [marker.length, 0.1], [0, 0.1]]) {
          points.push({ x: marker.position.x + lx * cosR - ly * sinR, y: marker.position.y + lx * sinR + ly * cosR });
        }
      } else if (marker.kind === 'section-mark') {
        const label = marker.label ?? marker.sectionId;
        const s = 0.15;
        layerMarkup.push(`<g class="marker section-mark" transform="translate(${n(marker.position.x)} ${n(marker.position.y)}) rotate(${n(marker.rotation * 180 / Math.PI)})"><line x1="0" y1="${n(-s)}" x2="0" y2="${n(s)}" stroke="#263d34" stroke-width="0.03"/><line x1="0" y1="${n(-s)}" x2="${n(s * 0.6)}" y2="${n(-s)}" stroke="#263d34" stroke-width="0.02"/><line x1="0" y1="${n(s)}" x2="${n(s * 0.6)}" y2="${n(s)}" stroke="#263d34" stroke-width="0.02"/><text x="${n(s * 0.7)}" y="${n(-s + 0.05)}" font-size="0.12" fill="#263d34">${escapeXml(label)}</text><text x="${n(s * 0.7)}" y="${n(s + 0.05)}" font-size="0.1" fill="#263d34">A</text></g>`);
        const cosR = Math.cos(marker.rotation);
        const sinR = Math.sin(marker.rotation);
        for (const [lx, ly] of [[-s, -s], [s * 0.8, -s], [s * 0.8, s], [-s, s]]) {
          points.push({ x: marker.position.x + lx * cosR - ly * sinR, y: marker.position.y + lx * sinR + ly * cosR });
        }
      } else if (marker.kind === 'elevation-marker') {
        const label = marker.label ?? `${n(marker.elevation)} m`;
        const s = 0.15;
        layerMarkup.push(`<g class="marker elevation-marker" transform="translate(${n(marker.position.x)} ${n(marker.position.y)}) rotate(${n(marker.rotation * 180 / Math.PI)})"><circle cx="0" cy="0" r="${n(s)}" fill="none" stroke="#263d34" stroke-width="0.02"/><line x1="0" y1="${n(-s)}" x2="0" y2="${n(s)}" stroke="#263d34" stroke-width="0.02"/><text x="${n(s + 0.04)}" y="0.04" font-size="0.12" fill="#263d34">${escapeXml(label)}</text></g>`);
        const cosR = Math.cos(marker.rotation);
        const sinR = Math.sin(marker.rotation);
        for (const [lx, ly] of [[-s, -s], [s * 1.5, -s], [s * 1.5, s], [-s, s]]) {
          points.push({ x: marker.position.x + lx * cosR - ly * sinR, y: marker.position.y + lx * sinR + ly * cosR });
        }
      }
      points.push(marker.position);
    }
    /* Revision clouds */
    for (const cloud of document.revisionClouds.filter((entry) => entry.layerId === layer.id)) {
      if (cloud.vertices.length < 3) continue;
      const r = cloud.arcRadius;
      let d = '';
      for (let i = 0; i < cloud.vertices.length; i += 1) {
        const p = cloud.vertices[i];
        const pNext = cloud.vertices[(i + 1) % cloud.vertices.length];
        const midX = (p.x + pNext.x) / 2;
        const midY = (p.y + pNext.y) / 2;
        const dx = pNext.x - p.x;
        const dy = pNext.y - p.y;
        const len = Math.hypot(dx, dy);
        if (len < 0.001) continue;
        const nx = -dy / len;
        const ny = dx / len;
        const bumpX = midX + nx * r;
        const bumpY = midY + ny * r;
        d += `${i === 0 ? 'M' : ''} ${n(p.x)} ${n(p.y)} Q ${n(bumpX)} ${n(bumpY)} ${n(pNext.x)} ${n(pNext.y)}`;
      }
      if (d) {
        layerMarkup.push(`<path class="revision-cloud" d="${d}" fill="none"/>`);
        if (cloud.revision) {
          const cx = cloud.vertices.reduce((s, v) => s + v.x, 0) / cloud.vertices.length;
          const cy = cloud.vertices.reduce((s, v) => s + v.y, 0) / cloud.vertices.length;
          layerMarkup.push(`<text class="revision-cloud-text" x="${n(cx)}" y="${n(cy)}" text-anchor="middle">${escapeXml(cloud.revision)}</text>`);
        }
      }
      for (const v of cloud.vertices) points.push(v);
    }
    markup.push(`<g class="layer" data-layer="${escapeXml(layer.id)}">${layerMarkup.join('')}</g>`);
  }
  if (!points.length) points.push({ x: -1, y: -1 }, { x: 1, y: 1 });
  const bounds = points.reduce((value, point) => ({ minX: Math.min(value.minX, point.x), minY: Math.min(value.minY, point.y), maxX: Math.max(value.maxX, point.x), maxY: Math.max(value.maxY, point.y) }), { minX: points[0].x, minY: points[0].y, maxX: points[0].x, maxY: points[0].y });
  const { minX, minY, maxX, maxY } = bounds;
  if (![minX, minY, maxX, maxY].every(Number.isFinite) || maxX - minX > MAX_EXPORT_EXTENT || maxY - minY > MAX_EXPORT_EXTENT) throw new Error('The plan bounds are too large to export safely.');
  const margin = Math.max(.25, Math.max(maxX - minX, maxY - minY) * .04); const viewBox: [number, number, number, number] = [minX - margin, minY - margin, Math.max(.5, maxX - minX + margin * 2), Math.max(.5, maxY - minY + margin * 2)];
  const width = Math.ceil(viewBox[2] * 100); const height = Math.ceil(viewBox[3] * 100);
  const regionStyle = `${document.settings.site.flatPads.length ? '.site-pad{fill:rgba(157,174,139,.35);stroke:#718066;stroke-width:.02}.site-pad-invalid{fill:none}' : ''}${document.zones.some((zone) => zone.geometry && layerIds.has(zone.geometry.layerId)) ? '.zone{fill-opacity:.2;stroke-width:.02}' : ''}`;
  const style = `${regionStyle}.wall{stroke:#263d34;stroke-linecap:butt}.wall-join{fill:#263d34;stroke:#263d34;stroke-width:.002}.opening{fill:none;stroke:#375449;stroke-width:.025}.door path{stroke-dasharray:.08 .05}.furniture rect,.furniture circle{fill:#e1e7e2;stroke:#557064;stroke-width:.02}.furniture line{stroke:#71887d;stroke-width:.018}.label{fill:#24312c;font-family:serif}.dimension{fill:none;stroke:#46715e;stroke-width:.015}.dimension text{fill:#345245;stroke:none;font-family:sans-serif;font-size:.16px;text-anchor:middle}.column{fill:#b8c4bc;stroke:#6b7d73;stroke-width:.02}.beam{stroke:#8a9a90;fill:none;stroke-linecap:square}.beam-overhead{stroke:#6b7d73;fill:none;stroke-dasharray:.1 .1}.wiring{stroke:#a07050;stroke-width:.04}.slab{fill:rgba(200,200,200,0.5);stroke:#999;stroke-width:.02}.roof{fill:rgba(200,200,200,0.35);stroke:#888;stroke-width:.02;stroke-dasharray:0}.stair{fill:#e8e0d0;stroke:#8a7a60;stroke-width:.02}.railing{stroke:#8a7a60;stroke-width:.06;fill:none}.phase-demolition{stroke:#d4a017;stroke-dasharray:.15 .08}.phase-new{stroke:#1a7a3a}.leader-line{stroke:#5a7a6a;stroke-width:.015;fill:none}.leader-text{fill:#24312c;font-family:sans-serif;font-size:.16px}.marker{stroke:#263d34}.revision-cloud{stroke:#c0392b;stroke-width:.02;fill:none;stroke-dasharray:0}.revision-cloud-text{fill:#c0392b;font-family:sans-serif;font-size:.14px;text-anchor:middle}`;
  const svg = `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox.map(n).join(' ')}"><title>${escapeXml(document.metadata.name)}</title><style>${style}</style>${markup.join('')}</svg>`;
  return { svg, width, height, viewBox };
}

export async function rasterizePlanSvg(result: PlanSvgResult, scale: number, background: 'white' | 'transparent'): Promise<Blob> {
  if (![1, 2, 4].includes(scale)) throw new Error('Choose a supported PNG scale.');
  const width = Math.ceil(result.width * scale); const height = Math.ceil(result.height * scale);
  if (width > 16_384 || height > 16_384 || width * height > 40_000_000) throw new Error('The requested PNG exceeds the safe 40 megapixel limit.');
  const svgBlob = new Blob([result.svg], { type: 'image/svg+xml' }); const url = URL.createObjectURL(svgBlob); const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('The browser could not decode the generated SVG.')); image.src = url; });
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d'); if (!context) throw new Error('Canvas export is unavailable in this browser.');
    if (background === 'white') { context.fillStyle = '#fff'; context.fillRect(0, 0, width, height); }
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('The browser could not encode the PNG.')), 'image/png'));
    canvas.width = 0; canvas.height = 0; return blob;
  } finally { URL.revokeObjectURL(url); }
}

/** Copy the plan to the system clipboard as a PNG image. */
export async function copyPlanToClipboard(result: PlanSvgResult): Promise<void> {
  const blob = await rasterizePlanSvg(result, 2, 'white');
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  } catch {
    // Fallback: canvas.toBlob → clipboard via the deprecated `clipboard.write()` path.
    const canvas = document.createElement('canvas');
    const url = URL.createObjectURL(blob); const img = new Image();
    await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('Could not decode the PNG for clipboard.')); img.src = url; });
    canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext('2d'); ctx?.drawImage(img, 0, 0);
    canvas.toBlob(async (pngBlob) => {
      if (pngBlob) await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      canvas.width = 0; canvas.height = 0;
    });
    URL.revokeObjectURL(url);
  }
}
