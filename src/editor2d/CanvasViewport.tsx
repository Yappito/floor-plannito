import { useEffect, useRef, useState } from 'react';
import type { ProjectDocument } from '../domain/model';
import type { ProjectDocumentIndexes } from '../domain/documentIndexes';
import { doorSubtypeGeometry, doorSwingClearance, doorWalkwayClearance, windowSubtypeGeometry } from '../geometry/doors';
import { formatArea, formatLength } from '../geometry/units';
import { distance, normalize, type Vec2 } from '../geometry/vector';
import { pointAtWallOffset, wallPlanSegments } from './wallGeometry';
import { wallJoinColor, wallJoinPatches } from './wallJoins';
import { isCurvedWall, signedArcLength, arcTangentAtT } from '../geometry/arc';
import { validateSimpleNonzeroRing } from '../geometry/regionGeometry';
import { cameraViewBox, type ViewportCamera, type ViewportSize } from './viewport';


interface CanvasViewportProps {
  document: ProjectDocument;
  indexes: ProjectDocumentIndexes;
  camera: ViewportCamera;
  viewport: ViewportSize;
  selectedIds: readonly string[];
  activeLayerId: string;
  assetUrls: Map<string, string>;
  dragDelta: Vec2 | null;
  draft: { start: Vec2; current: Vec2 } | null;
  draftLabel: string | null;
  measure: { start: Vec2; current: Vec2 } | null;
  rectangleRoomPreview: { corners: readonly Vec2[]; width: number; height: number; area: number } | null;
  placementPreview: { point: Vec2; category: string; width: number; depth: number } | null;
  displayUnit: ProjectDocument['settings']['displayUnit'];
}

/**
 * Canvas 2D visual underlay for the plan editor, used above the evidence-based
 * SVG-element threshold (P0.5). Draws grid, backgrounds, walls, openings,
 * furniture outlines, labels, dimensions, and live drafting overlays to a
 * `<canvas>` so the interactive SVG layer only carries thin hit-lines, selection
 * handles, and accessibility semantics. Visual styling mirrors the SVG/CSS
 * language in `styles.css` so the editor looks the same above and below the
 * threshold. Export (`generatePlanSvg`) is unchanged and never calls this path.
 */
export function CanvasViewport(props: CanvasViewportProps): React.JSX.Element {
  const { document, indexes, camera, viewport, selectedIds, activeLayerId, assetUrls, dragDelta, draft, draftLabel, measure, rectangleRoomPreview, placementPreview, displayUnit } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [loadTick, setLoadTick] = useState(0); // increments when background images load/fail

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const selectedSet = new Set(selectedIds);
    // Prune stale image-cache entries whose blob URLs are no longer in use. useAssetUrls in
    // PlanEditor revokes blob URLs on cleanup/asset change; evicting here prevents the
    // module-level cache from retaining decoded image data across document reloads.
    const liveUrls = new Set(assetUrls.values());
    for (const key of imageCache.keys()) if (!liveUrls.has(key)) imageCache.delete(key);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.max(1, Math.floor(viewport.width * dpr));
    const pixelHeight = Math.max(1, Math.floor(viewport.height * dpr));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewport.width, viewport.height);

    const [vbMinX, vbMinY, vbWidth, vbHeight] = cameraViewBox(camera, viewport);
    // World→client transform: scale by zoom, translate by camera.
    const scale = camera.zoom;
    ctx.save();
    ctx.translate(-vbMinX * scale, -vbMinY * scale);
    ctx.scale(scale, scale);

    // Background ground.
    ctx.fillStyle = '#f3f2ed';
    ctx.fillRect(vbMinX - 1, vbMinY - 1, vbWidth + 2, vbHeight + 2);

    // Grid (with optional rotation and origin).
    if (document.settings.grid.enabled) {
      const spacing = document.settings.grid.spacing;
      const minor = spacing / document.settings.grid.subdivisions;
      const rot = document.settings.grid.rotation;
      const ox = document.settings.grid.originX;
      const oy = document.settings.grid.originY;
      ctx.save();
      if (rot !== 0 || ox !== 0 || oy !== 0) {
        ctx.translate(ox, oy);
        ctx.rotate(rot);
        ctx.translate(-ox, -oy);
      }
      ctx.lineWidth = 0.5 / scale;
      ctx.strokeStyle = '#d9d8d2';
      drawGridLines(ctx, vbMinX, vbMinY, vbWidth, vbHeight, minor);
      ctx.lineWidth = 0.8 / scale;
      ctx.strokeStyle = '#c3c5bd';
      drawGridLines(ctx, vbMinX, vbMinY, vbWidth, vbHeight, spacing);
      ctx.restore();
    }

    // Project-global site pads sit behind all layer-owned building geometry.
    for (const pad of document.settings.site.flatPads) {
      const selected = selectedSet.has(`site-pad:${pad.id}`);
      const valid = validateSimpleNonzeroRing(pad.vertices).valid;
      ctx.save();
      ctx.fillStyle = selected ? 'rgba(193,94,62,0.25)' : 'rgba(157,174,139,0.35)';
      ctx.strokeStyle = selected ? '#c15e3e' : '#718066';
      ctx.lineWidth = 1 / scale;
      tracePolygon(ctx, pad.vertices);
      if (valid) ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Layers: visible only; active full opacity, others 0.25.
    for (const layer of document.layers.filter((l) => l.visible)) {
      const opacity = layer.id === activeLayerId ? 1 : 0.25;
      ctx.globalAlpha = opacity;

      // Backgrounds.
      for (const background of document.backgrounds.filter((b) => b.layerId === layer.id)) {
        const url = assetUrls.get(background.assetId);
        if (!url) continue;
        const img = imageCache.get(url);
        if (!img) { loadImage(url, () => setLoadTick((t) => t + 1)); continue; }
        const dragging = dragDelta && selectedIds.includes(background.id);
        ctx.save();
        ctx.globalAlpha = opacity * background.opacity;
        const tx = background.transform.x + (dragging ? dragDelta.x : 0);
        const ty = background.transform.y + (dragging ? dragDelta.y : 0);
        ctx.translate(tx, ty);
        ctx.rotate(background.transform.rotation);
        ctx.scale(background.metresPerPixel * background.transform.scaleX, background.metresPerPixel * background.transform.scaleY);
        if (selectedSet.has(background.id)) { ctx.shadowColor = '#b95f43'; ctx.shadowBlur = 4 / scale; }
        ctx.drawImage(img, 0, 0, background.pixelWidth, background.pixelHeight);
        ctx.restore();
      }

      // Geometric zone overlays remain behind rooms and building entities.
      for (const zone of document.zones.filter((entry) => entry.geometry?.layerId === layer.id)) {
        const selected = selectedSet.has(zone.id);
        ctx.save();
        ctx.fillStyle = selected ? 'rgba(193,94,62,0.25)' : `${zone.color}33`;
        ctx.strokeStyle = selected ? '#c15e3e' : zone.color;
        ctx.lineWidth = 1 / scale;
        tracePolygon(ctx, zone.geometry!.vertices);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Room fills — derive geometry from wall boundary traversal.
      const roomPointsCache = new Map<string, Vec2[]>();
      for (const room of document.rooms) {
        const points: Vec2[] = [];
        for (const wallId of room.wallIds) {
          const wall = document.walls.find((w) => w.id === wallId);
          if (!wall) { points.length = 0; break; }
          const start = document.vertices.find((v) => v.id === wall.startVertexId);
          const end = document.vertices.find((v) => v.id === wall.endVertexId);
          if (!start || !end) { points.length = 0; break; }
          if (points.length === 0) { points.push({ x: start.x, y: start.y }); }
          points.push({ x: end.x, y: end.y });
        }
        if (points.length >= 3) roomPointsCache.set(room.id, points);
      }
      for (const room of document.rooms.filter((r) => r.layerId === layer.id)) {
        const geometryPoints = roomPointsCache.get(room.id);
        if (!geometryPoints || geometryPoints.length < 3) continue;
        const fillColor = room.fill ?? 'rgba(80, 112, 100, 0.06)';
        ctx.fillStyle = fillColor;
        ctx.strokeStyle = selectedSet.has(room.id) ? '#c15e3e' : 'transparent';
        ctx.lineWidth = 2 / scale;
        ctx.beginPath();
        ctx.moveTo(geometryPoints[0].x, geometryPoints[0].y);
        for (let i = 1; i < geometryPoints.length; i += 1) ctx.lineTo(geometryPoints[i].x, geometryPoints[i].y);
        ctx.closePath();
        ctx.fill();
        if (selectedSet.has(room.id)) ctx.stroke();
      }

      // Mitred corner patches first, so wall bodies draw over them.
      const layerWalls = document.walls.filter((w) => w.layerId === layer.id);
      if (layerWalls.length > 1) {
        const wallPhaseById = new Map(layerWalls.map((w) => [w.id, w.phase]));
        for (const patch of wallJoinPatches(layerWalls, indexes.verticesById)) {
          const phases = patch.wallIds.map((id) => wallPhaseById.get(id));
          const color = wallJoinColor({
            selected: patch.wallIds.every((id) => selectedSet.has(id)),
            phase: phases[0] === phases[1] ? phases[0] : undefined,
            plotPreview: document.settings.plotPreview,
          });
          ctx.fillStyle = color;
          ctx.strokeStyle = color;
          // Hairline stroke hides the anti-aliasing seam against the wall body.
          ctx.lineWidth = 1 / scale;
          ctx.beginPath();
          ctx.moveTo(patch.points[0].x, patch.points[0].y);
          for (let i = 1; i < patch.points.length; i += 1) ctx.lineTo(patch.points[i].x, patch.points[i].y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }

      // Walls + openings.
      for (const wall of layerWalls) {
        const start = indexes.verticesById.get(wall.startVertexId);
        const end = indexes.verticesById.get(wall.endVertexId);
        if (!start || !end) continue;
        const openings = indexes.openingsByWallId.get(wall.id) ?? [];
        const isWallSelected = selectedSet.has(wall.id);
        const wallIsCurved = isCurvedWall(wall);
        ctx.strokeStyle = isWallSelected ? '#c15e3e' : '#314a40';
        ctx.fillStyle = isWallSelected ? '#c15e3e' : '#314a40';
        ctx.lineCap = 'butt';
        // Wall segments as thick lines (thickness in world units).
        // For curved walls, wallPlanSegments returns tessellated arc segments.
        ctx.lineWidth = wall.thickness;
        for (const segment of wallPlanSegments(wall, start, end, openings)) {
          ctx.beginPath();
          ctx.moveTo(segment.start.x, segment.start.y);
          ctx.lineTo(segment.end.x, segment.end.y);
          ctx.stroke();
        }
        // Openings.
        for (const opening of openings) {
          const begin = pointAtWallOffset(start, end, opening.offset, wall);
          const finish = pointAtWallOffset(start, end, opening.offset + opening.width, wall);
          const isOpeningSelected = selectedSet.has(opening.id);
          // Compute wall tangent and normal at the opening's mid-point (for correct orientation).
          let wallTangent: Vec2;
          if (wallIsCurved) {
            const arcLen = signedArcLength(wall.curve!, start, end);
            const midOffset = opening.offset + opening.width / 2;
            const t = arcLen > 0 ? Math.max(0, Math.min(1, midOffset / arcLen)) : 0;
            wallTangent = normalize(arcTangentAtT(wall.curve!, start, end, t));
          } else {
            wallTangent = normalize({ x: end.x - start.x, y: end.y - start.y });
          }
          const wallNormal: Vec2 = { x: -wallTangent.y, y: wallTangent.x };
          if (opening.kind === 'door') {
            const subtypeElements = doorSubtypeGeometry(opening, start, end, wall);
            // Walkway clearance zone.
            const walkwayPts = doorWalkwayClearance(opening, start, end, wall);
            ctx.fillStyle = 'rgba(140, 170, 150, 0.06)';
            ctx.strokeStyle = '#8caa96';
            ctx.lineWidth = 0.5 / scale;
            ctx.setLineDash([4 / scale, 3 / scale]);
            ctx.beginPath();
            ctx.moveTo(walkwayPts[0].x, walkwayPts[0].y);
            for (let i = 1; i < walkwayPts.length; i += 1) ctx.lineTo(walkwayPts[i].x, walkwayPts[i].y);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.setLineDash([]);
            // Door-swing clearance zone for hinged/double.
            if (opening.subtype === 'hinged' || opening.subtype === 'double') {
              const clearance = doorSwingClearance(opening, start, end, wall);
              ctx.fillStyle = 'rgba(198, 128, 82, 0.08)';
              ctx.strokeStyle = '#c68052';
              ctx.lineWidth = 0.5 / scale;
              ctx.setLineDash([2 / scale, 3 / scale]);
              ctx.beginPath();
              ctx.moveTo(clearance[0].x, clearance[0].y);
              for (let i = 1; i < clearance.length; i += 1) ctx.lineTo(clearance[i].x, clearance[i].y);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
              ctx.setLineDash([]);
            }
            // Subtype-specific door rendering.
            ctx.strokeStyle = isOpeningSelected ? '#c15e3e' : '#375449';
            ctx.lineWidth = 1.5 / scale;
            // Leafs (hinged, double).
            if (subtypeElements.leafs) {
              for (const leaf of subtypeElements.leafs) {
                ctx.beginPath();
                ctx.moveTo(leaf.hinge.x, leaf.hinge.y);
                ctx.lineTo(leaf.leafEnd.x, leaf.leafEnd.y);
                ctx.stroke();
                // Swing arc.
                ctx.strokeStyle = '#668076';
                ctx.lineWidth = 1 / scale;
                ctx.setLineDash([3 / scale, 2 / scale]);
                const sAngle = Math.atan2(leaf.arcEnd.y - leaf.hinge.y, leaf.arcEnd.x - leaf.hinge.x);
                const eAngle = Math.atan2(leaf.leafEnd.y - leaf.hinge.y, leaf.leafEnd.x - leaf.hinge.x);
                ctx.beginPath();
                if (leaf.arcSweepFlag === 1) ctx.arc(leaf.hinge.x, leaf.hinge.y, opening.width, sAngle, eAngle, false);
                else ctx.arc(leaf.hinge.x, leaf.hinge.y, opening.width, sAngle, eAngle, true);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.strokeStyle = isOpeningSelected ? '#c15e3e' : '#375449';
                ctx.lineWidth = 1.5 / scale;
              }
            }
            // Panels (sliding, pocket, folding).
            if (subtypeElements.panels) {
              for (const panel of subtypeElements.panels) {
                ctx.strokeStyle = '#557064';
                ctx.lineWidth = panel.sideOffset * 2 / scale;
                ctx.beginPath();
                ctx.moveTo(panel.start.x, panel.start.y);
                ctx.lineTo(panel.end.x, panel.end.y);
                ctx.stroke();
              }
            }
            // Pocket dashed slot.
            if (subtypeElements.dashedSlot) {
              ctx.strokeStyle = '#8c9a92';
              ctx.lineWidth = 1.5 / scale;
              ctx.setLineDash([3 / scale, 3 / scale]);
              ctx.beginPath();
              ctx.moveTo(subtypeElements.dashedSlot.start.x, subtypeElements.dashedSlot.start.y);
              ctx.lineTo(subtypeElements.dashedSlot.end.x, subtypeElements.dashedSlot.end.y);
              ctx.stroke();
              ctx.setLineDash([]);
            }
            // Folding fold points.
            if (subtypeElements.foldPoints && subtypeElements.foldPoints.length > 1) {
              ctx.strokeStyle = '#557064';
              ctx.lineWidth = 1.2 / scale;
              ctx.setLineDash([2 / scale, 2 / scale]);
              ctx.beginPath();
              ctx.moveTo(subtypeElements.foldPoints[0].x, subtypeElements.foldPoints[0].y);
              for (let i = 1; i < subtypeElements.foldPoints.length; i += 1) ctx.lineTo(subtypeElements.foldPoints[i].x, subtypeElements.foldPoints[i].y);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          } else {
            // Window subtypes.
            const winSubtype = 'subtype' in opening ? (opening as import('../domain/model').WindowOpening).subtype ?? 'fixed' : 'fixed';
            ctx.strokeStyle = isOpeningSelected ? '#c15e3e' : '#375449';
            ctx.lineWidth = 1.5 / scale;
            if (winSubtype === 'casement') {
              const winGeo = windowSubtypeGeometry(opening as import('../domain/model').WindowOpening, start, end, wall);
              if (winGeo.leafs) {
                for (const leaf of winGeo.leafs) {
                  ctx.beginPath();
                  ctx.moveTo(leaf.hinge.x, leaf.hinge.y);
                  ctx.lineTo(leaf.leafEnd.x, leaf.leafEnd.y);
                  ctx.stroke();
                  ctx.strokeStyle = '#668076';
                  ctx.setLineDash([3 / scale, 2 / scale]);
                  const sAngle = Math.atan2(leaf.arcEnd.y - leaf.hinge.y, leaf.arcEnd.x - leaf.hinge.x);
                  const eAngle = Math.atan2(leaf.leafEnd.y - leaf.hinge.y, leaf.leafEnd.x - leaf.hinge.x);
                  ctx.beginPath();
                  if (leaf.arcSweepFlag === 1) ctx.arc(leaf.hinge.x, leaf.hinge.y, opening.width, sAngle, eAngle, false);
                  else ctx.arc(leaf.hinge.x, leaf.hinge.y, opening.width, sAngle, eAngle, true);
                  ctx.stroke();
                  ctx.setLineDash([]);
                }
              }
            } else if (winSubtype === 'sliding') {
              // Sliding window: 4 parallel lines (two sashes with slight overlap).
              const off = wall.thickness * 0.28;
              ctx.beginPath();
              ctx.moveTo(begin.x + wallNormal.x * (off + 0.01), begin.y + wallNormal.y * (off + 0.01));
              ctx.lineTo(finish.x + wallNormal.x * (off + 0.01), finish.y + wallNormal.y * (off + 0.01));
              ctx.moveTo(begin.x + wallNormal.x * (off * 0.4), begin.y + wallNormal.y * (off * 0.4));
              ctx.lineTo(finish.x + wallNormal.x * (off * 0.4), finish.y + wallNormal.y * (off * 0.4));
              ctx.moveTo(begin.x - wallNormal.x * (off * 0.4), begin.y - wallNormal.y * (off * 0.4));
              ctx.lineTo(finish.x - wallNormal.x * (off * 0.4), finish.y - wallNormal.y * (off * 0.4));
              ctx.moveTo(begin.x - wallNormal.x * (off + 0.01), begin.y - wallNormal.y * (off + 0.01));
              ctx.lineTo(finish.x - wallNormal.x * (off + 0.01), finish.y - wallNormal.y * (off + 0.01));
              ctx.stroke();
            } else {
              // Fixed window: two parallel lines.
              const off = wall.thickness * 0.28;
              ctx.beginPath();
              ctx.moveTo(begin.x + wallNormal.x * off, begin.y + wallNormal.y * off);
              ctx.lineTo(finish.x + wallNormal.x * off, finish.y + wallNormal.y * off);
              ctx.moveTo(begin.x - wallNormal.x * off, begin.y - wallNormal.y * off);
              ctx.lineTo(finish.x - wallNormal.x * off, finish.y - wallNormal.y * off);
              ctx.stroke();
            }
          }
        }
      }

      // Furniture (outline + category glyphs).
      for (const item of document.items.filter((i) => i.layerId === layer.id)) {
        const dragging = dragDelta && selectedIds.includes(item.id);
        ctx.save();
        ctx.translate(item.transform.x + (dragging ? dragDelta!.x : 0), item.transform.y + (dragging ? dragDelta!.y : 0));
        ctx.rotate(item.transform.rotation);
        drawFurnitureGlyph(ctx, item.width, item.depth, item.category, selectedSet.has(item.id), scale);
        ctx.restore();
      }

      // Columns.
      for (const col of document.columns.filter((c) => c.layerId === layer.id)) {
        const selected = selectedSet.has(col.id);
        ctx.save();
        ctx.translate(col.x, col.y);
        if (col.shape === 'rectangular') {
          ctx.rotate(col.rotation);
          ctx.fillStyle = selected ? '#c15e3e' : '#b8c4bc';
          ctx.strokeStyle = selected ? '#c15e3e' : '#6b7d73';
          ctx.lineWidth = 1 / scale;
          ctx.fillRect(-col.width / 2, -col.depth / 2, col.width, col.depth);
          ctx.strokeRect(-col.width / 2, -col.depth / 2, col.width, col.depth);
        } else {
          ctx.fillStyle = selected ? '#c15e3e' : '#b8c4bc';
          ctx.strokeStyle = selected ? '#c15e3e' : '#6b7d73';
          ctx.lineWidth = 1 / scale;
          ctx.beginPath();
          ctx.arc(0, 0, col.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      // Beams (dashed overhead symbology).
      for (const beam of document.beams.filter((b) => b.layerId === layer.id)) {
        const selected = selectedSet.has(beam.id);
        ctx.save();
        ctx.strokeStyle = selected ? '#c15e3e' : '#6b7d73';
        ctx.lineWidth = beam.width;
        ctx.beginPath();
        ctx.moveTo(beam.startX, beam.startY);
        ctx.lineTo(beam.endX, beam.endY);
        ctx.stroke();
        // Overhead indicator: dashed center line.
        ctx.strokeStyle = selected ? '#c15e3e' : '#999';
        ctx.lineWidth = beam.width * 0.3;
        ctx.setLineDash([0.15 / scale, 0.15 / scale]);
        ctx.beginPath();
        ctx.moveTo(beam.startX, beam.startY);
        ctx.lineTo(beam.endX, beam.endY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Wiring polylines.
      for (const polyline of document.wiringPolylines.filter((p) => p.layerId === layer.id)) {
        if (polyline.points.length < 2) continue;
        const selected = selectedSet.has(polyline.id);
        ctx.save();
        ctx.strokeStyle = selected ? '#c15e3e' : '#a07050';
        ctx.lineWidth = 0.04 / scale;
        ctx.setLineDash(polyline.routed ? [] : [0.05 / scale, 0.05 / scale]);
        ctx.beginPath();
        ctx.moveTo(polyline.points[0].x, polyline.points[0].y);
        for (let i = 1; i < polyline.points.length; i++) {
          ctx.lineTo(polyline.points[i].x, polyline.points[i].y);
        }
        ctx.stroke();
        // Small dots at each vertex.
        for (const p of polyline.points) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 0.03 / scale, 0, Math.PI * 2);
          ctx.fillStyle = selected ? '#c15e3e' : '#a07050';
          ctx.fill();
        }
        ctx.restore();
      }

      // Slabs
      for (const slab of document.slabs.filter((s) => s.layerId === layer.id)) {
        const selected = selectedSet.has(slab.id);
        ctx.save();
        ctx.fillStyle = selected ? 'rgba(193,94,62,0.3)' : 'rgba(200,200,200,0.5)';
        ctx.strokeStyle = selected ? '#c15e3e' : '#999';
        ctx.lineWidth = 1 / scale;
        tracePolygon(ctx, slab.vertices);
        for (const opening of slab.openings) appendPolygon(ctx, opening);
        ctx.fill('evenodd');
        ctx.stroke();
        ctx.restore();
      }

      // Stairs
      for (const stair of document.stairs.filter((s) => s.layerId === layer.id)) {
        const selected = selectedSet.has(stair.id);
        const dx = stair.endX - stair.startX;
        const dy = stair.endY - stair.startY;
        const len = Math.hypot(dx, dy);
        if (len < 0.001) continue;
        const nx = -dy / len;
        const ny = dx / len;
        const hw = stair.width / 2;
        ctx.save();
        ctx.fillStyle = selected ? 'rgba(193,94,62,0.25)' : '#e8e0d0';
        ctx.strokeStyle = selected ? '#c15e3e' : '#8a7a60';
        ctx.lineWidth = 1 / scale;
        ctx.beginPath();
        ctx.moveTo(stair.startX + nx * hw, stair.startY + ny * hw);
        ctx.lineTo(stair.startX - nx * hw, stair.startY - ny * hw);
        ctx.lineTo(stair.endX - nx * hw, stair.endY - ny * hw);
        ctx.lineTo(stair.endX + nx * hw, stair.endY + ny * hw);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Tread lines
        const treadCount = Math.min(stair.numRisers, 20);
        ctx.strokeStyle = selected ? '#c15e3e' : '#8a7a60';
        ctx.lineWidth = 0.5 / scale;
        for (let i = 1; i < treadCount; i++) {
          const t = i / treadCount;
          const tx = stair.startX + dx * t;
          const ty = stair.startY + dy * t;
          ctx.beginPath();
          ctx.moveTo(tx - nx * hw * 0.9, ty - ny * hw * 0.9);
          ctx.lineTo(tx + nx * hw * 0.9, ty + ny * hw * 0.9);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Railings
      for (const railing of document.railings.filter((r) => r.layerId === layer.id)) {
        if (railing.vertices.length < 2) continue;
        const selected = selectedSet.has(railing.id);
        ctx.save();
        ctx.strokeStyle = selected ? '#c15e3e' : '#8a7a60';
        ctx.lineWidth = 0.08;
        ctx.beginPath();
        ctx.moveTo(railing.vertices[0].x, railing.vertices[0].y);
        for (let i = 1; i < railing.vertices.length; i++) {
          ctx.lineTo(railing.vertices[i].x, railing.vertices[i].y);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Roofs
      for (const roof of document.roofs.filter((r) => r.layerId === layer.id)) {
        if (roof.vertices.length < 3) continue;
        const selected = selectedSet.has(roof.id);
        ctx.save();
        ctx.fillStyle = selected ? 'rgba(193,94,62,0.25)' : 'rgba(200,200,200,0.35)';
        ctx.strokeStyle = selected ? '#c15e3e' : '#888';
        ctx.lineWidth = 1 / scale;
        if (roof.roofType !== 'flat') ctx.setLineDash([0.1 / scale, 0.05 / scale]);
        ctx.beginPath();
        ctx.moveTo(roof.vertices[0].x, roof.vertices[0].y);
        for (let i = 1; i < roof.vertices.length; i++) {
          ctx.lineTo(roof.vertices[i].x, roof.vertices[i].y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Slope arrow for pitched roofs
        if (roof.roofType !== 'flat') {
          ctx.setLineDash([]);
          const cx = roof.vertices.reduce((s, p) => s + p.x, 0) / roof.vertices.length;
          const cy = roof.vertices.reduce((s, p) => s + p.y, 0) / roof.vertices.length;
          const arrowLen = 0.5;
          const adx = Math.cos(roof.ridgeDirection) * arrowLen;
          const ady = Math.sin(roof.ridgeDirection) * arrowLen;
          ctx.strokeStyle = '#666';
          ctx.lineWidth = 1.5 / scale;
          ctx.beginPath();
          ctx.moveTo(cx - adx, cy - ady);
          ctx.lineTo(cx + adx, cy + ady);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Labels.
      ctx.font = `${0.24}px Georgia, serif`;
      for (const label of document.labels.filter((l) => l.layerId === layer.id)) {
        const dragging = dragDelta && selectedIds.includes(label.id);
        const x = label.position.x + (dragging ? dragDelta!.x : 0);
        const y = label.position.y + (dragging ? dragDelta!.y : 0);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(label.rotation);
        ctx.font = `${label.fontSize}px Georgia, serif`;
        ctx.textBaseline = 'alphabetic';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3 / scale;
        ctx.strokeStyle = '#fffdf8';
        ctx.fillStyle = selectedSet.has(label.id) ? '#b34e34' : '#30473d';
        ctx.strokeText(label.text, 0, 0);
        ctx.fillText(label.text, 0, 0);
        ctx.restore();
      }

      // Dimensions.
      for (const dimension of document.dimensions.filter((d) => d.layerId === layer.id)) {
        const isDimSelected = selectedSet.has(dimension.id);
        ctx.strokeStyle = isDimSelected ? '#bc573b' : '#46715e';
        ctx.fillStyle = '#fffdf8';
        ctx.lineWidth = 1 / scale;
        ctx.beginPath();
        ctx.moveTo(dimension.start.x, dimension.start.y);
        ctx.lineTo(dimension.end.x, dimension.end.y);
        ctx.stroke();
        for (const pt of [dimension.start, dimension.end]) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.5 / scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        const midX = (dimension.start.x + dimension.end.x) / 2;
        const midY = (dimension.start.y + dimension.end.y) / 2 - 8 / scale;
        ctx.font = `${12 / scale}px Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3 / scale;
        ctx.strokeStyle = '#f3f2ed';
        ctx.fillStyle = '#345245';
        const text = dimension.labelOverride ?? formatLength(distance(dimension.start, dimension.end), displayUnit);
        ctx.strokeText(text, midX, midY);
        ctx.fillText(text, midX, midY);
        ctx.textAlign = 'left';
      }

      // Leaders
      for (const leader of document.leaders.filter((l) => l.layerId === layer.id)) {
        const isLeaderSelected = selectedSet.has(leader.id);
        ctx.strokeStyle = isLeaderSelected ? '#bc573b' : '#5a7a6a';
        ctx.lineWidth = 1.5 / scale;
        ctx.beginPath();
        for (let i = 0; i < leader.points.length; i++) {
          if (i === 0) ctx.moveTo(leader.points[i].x, leader.points[i].y);
          else ctx.lineTo(leader.points[i].x, leader.points[i].y);
        }
        ctx.stroke();
        // Arrowhead at first point (simple)
        if (leader.points.length >= 2) {
          const p0 = leader.points[0];
          const p1 = leader.points[1];
          const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
          const as = 0.08;
          ctx.beginPath();
          ctx.moveTo(p0.x + as * Math.cos(ang - 0.4), p0.y + as * Math.sin(ang - 0.4));
          ctx.lineTo(p0.x, p0.y);
          ctx.lineTo(p0.x + as * Math.cos(ang + 0.4), p0.y + as * Math.sin(ang + 0.4));
          ctx.stroke();
        }
        if (leader.text && leader.textPosition) {
          ctx.font = '12px sans-serif';
          ctx.strokeStyle = '#fffdf8';
          ctx.lineWidth = 3 / scale;
          ctx.strokeText(leader.text, leader.textPosition.x, leader.textPosition.y);
          ctx.fillStyle = isLeaderSelected ? '#bc573b' : '#24312c';
          ctx.fillText(leader.text, leader.textPosition.x, leader.textPosition.y);
        }
      }

      // Markers
      for (const marker of document.markers.filter((m) => m.layerId === layer.id)) {
        ctx.save();
        ctx.translate(marker.position.x, marker.position.y);
        ctx.rotate(marker.rotation);
        ctx.strokeStyle = '#314a40';
        ctx.fillStyle = selectedSet.has(marker.id) ? '#bc573b' : '#314a40';
        ctx.lineWidth = 1.5 / scale;
        if (marker.kind === 'north-arrow') {
          const s = marker.size;
          ctx.beginPath();
          ctx.moveTo(0, s);
          ctx.lineTo(s * 0.4, -s);
          ctx.lineTo(0, -s * 0.6);
          ctx.lineTo(-s * 0.4, -s);
          ctx.closePath();
          ctx.fill();
          ctx.font = '10px sans-serif';
          ctx.fillStyle = '#314a40';
          ctx.fillText('N', 0, -s - 2 / scale);
        } else if (marker.kind === 'scale-bar') {
          const segLen = marker.length / marker.segments;
          ctx.strokeStyle = '#314a40';
          ctx.lineWidth = 1.5 / scale;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(marker.length, 0);
          ctx.stroke();
          for (let i = 0; i <= marker.segments; i++) {
            const x = i * segLen;
            const h = (i === 0 || i === marker.segments) ? 0.08 : 0.06;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
            if (i < marker.segments) {
              ctx.fillStyle = i % 2 === 0 ? '#314a40' : '#fffdf8';
              ctx.fillRect(x, 0, segLen, 0.04);
            }
          }
          ctx.fillStyle = '#314a40';
          ctx.font = '10px sans-serif';
          ctx.fillText(`${marker.length} m`, marker.length / 2, 0.16);
        } else if (marker.kind === 'section-mark') {
          const ss = 0.15;
          ctx.lineWidth = 2 / scale;
          ctx.beginPath();
          ctx.moveTo(0, -ss);
          ctx.lineTo(0, ss);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, -ss);
          ctx.lineTo(ss * 0.6, -ss);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, ss);
          ctx.lineTo(ss * 0.6, ss);
          ctx.stroke();
          ctx.fillStyle = '#314a40';
          ctx.font = '10px sans-serif';
          ctx.fillText(marker.label ?? marker.sectionId, ss * 0.7, -ss + 4 / scale);
          ctx.fillText('A', ss * 0.7, ss + 4 / scale);
        } else if (marker.kind === 'elevation-marker') {
          const ss = 0.15;
          ctx.beginPath();
          ctx.arc(0, 0, ss, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, -ss);
          ctx.lineTo(0, ss);
          ctx.stroke();
          ctx.fillStyle = '#314a40';
          ctx.font = '10px sans-serif';
          ctx.fillText(marker.label ?? `${marker.elevation.toFixed(2)} m`, ss + 2 / scale, 3 / scale);
        }
        ctx.restore();
      }

      // Revision clouds
      for (const cloud of document.revisionClouds.filter((c) => c.layerId === layer.id)) {
        if (cloud.vertices.length < 3) continue;
        const isCloudSelected = selectedSet.has(cloud.id);
        ctx.strokeStyle = isCloudSelected ? '#c0392b' : '#c0392b';
        ctx.lineWidth = 2 / scale;
        ctx.beginPath();
        for (let i = 0; i < cloud.vertices.length; i++) {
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
          const cpX = midX + nx * cloud.arcRadius;
          const cpY = midY + ny * cloud.arcRadius;
          if (i === 0) ctx.moveTo(p.x, p.y);
          ctx.quadraticCurveTo(cpX, cpY, pNext.x, pNext.y);
        }
        ctx.closePath();
        ctx.stroke();
        if (cloud.revision && cloud.vertices.length > 0) {
          const cx = cloud.vertices.reduce((s, v) => s + v.x, 0) / cloud.vertices.length;
          const cy = cloud.vertices.reduce((s, v) => s + v.y, 0) / cloud.vertices.length;
          ctx.fillStyle = '#c0392b';
          ctx.font = '10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(cloud.revision, cx, cy + 3 / scale);
          ctx.textAlign = 'start';
        }
      }

      ctx.globalAlpha = 1;
    }

    // Placement preview (dashed green).
    if (placementPreview) {
      ctx.save();
      ctx.translate(placementPreview.point.x, placementPreview.point.y);
      ctx.strokeStyle = '#285b48';
      ctx.fillStyle = '#74a88e';
      ctx.lineWidth = 1.4 / scale;
      ctx.setLineDash([4 / scale, 3 / scale]);
      drawFurnitureGlyph(ctx, placementPreview.width, placementPreview.depth, placementPreview.category, false, scale);
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Rectangle room preview (dashed orange).
    if (rectangleRoomPreview) {
      ctx.strokeStyle = '#c05d3e';
      ctx.fillStyle = '#8e3f2a';
      ctx.lineWidth = 2 / scale;
      ctx.setLineDash([6 / scale, 4 / scale]);
      ctx.beginPath();
      rectangleRoomPreview.corners.forEach((c, i) => i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y));
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `${12 / scale}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3 / scale;
      ctx.strokeStyle = '#fff';
      const labelW = `Width ${formatLength(rectangleRoomPreview.width, displayUnit)}`;
      const labelH = `Height ${formatLength(rectangleRoomPreview.height, displayUnit)}`;
      const labelA = `Area ${formatArea(rectangleRoomPreview.area, displayUnit)} · preview`;
      ctx.strokeText(labelW, (rectangleRoomPreview.corners[0].x + rectangleRoomPreview.corners[1].x) / 2, rectangleRoomPreview.corners[0].y - 10 / scale);
      ctx.fillText(labelW, (rectangleRoomPreview.corners[0].x + rectangleRoomPreview.corners[1].x) / 2, rectangleRoomPreview.corners[0].y - 10 / scale);
      ctx.textAlign = 'start';
      ctx.strokeText(labelH, rectangleRoomPreview.corners[1].x + 10 / scale, (rectangleRoomPreview.corners[1].y + rectangleRoomPreview.corners[2].y) / 2);
      ctx.fillText(labelH, rectangleRoomPreview.corners[1].x + 10 / scale, (rectangleRoomPreview.corners[1].y + rectangleRoomPreview.corners[2].y) / 2);
      ctx.textAlign = 'center';
      ctx.strokeText(labelA, (rectangleRoomPreview.corners[0].x + rectangleRoomPreview.corners[2].x) / 2, (rectangleRoomPreview.corners[0].y + rectangleRoomPreview.corners[2].y) / 2);
      ctx.fillText(labelA, (rectangleRoomPreview.corners[0].x + rectangleRoomPreview.corners[2].x) / 2, (rectangleRoomPreview.corners[0].y + rectangleRoomPreview.corners[2].y) / 2);
      ctx.textAlign = 'left';
    }

    // Draft line (dashed orange).
    if (draft) {
      ctx.strokeStyle = '#c05d3e';
      ctx.fillStyle = '#fff';
      ctx.lineWidth = 2 / scale;
      ctx.setLineDash([6 / scale, 4 / scale]);
      ctx.beginPath();
      ctx.moveTo(draft.start.x, draft.start.y);
      ctx.lineTo(draft.current.x, draft.current.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(draft.current.x, draft.current.y, 5 / scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (draftLabel) {
        ctx.font = `${12 / scale}px Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#8e3f2a';
        ctx.lineWidth = 3 / scale;
        ctx.strokeStyle = '#fff';
        const mx = (draft.start.x + draft.current.x) / 2;
        const my = (draft.start.y + draft.current.y) / 2 - 10 / scale;
        ctx.strokeText(draftLabel, mx, my);
        ctx.fillText(draftLabel, mx, my);
        ctx.textAlign = 'left';
      }
    }

    // Measure line (dashed green).
    if (measure) {
      ctx.strokeStyle = '#36725a';
      ctx.fillStyle = '#285b48';
      ctx.lineWidth = 2 / scale;
      ctx.setLineDash([6 / scale, 4 / scale]);
      ctx.beginPath();
      ctx.moveTo(measure.start.x, measure.start.y);
      ctx.lineTo(measure.current.x, measure.current.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `${12 / scale}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3 / scale;
      ctx.strokeStyle = '#fff';
      const mx = (measure.start.x + measure.current.x) / 2;
      const my = (measure.start.y + measure.current.y) / 2 - 10 / scale;
      const text = formatLength(distance(measure.start, measure.current), displayUnit);
      ctx.strokeText(text, mx, my);
      ctx.fillText(text, mx, my);
      ctx.textAlign = 'left';
    }

    ctx.restore();
  }, [activeLayerId, assetUrls, displayUnit, document, dragDelta, draft, draftLabel, indexes, measure, placementPreview, rectangleRoomPreview, selectedIds, viewport, camera, loadTick]);

  return <canvas ref={canvasRef} className="plan-canvas" aria-hidden="true" style={{ position: 'absolute', inset: 0, width: viewport.width, height: viewport.height, pointerEvents: 'none' }} />;
}

const imageCache = new Map<string, HTMLImageElement>();

function loadImage(url: string, onDone?: () => void): void {
  if (imageCache.has(url)) { onDone?.(); return; }
  const img = new Image();
  img.onload = () => { imageCache.set(url, img); onDone?.(); };
  img.onerror = () => onDone?.(); // Trigger redraw even on error so the UI does not hang.
  img.src = url;
}

function drawGridLines(ctx: CanvasRenderingContext2D, minX: number, minY: number, width: number, height: number, spacing: number): void {
  const startX = Math.floor(minX / spacing) * spacing;
  const startY = Math.floor(minY / spacing) * spacing;
  ctx.beginPath();
  for (let x = startX; x <= minX + width; x += spacing) { ctx.moveTo(x, minY); ctx.lineTo(x, minY + height); }
  for (let y = startY; y <= minY + height; y += spacing) { ctx.moveTo(minX, y); ctx.lineTo(minX + width, y); }
  ctx.stroke();
}

function tracePolygon(ctx: CanvasRenderingContext2D, vertices: readonly Vec2[]): void {
  ctx.beginPath();
  appendPolygon(ctx, vertices);
}

function appendPolygon(ctx: CanvasRenderingContext2D, vertices: readonly Vec2[]): void {
  if (vertices.length === 0) return;
  ctx.moveTo(vertices[0].x, vertices[0].y);
  for (let index = 1; index < vertices.length; index += 1) ctx.lineTo(vertices[index].x, vertices[index].y);
  ctx.closePath();
}

function drawFurnitureGlyph(ctx: CanvasRenderingContext2D, w: number, d: number, category: string, selected: boolean, scale: number): void {
  const fill = selected ? '#f1d8ce' : '#d6ded8';
  const stroke = selected ? '#b85237' : '#557064';
  const lineStroke = '#71887d';
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.4 / scale;
  const rx = Math.min(w, d) * 0.06;
  if (category === 'plant') {
    ctx.beginPath(); ctx.arc(0, 0, Math.min(w, d) / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = lineStroke; ctx.lineWidth = 1.1 / scale;
    ctx.beginPath();
    ctx.moveTo(0, -d * .35); ctx.lineTo(0, d * .35);
    ctx.moveTo(-w * .3, 0); ctx.lineTo(w * .3, 0);
    ctx.moveTo(-w * .22, -d * .22); ctx.lineTo(w * .22, d * .22);
    ctx.stroke();
    return;
  }
  // Common rounded rect.
  roundRect(ctx, -w / 2, -d / 2, w, d, rx); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = lineStroke; ctx.lineWidth = 1.1 / scale;
  if (category === 'bed') {
    ctx.strokeRect(-w * .42, -d * .4, w * .36, d * .22);
    ctx.strokeRect(w * .06, -d * .4, w * .36, d * .22);
    ctx.beginPath(); ctx.moveTo(-w / 2, -d * .12); ctx.lineTo(w / 2, -d * .12); ctx.stroke();
  } else if (category === 'chair') {
    ctx.lineWidth = 3 / scale;
    ctx.beginPath(); ctx.moveTo(-w * .42, -d * .38); ctx.lineTo(w * .42, -d * .38); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, Math.min(w, d) * .25, 0, Math.PI * 2); ctx.stroke();
  } else if (category === 'sofa') {
    ctx.strokeRect(-w * .42, -d * .3, w * .26, d * .52);
    ctx.strokeRect(-w * .13, -d * .3, w * .26, d * .52);
    ctx.strokeRect(w * .16, -d * .3, w * .26, d * .52);
    ctx.lineWidth = 3 / scale;
    ctx.beginPath(); ctx.moveTo(-w * .43, -d * .4); ctx.lineTo(w * .43, -d * .4); ctx.stroke();
  } else if (category === 'table') {
    for (const x of [-.36, .36]) for (const y of [-.4, .4]) { ctx.strokeRect(x * w - w * .1, y * d - d * .08, w * .2, d * .16); }
  } else if (category === 'stairs') {
    for (let i = 0; i < 8; i += 1) { ctx.beginPath(); ctx.moveTo(-w / 2, -d / 2 + d * i / 8); ctx.lineTo(w / 2, -d / 2 + d * i / 8); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(0, d * .35); ctx.lineTo(0, -d * .35); ctx.lineTo(-w * .1, -d * .35 + w * .1); ctx.moveTo(0, -d * .35); ctx.lineTo(w * .1, -d * .35 + w * .1); ctx.stroke();
  } else if (category === 'bath') {
    ctx.beginPath(); ctx.ellipse(0, 0, w * .32, d * .34, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (category === 'shelf') {
    for (let i = 0; i < 4; i += 1) { ctx.beginPath(); ctx.moveTo(-w / 2, -d / 2 + d * i / 3); ctx.lineTo(w / 2, -d / 2 + d * i / 3); ctx.stroke(); }
  } else if (category === 'appliance') {
    ctx.beginPath(); ctx.arc(w * .25, -d * .22, Math.min(w, d) * .08, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeRect(-w * .3, d * .15, w * .6, d * .1);
  } else if (category === 'kitchen') {
    ctx.beginPath(); ctx.moveTo(-w * .4, -d * .3); ctx.lineTo(w * .4, -d * .3); ctx.stroke();
    ctx.beginPath(); ctx.arc(w * .25, d * .25, Math.min(w, d) * .06, 0, Math.PI * 2); ctx.stroke();
  } else if (category === 'storage') {
    ctx.beginPath(); ctx.moveTo(-w * .35, -d * .3); ctx.lineTo(-w * .35, d * .3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w * .35, -d * .3); ctx.lineTo(w * .35, d * .3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-w * .35, 0); ctx.lineTo(w * .35, 0); ctx.stroke();
  } else if (category === 'electronics') {
    ctx.strokeRect(-w * .35, -d * .15, w * .7, d * .3);
    ctx.beginPath(); ctx.arc(0, 0, Math.min(w, d) * .04, 0, Math.PI * 2); ctx.stroke();
  } else if (category === 'lighting') {
    ctx.strokeStyle = lineStroke; ctx.lineWidth = 1.1 / scale;
    ctx.beginPath(); ctx.arc(0, 0, Math.min(w, d) * .2, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -d * .3); ctx.lineTo(0, d * .3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-w * .25, 0); ctx.lineTo(w * .25, 0); ctx.stroke();
  } else if (category === 'office') {
    ctx.strokeRect(-w * .2, -d * .35, w * .4, d * .2);
    ctx.strokeRect(-w * .35, d * .1, w * .7, d * .25);
  } else if (category === 'kids') {
    ctx.strokeRect(-w * .25, -d * .3, w * .5, d * .2);
    ctx.beginPath(); ctx.arc(-w * .2, d * .2, Math.min(w, d) * .06, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(w * .2, d * .2, Math.min(w, d) * .06, 0, Math.PI * 2); ctx.stroke();
  } else if (category === 'mep-electrical') {
    // Circle with cross for electrical symbols.
    ctx.strokeStyle = '#e05030';
    ctx.lineWidth = 0.01 / scale;
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(w, d) * 0.35, 0, Math.PI * 2);
    ctx.stroke();
    // Cross.
    ctx.beginPath();
    ctx.moveTo(-w * 0.25, 0);
    ctx.lineTo(w * 0.25, 0);
    ctx.moveTo(0, -d * 0.25);
    ctx.lineTo(0, d * 0.25);
    ctx.stroke();
    return;
  } else if (category === 'mep-plumbing') {
    // "P" inside a circle for plumbing.
    ctx.strokeStyle = '#3070e0';
    ctx.lineWidth = 0.01 / scale;
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(w, d) * 0.35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#3070e0';
    ctx.font = `${Math.min(w, d) * 0.5 / scale}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('P', 0, 0);
    return;
  } else if (category === 'mep-hvac') {
    // Diamond shape for HVAC.
    ctx.strokeStyle = '#30a050';
    ctx.lineWidth = 0.01 / scale;
    const r = Math.min(w, d) * 0.35;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#30a050';
    ctx.font = `${Math.min(w, d) * 0.4 / scale}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('H', 0, 0);
    return;
  } else if (category === 'outdoor') {
    ctx.strokeStyle = lineStroke; ctx.lineWidth = 1.1 / scale;
    ctx.beginPath(); ctx.moveTo(-w * .35, -d * .3); ctx.lineTo(0, d * .3); ctx.lineTo(w * .35, -d * .3); ctx.stroke();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
