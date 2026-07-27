import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type WheelEvent } from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand';
import { createId } from '../domain/defaults';
import { ORIGINAL_CATALOG, type CatalogItem } from '../domain/catalog';
import { applyAutoFurnish } from '../domain/autoFurnish';
import { areEntitiesEditable, isEntityEditable } from '../domain/entityEditability';
import { furnitureName } from '../domain/furniture';
import { indexProjectDocument } from '../domain/documentIndexes';
import type { Beam, Column, Constraint, CustomFurnitureDefinition, Opening, PlanItem, ProjectDocument, Railing, Roof, SitePad, Slab, Snapshot, Stair, Vertex, Wall, WindowOpening, Zone } from '../domain/model';
import { doorSubtypeGeometry, doorSwingClearance, doorWalkwayClearance, windowSubtypeGeometry } from '../geometry/doors';
import { deriveRectangleRoom, MAX_RECTANGLE_ROOM_SIDE_METRES } from '../geometry/rectangleRoom';
import { roomCentroid } from '../domain/rooms';
import { paintCalculator, flooringCalculator, wallpaperCalculator } from '../domain/calculators';
import { buildSpatialIndex } from '../geometry/spatialIndex';
import { checkConstraint } from '../geometry/constraintSolver';
import { countUncalibratedPdfPages } from '../imports/pdf';
import { formatArea, formatLength, parseLength } from '../geometry/units';
import { closestPointOnSegment, distance, normalize, type Vec2 } from '../geometry/vector';
import { isCurvedWall, signedArcLength, closestPointOnArc, arcTangentAtT } from '../geometry/arc';
import { planToSource } from '../geometry/transforms';
import { validateOpeningIntervals } from '../geometry/walls';
import { validateSimpleNonzeroRing } from '../geometry/regionGeometry';
import { checkStairRiserTread, checkStairHeadroom, runComplianceChecks, type ComplianceCheck } from '../domain/compliance';
import { getAssetForProject, type FloorPlanDatabase } from '../persistence/database';
import type { DocumentState } from '../state/documentStore';
import { useWorkspaceStore } from '../state/workspaceStore';
import { ImportDialog } from '../ui/ImportDialog';
import { calibrateBackground } from './calibration';
import { CanvasViewport } from './CanvasViewport';
import { constrainOrthogonal, snapPoint, type SnapResult } from './snapping';
import { snapToWall, findItemOverlaps } from './placementAids';
import { cameraViewBox, clientToWorld, fitCamera, zoomAroundClient, type ViewportCamera } from './viewport';
import { pointAtWallOffset, wallPlanSegments } from './wallGeometry';
import { wallJoinColor, wallJoinPatches, type WallJoinPatch } from './wallJoins';
import { FurnitureDialog } from './FurnitureDialog';
import { FurnitureSymbol } from './FurnitureSymbol';
import { boundsForDocument } from './documentBounds';
import {
  MAX_CAD_INPUT_LENGTH,
  MAX_DRAWING_INPUT_LENGTH,
  MAX_TYPED_WALL_LENGTH_METRES,
  MIN_TYPED_DRAWING_LENGTH_METRES,
  drawingLengthTolerance,
  parseCadInput,
  parseDrawingAngle,
  parseDrawingLength,
  resolveDrawingEndpoint,
  toggleDrawingAngleLock,
  type DrawingEndpointResolution,
} from './drawingInput';
import { useEffectiveProMode, useProModeStore } from '../state/proModeStore';
import type { SnapKind } from './snapping';
import { areWallsCollinear } from './topologyEditing';
import { auditModel } from './modelAudit';
import { CommandButton, useCommand, useCommandRegistrations } from '../commands/CommandProvider';
import type { CommandId } from '../commands/definitions';
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu';
import { useFocusTrap } from '../ui/useFocusTrap';
import { Minimap } from './Minimap';
import { createGuideLine, createGuidePoint } from './guideUtils';
import { findSharedVertex } from './draftingVerbs';
import { PlacementPreview } from './PlacementPreview';
import { StructuralPlacementDialog, type StructuralPlacementParameters } from './StructuralPlacementDialog';
import { StairPlacementDialog, type StairPlacementParameters } from './StairPlacementDialog';
import { RegionPlacementDialog, type RegionPlacementParameters } from './RegionPlacementDialog';
import {
  createPlacementSession,
  transitionPlacement,
  type PlacementCandidate,
  type PlacementEvent,
  type PlacementSession,
} from './placementPrimitives';

type Tool = ReturnType<typeof useWorkspaceStore.getState>['tool'];
type WallDragMode = { wallId: string; mode: 'whole' | 'vertex'; vertexId?: string; startPos: Vec2; currentPos: Vec2 };
type DraftLine = { start: Vec2; startVertexId?: string; current: Vec2; snap: SnapResult; layerId?: string; placement?: PlacementSession };
/** First click of a door/window placement: the wall it landed on and the offset along it. */
type OpeningDraft = { wallId: string; kind: Opening['kind']; startOffset: number; currentOffset: number };
type MeasureMode = 'distance' | 'area' | 'angle' | 'path';
type RectangleRoomDraft = { first: Vec2; pointerId: number; layerId: string; snap: SnapResult };
type DragState = { start: Vec2; current: Vec2; ids: string[] };
type FurnitureChoice = Pick<PlanItem, 'category' | 'catalogItemId' | 'customItemId' | 'width' | 'depth' | 'height'> & { customDefinition: CustomFurnitureDefinition | null };
type FurnitureDrag = { pointerId: number };
type StructuralTool = StructuralPlacementParameters['kind'] | 'stair';
type StructuralPlacementSession = PlacementSession<StructuralPlacementParameters>;
type RegionTool = RegionPlacementParameters['kind'] | 'slab-opening';
type RegionPlacementState = {
  tool: RegionTool;
  owner: { tool: string; layerId: string };
  parameters: RegionPlacementParameters | null;
  targetSlabId: string | null;
  session: PlacementSession | null;
};

import { isPhaseVisible } from './phaseUtils';

const SNAP_LABEL: Record<SnapKind, string> = {
  none: '', grid: 'Grid', vertex: 'Vertex', midpoint: 'Midpoint',
  wall: 'Wall', extension: 'Extension', perpendicular: 'Perpendicular',
  intersection: 'Intersection', parallel: 'Parallel', angle: 'Angle',
  orthogonal: 'Orthogonal',
};

function angleBetween(a: Vec2, vertex: Vec2, b: Vec2): number {
  const v1 = { x: a.x - vertex.x, y: a.y - vertex.y };
  const v2 = { x: b.x - vertex.x, y: b.y - vertex.y };
  const dot = v1.x * v2.x + v1.y * v2.y;
  const cross = v1.x * v2.y - v1.y * v2.x;
  return Math.atan2(cross, dot);
}

function polygonArea(pts: Vec2[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(area) / 2;
}

function polygonPath(rings: readonly (readonly Vec2[])[]): string {
  return rings.map((ring) => ring.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ') + ' Z').join(' ');
}

function nextRegionName(prefix: 'Zone' | 'Pad', names: readonly string[]): string {
  const existing = new Set(names.map((name) => name.trim().toLowerCase()));
  let index = 1;
  while (existing.has(`${prefix} ${index}`.toLowerCase())) index += 1;
  return `${prefix} ${index}`;
}

const SITE_PAD_SELECTION_PREFIX = 'site-pad:';
const sitePadSelectionKey = (id: string) => `${SITE_PAD_SELECTION_PREFIX}${id}`;
const sitePadIdFromSelectionKey = (key: string): string | null => key.startsWith(SITE_PAD_SELECTION_PREFIX) ? key.slice(SITE_PAD_SELECTION_PREFIX.length) : null;

function pathLength(pts: Vec2[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return len;
}

const TOOL_BUTTONS: { tool: Tool; icon: string; commandId: CommandId }[] = [
  { tool: 'select', icon: '↖', commandId: 'tool.select' },
  { tool: 'wall', icon: '╱', commandId: 'tool.wall' },
  { tool: 'rectangle-room', icon: '▭', commandId: 'tool.rectangle-room' },
  { tool: 'door', icon: '◔', commandId: 'tool.door' },
  { tool: 'window', icon: '═', commandId: 'tool.window' },
  { tool: 'item', icon: '▣', commandId: 'tool.furniture' },
  { tool: 'column', icon: '▥', commandId: 'tool.column' },
  { tool: 'beam', icon: '━', commandId: 'tool.beam' },
  { tool: 'railing', icon: '╫', commandId: 'tool.railing' },
  { tool: 'stair', icon: '⧾', commandId: 'tool.stair' },
  { tool: 'slab', icon: '▱', commandId: 'tool.slab' },
  { tool: 'slab-opening', icon: '▢', commandId: 'tool.slabOpening' },
  { tool: 'zone', icon: '◇', commandId: 'tool.zone' },
  { tool: 'roof', icon: '⌂', commandId: 'tool.roof' },
  { tool: 'site-pad', icon: '⬡', commandId: 'tool.sitePad' },
  { tool: 'revision-cloud', icon: '☁', commandId: 'tool.revisionCloud' },
  { tool: 'wiring', icon: '⚡', commandId: 'tool.wiring' },
  { tool: 'dimension', icon: '↔', commandId: 'tool.dimension' },
  { tool: 'label', icon: 'T', commandId: 'tool.label' },
  { tool: 'split', icon: '✂', commandId: 'tool.split' },
  { tool: 'measure', icon: '⌁', commandId: 'tool.measure' },
  { tool: 'guide-line', icon: '⸺', commandId: 'tool.guideLine' },
  { tool: 'guide-point', icon: '⦿', commandId: 'tool.guidePoint' },
  { tool: 'offset', icon: '∥', commandId: 'drafting.offset' },
  { tool: 'trim', icon: '⊢', commandId: 'drafting.trim' },
  { tool: 'extend', icon: '⊣', commandId: 'drafting.extend' },
  { tool: 'fillet', icon: '⌒', commandId: 'drafting.fillet' },
  { tool: 'chamfer', icon: '∠', commandId: 'drafting.chamfer' },
  { tool: 'array', icon: '⊞', commandId: 'drafting.array' },
  { tool: 'section-mark', icon: '✂', commandId: 'tool.section-mark' },
  { tool: 'elevation-marker', icon: '◉', commandId: 'tool.elevation-marker' },
];
const STRUCTURAL_TOOLS = new Set<Tool>(['column', 'beam', 'railing', 'stair']);
const REGION_TOOLS = new Set<Tool>(['slab', 'slab-opening', 'zone', 'roof', 'site-pad']);
const LAYER_EDITING_TOOLS = new Set<Tool>(['wall', 'rectangle-room', 'door', 'window', 'item', 'column', 'beam', 'railing', 'stair', 'slab', 'slab-opening', 'zone', 'roof', 'site-pad', 'wiring', 'revision-cloud', 'dimension', 'label', 'calibrate', 'split', 'guide-line', 'guide-point', 'offset', 'trim', 'extend', 'fillet', 'chamfer', 'array']);
const MAX_TYPED_RECTANGLE_DIAGONAL_METRES = Math.SQRT2 * MAX_RECTANGLE_ROOM_SIDE_METRES;
/** Narrowest door/window the two-click placement will commit, so a stray double click is not an opening. */
const MIN_OPENING_WIDTH_METRES = 0.05;
/**
 * Evidence-based threshold (P0.5) above which the interactive viewport switches
 * its visual rendering from SVG DOM to a Canvas 2D underlay. The P0.2 baseline
 * measured the valid-large fixture at 36,009 SVG elements / 247 ms mount
 * (within budget) and raw pro at 72,153 / 463 ms (degradation). The threshold
 * sits at the large-fixture point so the validated corpus continues to use the
 * SVG renderer (preserving e2e locators and the performance harness) while
 * larger plans get the canvas underlay. The SVG interaction layer (hit-lines,
 * selection handles, overlays) and the `role="application"` accessibility
 * surface always remain, so selection parity and accessible controls are
 * preserved either way. SVG/PNG export is unaffected.
 */
export const CANVAS_VIEWPORT_SVG_ELEMENT_THRESHOLD = 36_000;

/** Test-only override for the canvas-viewport threshold. Production code leaves this null. */
export let canvasViewportThresholdOverride: number | null = null;
/** Test-only setter for the threshold override. */
// eslint-disable-next-line react-refresh/only-export-components -- test-only override hook for the canvas-viewport threshold.
export function setCanvasViewportThresholdOverride(value: number | null): void { canvasViewportThresholdOverride = value; }

/**
 * Estimate the SVG element count the visual rendering would produce. Each wall
 * contributes roughly 1 wall-line per plan segment + 1 entity-hit + up to 1
 * door (3 elements) or window (2 elements) opening symbol; each item ~2; each
 * label 1; each dimension 5; each background 1 image. Exported for tests.
 */
// eslint-disable-next-line react-refresh/only-export-components -- exported for threshold tests.
export function estimateSvgElementCount(document: Pick<ProjectDocument, 'walls' | 'openings' | 'items' | 'labels' | 'dimensions' | 'backgrounds' | 'columns' | 'beams' | 'wiringPolylines' | 'slabs' | 'stairs' | 'railings' | 'roofs' | 'zones' | 'leaders' | 'markers' | 'revisionClouds' | 'wallTypes' | 'settings'>): number {
  let count = 0;
  count += document.walls.length * 4; // wall-line, entity-hit, 2 handles
  // Arc walls generate ~8 additional tessellated segments per curved wall.
  count += document.walls.filter((w) => 'curve' in w && w.curve).length * 8;
  count += document.openings.length * 3;
  count += document.items.length * 2;
  count += document.labels.length;
  count += document.dimensions.length * 5;
  count += document.backgrounds.length;
  count += document.columns.length * 2;
  count += document.beams.length * 2;
  count += document.wiringPolylines.length * 2;
  count += document.slabs.reduce((total, slab) => total + 2 + slab.vertices.length + slab.openings.reduce((openingTotal, opening) => openingTotal + opening.length, 0), 0);
  count += document.zones.reduce((total, zone) => total + (zone.geometry ? 2 + zone.geometry.vertices.length : 0), 0);
  count += document.settings.site.flatPads.reduce((total, pad) => total + 2 + pad.vertices.length, 0);
  // Stairs: polygon + centroid + tread lines (up to 20) + arrow
  count += document.stairs.length * (2 + Math.min(20, 10));
  count += document.railings.length * 2;
  count += document.roofs.reduce((total, roof) => total + 3 + roof.vertices.length, 0);
  count += document.leaders.length * 4;
  count += document.markers.length * 3;
  count += document.revisionClouds.length * 6;
  // Hatch primitives: each wall with a wall type and plot-preview gets ~1 hatch polygon.
  count += document.wallTypes?.length ? document.walls.filter((w) => w.typeId).length : 0;
  return count;
}

function RailCommandButton({ commandId, icon, active, dataTour }: { commandId: CommandId; icon: string; active?: boolean; dataTour?: string }) {
  const command = useCommand(commandId);
  return <CommandButton commandId={commandId} data-tour={dataTour} className={active ? 'is-active' : ''} aria-pressed={active}><span aria-hidden="true">{icon}</span><small>{command.definition.label}</small></CommandButton>;
}

function formatAngle(angle: number): string {
  const degrees = ((angle * 180 / Math.PI) % 360 + 360) % 360;
  return `${Number(degrees.toFixed(1))}°`;
}

function orthogonalSnap(anchor: Vec2, candidate: SnapResult, constrained: boolean): SnapResult {
  if (!constrained) return candidate;
  const point = constrainOrthogonal(anchor, candidate.point);
  return point.x === candidate.point.x && point.y === candidate.point.y ? candidate : { point, kind: 'orthogonal' };
}

function placementCandidate(snap: SnapResult, source: PlacementCandidate['source'] = 'pointer'): PlacementCandidate {
  return { point: snap.point, snap, source };
}

function useAssetUrls(db: FloorPlanDatabase, document: ProjectDocument): { urls: Map<string, string>; error: string | null } {
  const [urls, setUrls] = useState(new Map<string, string>());
  const [error, setError] = useState<string | null>(null);
  const assetKey = document.backgrounds.map((background) => background.assetId).join(':');
  useEffect(() => {
    let disposed = false;
    let failed = false;
    const created: string[] = [];
    Promise.all(document.backgrounds.map(async (background) => {
      const asset = await getAssetForProject(db, document.id, background.assetId);
      if (!asset) throw new Error(`A local background asset is missing (${background.assetId}).`);
      if (disposed || failed) return null;
      const url = URL.createObjectURL(asset.blob);
      created.push(url);
      return [background.assetId, url] as const;
    })).then((entries) => {
      if (!disposed) { setUrls(new Map(entries.filter((entry): entry is readonly [string, string] => entry !== null))); setError(null); }
    }).catch((assetError: unknown) => {
      failed = true;
      created.forEach((url) => URL.revokeObjectURL(url));
      if (!disposed) { setUrls(new Map()); setError(assetError instanceof Error ? assetError.message : 'Local backgrounds could not be loaded.'); }
    });
    return () => {
      disposed = true;
      created.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [assetKey, db, document.backgrounds, document.id]);
  return { urls, error };
}

/** Return the approximate plan position of an entity by its ID, or null if unknown. */
function entityPosition(document: ProjectDocument, id: string): Vec2 | null {
  const wall = document.walls.find((e) => e.id === id);
  if (wall) {
    const start = document.vertices.find((v) => v.id === wall.startVertexId);
    const end = document.vertices.find((v) => v.id === wall.endVertexId);
    if (start && end) return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  }
  const room = document.rooms.find((e) => e.id === id);
  if (room) {
    const geo = room.wallIds.length > 0 ? (() => {
      const pts: Vec2[] = [];
      for (const wid of room.wallIds) {
        const w = document.walls.find((entry) => entry.id === wid);
        const v = w && document.vertices.find((entry) => entry.id === w.startVertexId);
        if (v) pts.push({ x: v.x, y: v.y });
      }
      return pts;
    })() : [];
    if (geo.length > 0) {
      const cx = geo.reduce((s, p) => s + p.x, 0) / geo.length;
      const cy = geo.reduce((s, p) => s + p.y, 0) / geo.length;
      return { x: cx, y: cy };
    }
    return null;
  }
  const opening = document.openings.find((e) => e.id === id);
  if (opening) {
    const hostWall = document.walls.find((w) => w.id === opening.wallId);
    if (hostWall) {
      const start = document.vertices.find((v) => v.id === hostWall.startVertexId);
      const end = document.vertices.find((v) => v.id === hostWall.endVertexId);
      if (start && end) {
        const t = (opening.offset + opening.width / 2) / Math.max(0.001, distance(start, end));
        return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
      }
    }
  }
  const item = document.items.find((e) => e.id === id);
  if (item) return { x: item.transform.x, y: item.transform.y };
  const stair = document.stairs.find((e) => e.id === id);
  if (stair) return { x: (stair.startX + stair.endX) / 2, y: (stair.startY + stair.endY) / 2 };
  const col = document.columns.find((e) => e.id === id);
  if (col) return { x: col.x, y: col.y };
  const beam = document.beams.find((e) => e.id === id);
  if (beam) return { x: (beam.startX + beam.endX) / 2, y: (beam.startY + beam.endY) / 2 };
  const slab = document.slabs.find((e) => e.id === id);
  if (slab && slab.vertices.length > 0) {
    const cx = slab.vertices.reduce((s, v) => s + v.x, 0) / slab.vertices.length;
    const cy = slab.vertices.reduce((s, v) => s + v.y, 0) / slab.vertices.length;
    return { x: cx, y: cy };
  }
  const zone = document.zones.find((e) => e.id === id);
  if (zone && zone.geometry && zone.geometry.vertices.length > 0) {
    const cx = zone.geometry.vertices.reduce((s, v) => s + v.x, 0) / zone.geometry.vertices.length;
    const cy = zone.geometry.vertices.reduce((s, v) => s + v.y, 0) / zone.geometry.vertices.length;
    return { x: cx, y: cy };
  }
  const roof = document.roofs.find((e) => e.id === id);
  if (roof && roof.vertices.length > 0) {
    const cx = roof.vertices.reduce((s, v) => s + v.x, 0) / roof.vertices.length;
    const cy = roof.vertices.reduce((s, v) => s + v.y, 0) / roof.vertices.length;
    return { x: cx, y: cy };
  }
  const sitePad = document.settings.site.flatPads.find((e) => e.id === id);
  if (sitePad && sitePad.vertices.length > 0) {
    const cx = sitePad.vertices.reduce((s, v) => s + v.x, 0) / sitePad.vertices.length;
    const cy = sitePad.vertices.reduce((s, v) => s + v.y, 0) / sitePad.vertices.length;
    return { x: cx, y: cy };
  }
  const railing = document.railings.find((e) => e.id === id);
  if (railing && railing.vertices.length > 0) return { x: railing.vertices[0].x, y: railing.vertices[0].y };
  return null;
}

function entityKind(document: ProjectDocument, id: string): 'wall' | 'opening' | 'item' | 'label' | 'dimension' | 'background' | 'room' | 'guide-line' | 'guide-point' | 'column' | 'beam' | 'wiring-polyline' | 'slab' | 'stair' | 'railing' | 'roof' | 'zone' | 'site-pad' | 'leader' | 'marker' | 'revision-cloud' | 'dimension-style' | 'section-line' | 'elevation' | null {
  const sitePadId = sitePadIdFromSelectionKey(id);
  if (sitePadId && document.settings.site.flatPads.some((entry) => entry.id === sitePadId)) return 'site-pad';
  if (document.rooms.some((entry) => entry.id === id)) return 'room';
  if (document.walls.some((entry) => entry.id === id)) return 'wall';
  if (document.openings.some((entry) => entry.id === id)) return 'opening';
  if (document.items.some((entry) => entry.id === id)) return 'item';
  if (document.labels.some((entry) => entry.id === id)) return 'label';
  if (document.dimensions.some((entry) => entry.id === id)) return 'dimension';
  if (document.backgrounds.some((entry) => entry.id === id)) return 'background';
  if (document.guideLines.some((entry) => entry.id === id)) return 'guide-line';
  if (document.guidePoints.some((entry) => entry.id === id)) return 'guide-point';
  if (document.columns.some((entry) => entry.id === id)) return 'column';
  if (document.beams.some((entry) => entry.id === id)) return 'beam';
  if (document.wiringPolylines.some((entry) => entry.id === id)) return 'wiring-polyline';
  if (document.slabs.some((entry) => entry.id === id)) return 'slab';
  if (document.stairs.some((entry) => entry.id === id)) return 'stair';
  if (document.railings.some((entry) => entry.id === id)) return 'railing';
  if (document.roofs.some((entry) => entry.id === id)) return 'roof';
  if (document.zones.some((entry) => entry.id === id)) return 'zone';
  if (document.leaders.some((entry) => entry.id === id)) return 'leader';
  if (document.markers.some((entry) => entry.id === id)) return 'marker';
  if (document.revisionClouds.some((entry) => entry.id === id)) return 'revision-cloud';
  if (document.dimensionStyles.some((entry) => entry.id === id)) return 'dimension-style';
  if (document.sectionLines.some((entry) => entry.id === id)) return 'section-line';
  if (document.elevations.some((entry) => entry.id === id)) return 'elevation';
  return null;
}

function PropertyField({ label, value, suffix, disabled, onCommit }: { label: string; value: number; suffix?: string; disabled?: boolean; onCommit: (value: number) => void }) {
  return <label className="property-field"><span>{label}</span><div><input key={value} disabled={disabled} defaultValue={Number(value.toFixed(4))} inputMode="decimal" onBlur={(event) => onCommit(Number(event.target.value))} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />{suffix && <small>{suffix}</small>}</div></label>;
}

function LengthField({ label, value, unit, disabled, onCommit }: { label: string; value: number; unit: ProjectDocument['settings']['displayUnit']; disabled?: boolean; onCommit: (value: number) => void }) {
  return <label className="property-field"><span>{label}</span><div><input key={value} disabled={disabled} defaultValue={unit === 'metric' ? Number(value.toFixed(4)) : formatLength(value, unit)} onBlur={(event) => { const parsed = parseLength(event.target.value, unit); if (parsed !== null && Number.isFinite(parsed) && parsed > 0) onCommit(parsed); else event.currentTarget.value = unit === 'metric' ? String(Number(value.toFixed(4))) : formatLength(value, unit); }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} /><small>{unit === 'metric' ? 'm' : 'unit'}</small></div></label>;
}

type StructuralLengthConstraint = 'finite' | 'positive' | 'nonnegative';

function StructuralLengthField({ label, value, unit, constraint = 'finite', disabled, onCommit, onInvalid }: { label: string; value: number; unit: ProjectDocument['settings']['displayUnit']; constraint?: StructuralLengthConstraint; disabled?: boolean; onCommit: (value: number) => boolean | void; onInvalid: (message: string) => void }) {
  const displayed = formatLength(value, unit);
  return <label className="property-field"><span>{label}</span><div><input
    key={`${value}-${unit}`}
    disabled={disabled}
    defaultValue={displayed}
    maxLength={MAX_DRAWING_INPUT_LENGTH}
    inputMode="decimal"
    onBlur={(event) => {
      const parsed = parseLength(event.currentTarget.value, unit);
      if (parsed !== null && Number.isFinite(parsed)
        && (constraint === 'finite' || (constraint === 'positive' ? parsed > 0 : parsed >= 0))) {
        if (onCommit(parsed) === false) event.currentTarget.value = displayed;
      }
      else {
        event.currentTarget.value = displayed;
        onInvalid(`${label} must be ${constraint === 'positive' ? 'a positive' : constraint === 'nonnegative' ? 'a nonnegative' : 'a finite'} length.`);
      }
    }}
    onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
  /><small>{unit === 'metric' ? 'm' : 'unit'}</small></div></label>;
}

function structuralLineLengthError(length: number): string | null {
  if (!Number.isFinite(length)) return 'Structural line length must be finite.';
  if (length + drawingLengthTolerance(MIN_TYPED_DRAWING_LENGTH_METRES) < MIN_TYPED_DRAWING_LENGTH_METRES) return `Structural lines must be at least ${MIN_TYPED_DRAWING_LENGTH_METRES} m long.`;
  if (length - drawingLengthTolerance(MAX_TYPED_WALL_LENGTH_METRES) > MAX_TYPED_WALL_LENGTH_METRES) return `Structural lines may not exceed ${MAX_TYPED_WALL_LENGTH_METRES.toLocaleString('en-US')} m.`;
  return null;
}

function OpeningSymbol({ opening, wall, start, end, selected, onPointerDown }: { opening: Opening; wall: Wall; start: Vertex; end: Vertex; selected: boolean; onPointerDown: (event: ReactPointerEvent<SVGGElement>) => void }) {
  const wallIsCurved = isCurvedWall(wall);
  let direction: Vec2;
  if (wallIsCurved) {
    const arcLen = signedArcLength(wall.curve!, start, end);
    const midOffset = opening.offset + opening.width / 2;
    const t = arcLen > 0 ? Math.max(0, Math.min(1, midOffset / arcLen)) : 0;
    direction = normalize(arcTangentAtT(wall.curve!, start, end, t));
  } else {
    direction = normalize({ x: end.x - start.x, y: end.y - start.y });
  }
  const begin = pointAtWallOffset(start, end, opening.offset, wall);
  const finish = pointAtWallOffset(start, end, opening.offset + opening.width, wall);
  const angle = Math.atan2(direction.y, direction.x) * 180 / Math.PI;

  if (opening.kind === 'door') {
    const subtypeElements = doorSubtypeGeometry(opening, start, end, wall);
    const clearancePoints = opening.subtype === 'hinged' || opening.subtype === 'double'
      ? doorSwingClearance(opening, start, end, wall) : null;
    const walkwayPoints = doorWalkwayClearance(opening, start, end, wall);
    const clearancePath = clearancePoints ? clearancePoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ') + ' Z' : null;

    return <g data-eid={opening.id} className={`opening-symbol ${selected ? 'is-selected' : ''}${opening.phase && opening.phase !== 'existing' ? ` phase-${opening.phase}` : ''}`} onPointerDown={onPointerDown}>
      <line className="entity-hit" x1={begin.x} y1={begin.y} x2={finish.x} y2={finish.y} />
      {/* Walkway clearance zone (dashed) */}
      {walkwayPoints.length === 4 && <polygon className="clearance-walkway" points={`${walkwayPoints[0].x},${walkwayPoints[0].y} ${walkwayPoints[1].x},${walkwayPoints[1].y} ${walkwayPoints[2].x},${walkwayPoints[2].y} ${walkwayPoints[3].x},${walkwayPoints[3].y}`} />}
      {/* Door-swing clearance zone (translucent fill) */}
      {clearancePath && <path className="clearance-swing" d={clearancePath} />}
      {/* Subtype-specific door rendering */}
      {subtypeElements.leafs?.map((leaf, i) => <g key={i}>
        <line className="opening-line" x1={leaf.hinge.x} y1={leaf.hinge.y} x2={leaf.leafEnd.x} y2={leaf.leafEnd.y} />
        <path className="door-swing" d={`M ${leaf.arcEnd.x} ${leaf.arcEnd.y} A ${opening.width} ${opening.width} 0 0 ${leaf.arcSweepFlag} ${leaf.leafEnd.x} ${leaf.leafEnd.y}`} />
      </g>)}
      {subtypeElements.panels?.map((panel, i) =>
        <line key={i} className="door-panel" x1={panel.start.x} y1={panel.start.y} x2={panel.end.x} y2={panel.end.y} strokeWidth={panel.sideOffset * 2} />
      )}
      {subtypeElements.dashedSlot && <line className="pocket-slot" x1={subtypeElements.dashedSlot.start.x} y1={subtypeElements.dashedSlot.start.y} x2={subtypeElements.dashedSlot.end.x} y2={subtypeElements.dashedSlot.end.y} />}
      {subtypeElements.foldPoints && subtypeElements.foldPoints.length > 1 && <polyline className="folding-lines" fill="none" points={subtypeElements.foldPoints.map((p) => `${p.x},${p.y}`).join(' ')} />}
    </g>;
  }

  // Window subtypes
  const windowSubtype = 'subtype' in opening ? (opening as WindowOpening).subtype ?? 'fixed' : 'fixed';
  const openingPhaseClass2 = opening.phase && opening.phase !== 'existing' ? ` phase-${opening.phase}` : '';
  return <g className={`opening-symbol ${selected ? 'is-selected' : ''}${openingPhaseClass2}`} onPointerDown={onPointerDown}>
    <line className="entity-hit" x1={begin.x} y1={begin.y} x2={finish.x} y2={finish.y} />
    {windowSubtype === 'casement' ? (() => {
      const winGeo = windowSubtypeGeometry(opening as WindowOpening, start, end, wall);
      return winGeo.leafs?.map((leaf, i) => <g key={i}>
        <line className="opening-line" x1={leaf.hinge.x} y1={leaf.hinge.y} x2={leaf.leafEnd.x} y2={leaf.leafEnd.y} />
        <path className="door-swing" d={`M ${leaf.arcEnd.x} ${leaf.arcEnd.y} A ${opening.width} ${opening.width} 0 0 ${leaf.arcSweepFlag} ${leaf.leafEnd.x} ${leaf.leafEnd.y}`} />
      </g>);
    })() : windowSubtype === 'sliding' ? <g transform={`translate(${begin.x} ${begin.y}) rotate(${angle})`}>
      <line className="opening-line" x1="0.02" y1={-wall.thickness * 0.32} x2={opening.width * 0.98} y2={-wall.thickness * 0.32} />
      <line className="opening-line" x1="0" y1={-wall.thickness * 0.2} x2={opening.width} y2={-wall.thickness * 0.2} />
      <line className="opening-line" x1="0.02" y1={wall.thickness * 0.2} x2={opening.width * 0.98} y2={wall.thickness * 0.2} />
      <line className="opening-line" x1="0" y1={wall.thickness * 0.32} x2={opening.width} y2={wall.thickness * 0.32} />
    </g> : <g transform={`translate(${begin.x} ${begin.y}) rotate(${angle})`}>
      <line className="opening-line" x1="0" y1={-wall.thickness * 0.28} x2={opening.width} y2={-wall.thickness * 0.28} />
      <line className="opening-line" x1="0" y1={wall.thickness * 0.28} x2={opening.width} y2={wall.thickness * 0.28} />
    </g>}
  </g>;
}

interface PlanEditorProps { db: FloorPlanDatabase; store: StoreApi<DocumentState>; initialCamera?: ViewportCamera; onCameraChange?: (camera: ViewportCamera) => void }

export function PlanEditor({ db, store, initialCamera, onCameraChange }: PlanEditorProps) {
  const document = useStore(store, (state) => state.document);
  const undoStack = useStore(store, (state) => state.undoStack);
  const redoStack = useStore(store, (state) => state.redoStack);
  const undoCount = undoStack.length;
  const redoCount = redoStack.length;
  const activeLayerId = useWorkspaceStore((state) => state.activeLayerId) ?? document.layers[0].id;
  const selectedIds = useWorkspaceStore((state) => state.selectedIds);
  const tool = useWorkspaceStore((state) => state.tool);
  const select = useWorkspaceStore((state) => state.select);
  const setTool = useWorkspaceStore((state) => state.setTool);
  const setActiveLayer = useWorkspaceStore((state) => state.setActiveLayer);
  const effectiveProMode = useEffectiveProMode();
  const svgRef = useRef<SVGSVGElement>(null);
  const drawingInputRef = useRef<HTMLInputElement>(null);
  const cadInputRef = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState<ViewportCamera>(initialCamera ?? { x: 400, y: 280, zoom: 50 });
  const lastSentCameraRef = useRef<ViewportCamera | null>(null);
  useEffect(() => {
    if (onCameraChange && (
      !lastSentCameraRef.current ||
      lastSentCameraRef.current.x !== camera.x ||
      lastSentCameraRef.current.y !== camera.y ||
      lastSentCameraRef.current.zoom !== camera.zoom
    )) {
      lastSentCameraRef.current = camera;
      onCameraChange(camera);
    }
  }, [camera, onCameraChange]);
  const [viewport, setViewport] = useState({ width: 800, height: 600 });
  const [draft, setDraft] = useState<DraftLine | null>(null);
  const [openingDraft, setOpeningDraft] = useState<OpeningDraft | null>(null);
  const [rectangleRoomDraft, setRectangleRoomDraft] = useState<RectangleRoomDraft | null>(null);
  const [drawingText, setDrawingText] = useState<string | null>(null);
  const [cadText, setCadText] = useState<string>('');
  const [lockedAngle, setLockedAngle] = useState<number | null>(null);
  const [drawingGestureError, setDrawingGestureError] = useState<string | null>(null);
  const [measure, setMeasure] = useState<DraftLine | null>(null);
  const [measureFixed, setMeasureFixed] = useState(false);
  const [measureMode] = useState<MeasureMode>('distance');
  const [measurePoints, setMeasurePoints] = useState<Vec2[]>([]);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [wallDrag, setWallDrag] = useState<WallDragMode | null>(null);
  const [pan, setPan] = useState<{ client: Vec2; camera: ViewportCamera } | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [message, setMessage] = useState<string>('Select a tool to begin. All changes stay on this device.');
  const [importOpen, setImportOpen] = useState(false);
  const [furnitureOpen, setFurnitureOpen] = useState(false);
  const [furnitureChoice, setFurnitureChoice] = useState<FurnitureChoice | null>(null);
  const [furniturePlacement, setFurniturePlacement] = useState<PlacementSession | null>(null);
  const furniturePlacementRef = useRef<PlacementSession | null>(null);
  const [furnitureDrag, setFurnitureDrag] = useState<FurnitureDrag | null>(null);
  const [structuralDialog, setStructuralDialog] = useState<StructuralTool | null>(null);
  const [structuralParameters, setStructuralParameters] = useState<StructuralPlacementParameters | null>(null);
  const [structuralPlacement, setStructuralPlacement] = useState<StructuralPlacementSession | null>(null);
  const structuralPlacementRef = useRef<StructuralPlacementSession | null>(null);
  const [structuralDrag, setStructuralDrag] = useState<FurnitureDrag | null>(null);
  const [stairParameters, setStairParameters] = useState<StairPlacementParameters | null>(null);
  const [revisionCloudPlacement, setRevisionCloudPlacement] = useState<PlacementSession | null>(null);
  const revisionCloudPlacementRef = useRef<PlacementSession | null>(null);
  const [wiringPlacement, setWiringPlacement] = useState<PlacementSession | null>(null);
  const wiringPlacementRef = useRef<PlacementSession | null>(null);
  const [sectionLinePlacement, setSectionLinePlacement] = useState<PlacementSession | null>(null);
  const sectionLinePlacementRef = useRef<PlacementSession | null>(null);
  const [elevationPlacement, setElevationPlacement] = useState<PlacementSession | null>(null);
  const elevationPlacementRef = useRef<PlacementSession | null>(null);
  const [regionPlacement, setRegionPlacement] = useState<RegionPlacementState | null>(null);
  const regionPlacementRef = useRef<RegionPlacementState | null>(null);
  const [labelPoint, setLabelPoint] = useState<Vec2 | null>(null);
  const [labelText, setLabelText] = useState('');
  const [calibrationPoints, setCalibrationPoints] = useState<Vec2[]>([]);
  const [calibrationDistance, setCalibrationDistance] = useState('');
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; entityId: string } | null>(null);
  const [calibrationUnit, setCalibrationUnit] = useState(document.settings.displayUnit === 'metric' ? 'm' : 'ft');
  // Touch pointer tracking for pinch-zoom (replaces targetTouches logic).
  const touchPointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const [pinchDistance, setPinchDistance] = useState<number | null>(null);
  // Pro drafting state
  const [guideDraft, setGuideDraft] = useState<{ start: Vec2; current: Vec2 } | null>(null);
  const [draftingVerbState, setDraftingVerbState] = useState<{
    kind: 'offset' | 'trim' | 'extend' | 'fillet' | 'chamfer' | 'array' | null;
    step: number;
    wallIds: string[];
    point1: Vec2 | null;
    point2: Vec2 | null;
    value: string;
    numValue: number;
    error: string | null;
  }>({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null });
  const assets = useAssetUrls(db, document);
  const urls = assets.urls;
  const indexes = useMemo(() => indexProjectDocument(document), [document]);

  // Mitred corner patches, per layer, filling the notches left by butt-capped wall ends.
  const wallJoinsByLayer = useMemo(() => {
    const byLayer = new Map<string, WallJoinPatch[]>();
    for (const layer of document.layers) {
      if (!layer.visible) continue;
      const layerWalls = document.walls.filter((wall) => wall.layerId === layer.id && isPhaseVisible(wall.phase, document.settings.phaseFilter));
      if (layerWalls.length < 2) continue;
      const patches = wallJoinPatches(layerWalls, indexes.verticesById);
      if (patches.length > 0) byLayer.set(layer.id, patches);
    }
    return byLayer;
  }, [document.layers, document.walls, document.settings.phaseFilter, indexes.verticesById]);

  // Compute room geometry (points, area, perimeter) from persisted room wallIds.
  const roomGeometries = useMemo(() => {
    const map = new Map<string, { points: Vec2[]; area: number; perimeter: number }>();
    for (const room of document.rooms) {
      const wallEntities = room.wallIds
        .map((wid) => document.walls.find((w) => w.id === wid))
        .filter((w): w is Wall => w !== undefined);
      if (wallEntities.length < 3) continue;
      const pts: Vec2[] = [];
      const vmap = new Map(document.vertices.map((v) => [v.id, v]));
      for (const wall of wallEntities) {
        const start = vmap.get(wall.startVertexId);
        if (!start) { pts.length = 0; break; }
        pts.push({ x: start.x, y: start.y });
      }
      if (pts.length < 3) continue;
      let area = 0;
      for (let i = 0; i < pts.length; i += 1) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        area += a.x * b.y - b.x * a.y;
      }
      area = Math.abs(area) / 2;
      let perimeter = 0;
      for (let i = 0; i < pts.length; i += 1) {
        perimeter += Math.hypot(pts[(i + 1) % pts.length].x - pts[i].x, pts[(i + 1) % pts.length].y - pts[i].y);
      }
      map.set(room.id, { points: pts, area, perimeter });
    }
    return map;
  }, [document]);

  const activeRooms = useMemo(
    () => document.rooms.filter((r) => r.layerId === activeLayerId),
    [document.rooms, activeLayerId],
  );
  const totalArea = useMemo(
    () => document.rooms.reduce((sum, r) => sum + (roomGeometries.get(r.id)?.area ?? 0), 0),
    [document.rooms, roomGeometries],
  );
  const totalPerimeter = useMemo(
    () => document.rooms.reduce((sum, r) => sum + (roomGeometries.get(r.id)?.perimeter ?? 0), 0),
    [document.rooms, roomGeometries],
  );
  const handleAutoFurnish = useCallback(() => {
    if (!effectiveProMode) { setMessage('Auto-furnish requires Pro mode.'); return; }
    const currentDocument = store.getState().document;
    const { items } = applyAutoFurnish(currentDocument, ORIGINAL_CATALOG);
    if (items.length === 0) { setMessage('No rooms need furnishing — they either lack geometry or already have furniture.'); return; }
    try {
      store.getState().execute(`Auto-furnish ${items.length} item${items.length !== 1 ? 's' : ''}`, (draft) => {
        for (const item of items) {
          draft.items.push(item);
        }
      });
      setMessage(`Auto-furnish placed ${items.length} item${items.length !== 1 ? 's' : ''}.`);
      select([]);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Auto-furnish could not be completed.'); }
  }, [effectiveProMode, store, setMessage, select]);
  const releaseRectangleRoomPointer = useCallback((pointerId: number) => {
    const svg = svgRef.current;
    if (svg?.hasPointerCapture(pointerId)) svg.releasePointerCapture(pointerId);
  }, []);
  const resetDrawingInput = useCallback(() => {
    setDrawingText(null);
    setCadText('');
    setLockedAngle(null);
    setDrawingGestureError(null);
  }, []);
  const clearRectangleRoomDraft = useCallback(() => {
    setRectangleRoomDraft((current) => {
      if (current) releaseRectangleRoomPointer(current.pointerId);
      return null;
    });
  }, [releaseRectangleRoomPointer]);
  const updateFurniturePlacement = useCallback((event: PlacementEvent): PlacementSession | null => {
    const current = furniturePlacementRef.current;
    if (!current) return null;
    const next = transitionPlacement(current, event);
    furniturePlacementRef.current = next;
    setFurniturePlacement(next);
    return next;
  }, []);
  const updateStructuralPlacement = useCallback((event: PlacementEvent<StructuralPlacementParameters>): StructuralPlacementSession | null => {
    const current = structuralPlacementRef.current;
    if (!current) return null;
    const next = transitionPlacement(current, event);
    structuralPlacementRef.current = next;
    setStructuralPlacement(next);
    return next;
  }, []);
  const updateRevisionCloudPlacement = useCallback((event: PlacementEvent): PlacementSession | null => {
    const current = revisionCloudPlacementRef.current;
    if (!current) return null;
    const next = transitionPlacement(current, event);
    revisionCloudPlacementRef.current = next;
    setRevisionCloudPlacement(next);
    return next;
  }, []);
  const updateRegionPlacement = useCallback((event: PlacementEvent): RegionPlacementState | null => {
    const current = regionPlacementRef.current;
    if (!current?.session) return current;
    const next = { ...current, session: transitionPlacement(current.session, event) };
    regionPlacementRef.current = next;
    setRegionPlacement(next);
    return next;
  }, []);
  const clearRegionPlacement = useCallback(() => {
    const current = regionPlacementRef.current;
    if (current?.session) transitionPlacement(current.session, { type: 'cancel' });
    regionPlacementRef.current = null;
    setRegionPlacement(null);
  }, []);
  const updateWiringPlacement = useCallback((event: PlacementEvent): PlacementSession | null => {
    const current = wiringPlacementRef.current;
    if (!current || current.stage !== 'placement') return null;
    const next = transitionPlacement(current, event);
    if (next === current) return current;
    wiringPlacementRef.current = next;
    setWiringPlacement(next);
    return next;
  }, []);
  const clearWiringPlacement = useCallback(() => {
    wiringPlacementRef.current = null;
    setWiringPlacement(null);
  }, []);
  const updateSectionLinePlacement = useCallback((event: PlacementEvent): PlacementSession | null => {
    const current = sectionLinePlacementRef.current;
    if (!current) return null;
    const next = transitionPlacement(current, event);
    sectionLinePlacementRef.current = next;
    setSectionLinePlacement(next);
    return next;
  }, []);
  const clearSectionLinePlacement = useCallback(() => {
    sectionLinePlacementRef.current = null;
    setSectionLinePlacement(null);
  }, []);
  const updateElevationPlacement = useCallback((event: PlacementEvent): PlacementSession | null => {
    const current = elevationPlacementRef.current;
    if (!current) return null;
    const next = transitionPlacement(current, event);
    elevationPlacementRef.current = next;
    setElevationPlacement(next);
    return next;
  }, []);
  const clearElevationPlacement = useCallback(() => {
    elevationPlacementRef.current = null;
    setElevationPlacement(null);
  }, []);
  const rectangleRoomDraftRef = useRef(rectangleRoomDraft);
  useEffect(() => { rectangleRoomDraftRef.current = rectangleRoomDraft; }, [rectangleRoomDraft]);
  useEffect(() => () => {
    const current = rectangleRoomDraftRef.current;
    if (current) releaseRectangleRoomPointer(current.pointerId);
  }, [releaseRectangleRoomPointer]);

  useEffect(() => {
    if (!useWorkspaceStore.getState().activeLayerId || !document.layers.some((layer) => layer.id === useWorkspaceStore.getState().activeLayerId)) setActiveLayer(document.layers[0].id);
  }, [document.layers, setActiveLayer]);

  useEffect(() => {
    clearRectangleRoomDraft();
    setDraft(null);
    setOpeningDraft(null);
    setWallDrag(null);
    if (furniturePlacementRef.current) updateFurniturePlacement({ type: 'cancel' });
    if (revisionCloudPlacementRef.current) updateRevisionCloudPlacement({ type: 'cancel' });
    clearWiringPlacement();
    if (structuralPlacementRef.current) updateStructuralPlacement({ type: 'cancel' });
    clearRegionPlacement();
    clearSectionLinePlacement();
    clearElevationPlacement();
    furniturePlacementRef.current = null;
    revisionCloudPlacementRef.current = null;
    structuralPlacementRef.current = null;
    setFurniturePlacement(null);
    setRevisionCloudPlacement(null);
    setStructuralPlacement(null);
    setStructuralDialog(null);
    setStructuralParameters(null);
    setStructuralDrag(null);
    setFurnitureChoice(null);
    setFurnitureDrag(null);
    resetDrawingInput();
    if (STRUCTURAL_TOOLS.has(useWorkspaceStore.getState().tool) || REGION_TOOLS.has(useWorkspaceStore.getState().tool)) {
      setTool('select');
      setMessage('Structural placement was canceled because the active layer changed.');
    }
  }, [activeLayerId, clearRectangleRoomDraft, clearRegionPlacement, clearSectionLinePlacement, clearElevationPlacement, clearWiringPlacement, resetDrawingInput, setTool, updateFurniturePlacement, updateRevisionCloudPlacement, updateStructuralPlacement]);

  const previousTool = useRef(tool);
  useEffect(() => {
    if (previousTool.current === tool) return;
    previousTool.current = tool;
    clearRectangleRoomDraft();
    setDraft(null);
    setOpeningDraft(null);
    setWallDrag(null);
    if (tool !== 'item' && furniturePlacementRef.current) {
      updateFurniturePlacement({ type: 'cancel' });
      furniturePlacementRef.current = null;
      setFurniturePlacement(null);
      setFurnitureChoice(null);
      setFurnitureDrag(null);
    }
    if (tool !== 'revision-cloud' && revisionCloudPlacementRef.current) {
      updateRevisionCloudPlacement({ type: 'cancel' });
      revisionCloudPlacementRef.current = null;
      setRevisionCloudPlacement(null);
    }
    if (tool !== 'wiring' && wiringPlacementRef.current) {
      clearWiringPlacement();
    }
    if (!STRUCTURAL_TOOLS.has(tool) && structuralPlacementRef.current) {
      updateStructuralPlacement({ type: 'cancel' });
      structuralPlacementRef.current = null;
      setStructuralPlacement(null);
      setStructuralDialog(null);
      setStructuralParameters(null);
      setStructuralDrag(null);
    }
    if (!REGION_TOOLS.has(tool) && regionPlacementRef.current) clearRegionPlacement();
    if (tool !== 'section-mark' && sectionLinePlacementRef.current) {
      clearSectionLinePlacement();
    }
    if (tool !== 'elevation-marker' && elevationPlacementRef.current) {
      clearElevationPlacement();
    }
    resetDrawingInput();
  }, [clearRectangleRoomDraft, clearRegionPlacement, clearSectionLinePlacement, clearElevationPlacement, clearWiringPlacement, resetDrawingInput, tool, updateFurniturePlacement, updateRevisionCloudPlacement, updateStructuralPlacement]);

  useEffect(() => {
    if (effectiveProMode || (tool !== 'revision-cloud' && tool !== 'wiring' && !STRUCTURAL_TOOLS.has(tool) && !REGION_TOOLS.has(tool))) return;
    if (revisionCloudPlacementRef.current) updateRevisionCloudPlacement({ type: 'cancel' });
    clearWiringPlacement();
    if (structuralPlacementRef.current) updateStructuralPlacement({ type: 'cancel' });
    clearSectionLinePlacement();
    clearElevationPlacement();
    revisionCloudPlacementRef.current = null;
    structuralPlacementRef.current = null;
    clearRegionPlacement();
    setRevisionCloudPlacement(null);
    setStructuralPlacement(null);
    setStructuralDialog(null);
    setStructuralParameters(null);
    setStructuralDrag(null);
    resetDrawingInput();
    setTool('select');
    setMessage('Placement was canceled because Pro mode was disabled.');
  }, [clearRegionPlacement, clearSectionLinePlacement, clearElevationPlacement, clearWiringPlacement, effectiveProMode, resetDrawingInput, setTool, tool, updateRevisionCloudPlacement, updateStructuralPlacement]);

  useEffect(() => {
    if (drawingText === null || !((tool === 'wall' && draft) || (tool === 'rectangle-room' && rectangleRoomDraft) || (tool === 'item' && furniturePlacement) || (tool === 'column' && structuralPlacement) || ((tool === 'beam' || tool === 'railing' || tool === 'stair') && structuralPlacement) || (tool === 'revision-cloud' && revisionCloudPlacement) || (tool === 'wiring' && wiringPlacement) || (REGION_TOOLS.has(tool) && regionPlacement?.session))) return;
    drawingInputRef.current?.focus();
  }, [draft, drawingText, furniturePlacement, rectangleRoomDraft, regionPlacement, revisionCloudPlacement, wiringPlacement, structuralPlacement, tool]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => setViewport({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  const worldPoint = useCallback((clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    return clientToWorld({ x: clientX, y: clientY }, camera, { x: rect?.left ?? 0, y: rect?.top ?? 0 });
  }, [camera]);

  const activeVertices = useMemo(() => document.vertices.filter((vertex) => vertex.layerId === activeLayerId), [activeLayerId, document.vertices]);
  const activeWalls = useMemo(() => document.walls.filter((wall) => wall.layerId === activeLayerId), [activeLayerId, document.walls]);
  const activeLayer = document.layers.find((layer) => layer.id === activeLayerId) ?? document.layers[0];
  useEffect(() => {
    if (!activeLayer.locked || tool === 'site-pad' || (!STRUCTURAL_TOOLS.has(tool) && !REGION_TOOLS.has(tool))) return;
    if (structuralPlacementRef.current) updateStructuralPlacement({ type: 'cancel' });
    structuralPlacementRef.current = null;
    setStructuralPlacement(null);
    setStructuralDialog(null);
    setStructuralParameters(null);
    setStructuralDrag(null);
    clearRegionPlacement();
    resetDrawingInput();
    setTool('select');
    setMessage('Placement was canceled because the active layer was locked.');
  }, [activeLayer.locked, clearRegionPlacement, resetDrawingInput, setTool, tool, updateStructuralPlacement]);
  const wallSnapEntries = useMemo(() => activeWalls.flatMap((wall) => {
    const start = indexes.verticesById.get(wall.startVertexId);
    const end = indexes.verticesById.get(wall.endVertexId);
    if (!start || !end) return [];
    if (wall.curve) {
      return [{ id: wall.id, start, end, curve: { centerX: wall.curve.centerX, centerY: wall.curve.centerY, sweep: wall.curve.sweep } }];
    }
    return [{ id: wall.id, start, end }];
  }), [activeWalls, indexes]);
  const spatialIndex = useMemo(() => buildSpatialIndex(activeVertices, wallSnapEntries, document.settings.grid.spacing || 1), [activeVertices, wallSnapEntries, document.settings.grid.spacing]);
  const snapped = useCallback((point: Vec2, anchor?: Vec2) => snapPoint({
    point, gridSpacing: document.settings.grid.spacing, tolerance: Math.max(document.settings.snap.tolerance, 10 / camera.zoom),
    vertices: activeVertices, walls: wallSnapEntries, grid: document.settings.snap.enabled && document.settings.snap.grid,
    snapVertices: document.settings.snap.enabled && document.settings.snap.vertices,
    snapWalls: document.settings.snap.enabled && document.settings.snap.walls,
    snapV2: true,
    anchor,
    index: spatialIndex,
    gridRotation: document.settings.grid.rotation,
    gridOriginX: document.settings.grid.originX,
    gridOriginY: document.settings.grid.originY,
  }), [activeVertices, camera.zoom, document.settings, spatialIndex, wallSnapEntries]);
  const activeFurnitureWallSegments = useMemo(() => document.walls
    .filter((wall) => wall.layerId === activeLayerId && !isCurvedWall(wall))
    .flatMap((wall) => {
      const start = indexes.verticesById.get(wall.startVertexId);
      const end = indexes.verticesById.get(wall.endVertexId);
      return start && end ? [{ id: wall.id, start, end, thickness: wall.thickness }] : [];
    }), [activeLayerId, document.walls, indexes.verticesById]);
  const drawingMaxMetres = tool === 'rectangle-room' ? MAX_TYPED_RECTANGLE_DIAGONAL_METRES : MAX_TYPED_WALL_LENGTH_METRES;
  const drawingLengthStatus = useMemo(
    () => parseDrawingLength(drawingText ?? '', document.settings.displayUnit, drawingMaxMetres),
    [document.settings.displayUnit, drawingMaxMetres, drawingText],
  );
  const furnitureAngleStatus = useMemo(() => parseDrawingAngle(drawingText ?? ''), [drawingText]);
  const structuralAngleStatus = useMemo(() => parseDrawingAngle(drawingText ?? ''), [drawingText]);
  const cadInputResult = useMemo(() => {
    if (!effectiveProMode || !cadText.trim()) return { kind: 'empty' as const };
    const anchor = draft?.start ?? rectangleRoomDraft?.first ?? structuralPlacement?.accepted.at(-1)?.point ?? revisionCloudPlacement?.accepted.at(-1)?.point ?? wiringPlacement?.accepted.at(-1)?.point ?? regionPlacement?.session?.accepted.at(-1)?.point;
    if (!anchor) return { kind: 'empty' as const };
    return parseCadInput(cadText, anchor, document.settings.displayUnit, drawingMaxMetres);
  }, [cadText, document.settings.displayUnit, drawingMaxMetres, draft?.start, rectangleRoomDraft?.first, regionPlacement?.session?.accepted, revisionCloudPlacement?.accepted, wiringPlacement?.accepted, structuralPlacement?.accepted, effectiveProMode]);
  const wallResolution = useMemo(() => draft
    ? resolveDrawingEndpoint(draft.start, draft.snap, drawingLengthStatus, lockedAngle, MAX_TYPED_WALL_LENGTH_METRES, cadInputResult)
    : null, [draft, drawingLengthStatus, lockedAngle, cadInputResult]);
  const rectangleRoomResolution = useMemo(() => rectangleRoomDraft
    ? resolveDrawingEndpoint(rectangleRoomDraft.first, rectangleRoomDraft.snap, drawingLengthStatus, lockedAngle, MAX_TYPED_RECTANGLE_DIAGONAL_METRES, cadInputResult)
    : null, [drawingLengthStatus, lockedAngle, rectangleRoomDraft, cadInputResult]);
  const rectangleRoomPreviewState = useMemo(() => {
    if (!rectangleRoomDraft || !rectangleRoomResolution || rectangleRoomResolution.error) return { geometry: null, error: null };
    try { return { geometry: deriveRectangleRoom(rectangleRoomDraft.first, rectangleRoomResolution.point), error: null }; }
    catch (error) { return { geometry: null, error: error instanceof Error ? error.message : 'Rectangle room dimensions are invalid.' }; }
  }, [rectangleRoomDraft, rectangleRoomResolution]);
  const rectangleRoomPreview = rectangleRoomPreviewState.geometry;
  const revisionCloudAnchor = revisionCloudPlacement?.accepted.at(-1) ?? null;
  const revisionCloudResolution = useMemo(() => revisionCloudAnchor && revisionCloudPlacement?.preview
    ? resolveDrawingEndpoint(revisionCloudAnchor.point, revisionCloudPlacement.preview.snap, drawingLengthStatus, null, MAX_TYPED_WALL_LENGTH_METRES, cadInputResult)
    : null, [cadInputResult, drawingLengthStatus, revisionCloudAnchor, revisionCloudPlacement?.preview]);
  const wiringAnchor = wiringPlacement?.accepted.at(-1) ?? null;
  const wiringResolution = useMemo(() => wiringAnchor && wiringPlacement?.preview
    ? resolveDrawingEndpoint(wiringAnchor.point, wiringPlacement.preview.snap, drawingLengthStatus, null, MAX_TYPED_WALL_LENGTH_METRES, cadInputResult)
    : null, [cadInputResult, drawingLengthStatus, wiringAnchor, wiringPlacement?.preview]);
  const regionAnchor = regionPlacement?.session?.accepted.at(-1) ?? null;
  const regionResolution = useMemo(() => regionAnchor && regionPlacement?.session?.preview
    ? resolveDrawingEndpoint(regionAnchor.point, regionPlacement.session.preview.snap, drawingLengthStatus, null, MAX_TYPED_WALL_LENGTH_METRES, cadInputResult)
    : null, [cadInputResult, drawingLengthStatus, regionAnchor, regionPlacement?.session?.preview]);
  const structuralLineAnchor = (tool === 'beam' || tool === 'railing' || tool === 'stair') ? structuralPlacement?.accepted[0] ?? null : null;
  const structuralLineResolution = useMemo(() => structuralLineAnchor && structuralPlacement?.preview
    ? resolveDrawingEndpoint(structuralLineAnchor.point, structuralPlacement.preview.snap, drawingLengthStatus, null, MAX_TYPED_WALL_LENGTH_METRES, cadInputResult)
    : null, [cadInputResult, drawingLengthStatus, structuralLineAnchor, structuralPlacement?.preview]);
  const furniturePlacementCandidate = furniturePlacement?.accepted[0] ?? furniturePlacement?.preview ?? null;
  const furniturePlacementPreview = useMemo(() => {
    if (!furnitureChoice || !furniturePlacementCandidate) return null;
    if (furniturePlacement?.rotationExplicit) return { point: furniturePlacementCandidate.point, rotation: furniturePlacement.rotation ?? 0 };
    const wallSnap = snapToWall(furniturePlacementCandidate.point, furnitureChoice.width, furnitureChoice.depth, activeFurnitureWallSegments, document.settings.snap.tolerance * 4);
    return wallSnap ? { point: wallSnap.point, rotation: wallSnap.rotation } : { point: furniturePlacementCandidate.point, rotation: 0 };
  }, [activeFurnitureWallSegments, document.settings.snap.tolerance, furnitureChoice, furniturePlacement?.rotation, furniturePlacement?.rotationExplicit, furniturePlacementCandidate]);
  const structuralColumnCandidate = tool === 'column' ? structuralPlacement?.accepted[0] ?? structuralPlacement?.preview ?? null : null;
  const drawingResolution = tool === 'rectangle-room' ? rectangleRoomResolution : tool === 'wall' ? wallResolution : tool === 'revision-cloud' ? revisionCloudResolution : tool === 'wiring' ? wiringResolution : REGION_TOOLS.has(tool) ? regionResolution : (tool === 'beam' || tool === 'railing' || tool === 'stair') ? structuralLineResolution : null;
  const drawingInputError = drawingText !== null
    ? tool === 'item'
      ? furnitureAngleStatus.status === 'invalid' ? furnitureAngleStatus.message : drawingGestureError
      : tool === 'column'
        ? structuralAngleStatus.status === 'invalid' ? structuralAngleStatus.message : drawingGestureError
      : tool === 'elevation-marker'
        ? structuralAngleStatus.status === 'invalid' ? structuralAngleStatus.message : drawingGestureError
      : drawingResolution?.error ?? rectangleRoomPreviewState.error ?? (drawingLengthStatus.status === 'invalid' ? drawingLengthStatus.message : drawingGestureError)
    : null;

  const reportError = useCallback((error: unknown) => setMessage(error instanceof Error ? error.message : 'The edit could not be completed.'), [setMessage]);
  const reportLockedLayer = () => setMessage('Unlock the layer before editing its entities.');
  const canEditEntities = (ids: readonly string[]) => {
    if (areEntitiesEditable(store.getState().document, ids)) return true;
    reportLockedLayer();
    return false;
  };

  const commitWall = (line: DraftLine, candidateSnap: SnapResult, source: PlacementCandidate['source'] = 'pointer'): boolean => {
    if (!line.placement) return false;
    const completedPlacement = transitionPlacement(line.placement, { type: 'accept', candidate: placementCandidate(candidateSnap, source) });
    if (completedPlacement.completion?.mode !== 'two-point-line') return false;
    const endSnap = completedPlacement.completion.points[1].snap;
    const workspace = useWorkspaceStore.getState();
    const layerId = completedPlacement.owner.layerId;
    if (workspace.tool !== 'wall' || workspace.activeLayerId !== layerId) {
      setDraft(null);
      resetDrawingInput();
      setMessage('Wall drawing was canceled because the active layer or tool changed.');
      return false;
    }
    const layer = store.getState().document.layers.find((entry) => entry.id === layerId);
    if (!layer || layer.locked) { reportLockedLayer(); return false; }
    if (distance(line.start, endSnap.point) + drawingLengthTolerance(MIN_TYPED_DRAWING_LENGTH_METRES) < MIN_TYPED_DRAWING_LENGTH_METRES) return false;
    const state = store.getState();
    const startExisting = line.startVertexId ? indexes.verticesById.get(line.startVertexId) : undefined;
    const endExisting = endSnap.targetId ? indexes.verticesById.get(endSnap.targetId) : undefined;
    const start: Vertex = startExisting ?? { id: createId(), layerId, ...line.start };
    const end: Vertex = endExisting ?? { id: createId(), layerId, ...endSnap.point };
    const wall: Wall = { id: createId(), layerId, startVertexId: start.id, endVertexId: end.id, thickness: 0.2, height: layer.height };
    try {
      state.addWall(wall, [startExisting ? null : start, endExisting ? null : end].filter((vertex): vertex is Vertex => vertex !== null));
      select([wall.id]);
      setMessage(`Wall added · ${formatLength(distance(start, end), document.settings.displayUnit)}`);
      const chainedPlacement = transitionPlacement(createPlacementSession({ mode: 'two-point-line', owner: { tool: 'wall', layerId } }), { type: 'accept', candidate: placementCandidate(endSnap, source) });
      setDraft({ start: endSnap.point, startVertexId: end.id, current: endSnap.point, snap: endSnap, layerId, placement: chainedPlacement });
      resetDrawingInput();
      return true;
    } catch (error) { reportError(error); return false; }
  };

  const commitRectangleRoom = (roomDraft: RectangleRoomDraft, resolution: DrawingEndpointResolution): boolean => {
    const workspace = useWorkspaceStore.getState();
    if (workspace.tool !== 'rectangle-room' || workspace.activeLayerId !== roomDraft.layerId) {
      clearRectangleRoomDraft();
      resetDrawingInput();
      return false;
    }
    try { deriveRectangleRoom(roomDraft.first, resolution.point); }
    catch (error) {
      releaseRectangleRoomPointer(roomDraft.pointerId);
      const errorMessage = error instanceof Error ? error.message : 'Rectangle room dimensions are invalid.';
      setDrawingGestureError(errorMessage);
      setMessage(errorMessage);
      return false;
    }
    clearRectangleRoomDraft();
    resetDrawingInput();
    try {
      const wallIds = store.getState().addRectangleRoom(roomDraft.layerId, roomDraft.first, resolution.point);
      select(wallIds);
      setMessage('Rectangle room walls added. Drag again to add another rectangle room.');
      return true;
    } catch (error) { reportError(error); return false; }
  };

  /** Wall centreline length, arc length for curved walls. */
  const wallCentrelineLength = (wall: Wall, start: Vertex, end: Vertex): number =>
    isCurvedWall(wall) ? signedArcLength(wall.curve, start, end) : distance(start, end);

  /** Distance from the wall start to the point on the wall nearest `point`. */
  const wallOffsetAt = (wall: Wall, start: Vertex, end: Vertex, point: Vec2): number => {
    const wallLength = wallCentrelineLength(wall, start, end);
    const t = isCurvedWall(wall)
      ? closestPointOnArc(point, wall.curve, start, end).t
      : closestPointOnSegment(point, start, end).t;
    return Math.max(0, Math.min(wallLength, t * wallLength));
  };

  const clearOpeningDraft = () => setOpeningDraft(null);

  /**
   * Doors and windows are placed by two clicks on the same wall: the first sets one
   * jamb, the second the other, so the opening is exactly as wide as it was drawn.
   */
  const openingPointerDown = (wall: Wall, point: Vec2, kind: Opening['kind']) => {
    if (!canEditEntities([wall.id])) return;
    const start = indexes.verticesById.get(wall.startVertexId);
    const end = indexes.verticesById.get(wall.endVertexId);
    if (!start || !end) return;
    const offset = wallOffsetAt(wall, start, end, point);
    const label = kind === 'door' ? 'Door' : 'Window';
    if (!openingDraft || openingDraft.wallId !== wall.id || openingDraft.kind !== kind) {
      setOpeningDraft({ wallId: wall.id, kind, startOffset: offset, currentOffset: offset });
      setMessage(`${label} start set — click the other end on the same wall. Esc cancels.`);
      return;
    }
    commitOpening(wall, offset);
  };

  const commitOpening = (wall: Wall, endOffset: number) => {
    const currentDraft = openingDraft;
    if (!currentDraft || currentDraft.wallId !== wall.id) return;
    const start = indexes.verticesById.get(wall.startVertexId);
    const end = indexes.verticesById.get(wall.endVertexId);
    if (!start || !end) return;
    const kind = currentDraft.kind;
    const label = kind === 'door' ? 'Door' : 'Window';
    const wallLength = wallCentrelineLength(wall, start, end);
    const offset = Math.min(currentDraft.startOffset, endOffset);
    const width = Math.abs(endOffset - currentDraft.startOffset);
    if (width < MIN_OPENING_WIDTH_METRES) {
      setMessage(`${label} must be at least ${formatLength(MIN_OPENING_WIDTH_METRES, document.settings.displayUnit)} wide — click further along the wall.`);
      return;
    }
    const openingBase = {
      id: createId(), layerId: wall.layerId, wallId: wall.id,
      offset, width,
      sillHeight: kind === 'door' ? 0 : 0.9, height: kind === 'door' ? 2.1 : 1.2,
    };
    const opening: Opening = kind === 'door'
      ? { ...openingBase, kind: 'door', hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' }
      : { ...openingBase, kind: 'window', subtype: 'fixed' };
    const validation = validateOpeningIntervals([...(indexes.openingsByWallId.get(wall.id) ?? []), opening], wallLength, wall.height);
    if (!validation.valid) { setMessage(validation.errors.join(' · ')); return; }
    clearOpeningDraft();
    try {
      store.getState().addOpening(opening);
      select([opening.id]);
      setTool('select');
      setMessage(`${label} added · ${formatLength(width, document.settings.displayUnit)} wide.`);
    } catch (error) { reportError(error); }
  };

  const commitFurniturePlacement = (): boolean => {
    const current = furniturePlacementRef.current;
    if (!current || current.stage !== 'placement' || !furnitureChoice) return false;
    const currentAngle = drawingText === null ? null : parseDrawingAngle(drawingText);
    if (currentAngle?.status === 'invalid') {
      setDrawingGestureError(currentAngle.message);
      setMessage(currentAngle.message);
      return false;
    }
    const completed = transitionPlacement(current, { type: 'finish' });
    if (completed.completion?.mode !== 'point-rotation' && completed.completion?.mode !== 'parametric-dialog-placement') return false;
    const workspace = useWorkspaceStore.getState();
    if (workspace.tool !== 'item' || workspace.activeLayerId !== completed.owner.layerId) return false;
    const currentDocument = store.getState().document;
    const layer = currentDocument.layers.find((entry) => entry.id === completed.owner.layerId);
    if (!layer || layer.locked) { reportLockedLayer(); return false; }
    const explicitRotation = completed.rotationExplicit;
    const chosenPoint = completed.completion.point.point;
    const wallSnap = explicitRotation ? null : snapToWall(chosenPoint, furnitureChoice.width, furnitureChoice.depth, activeFurnitureWallSegments, document.settings.snap.tolerance * 4);
    const finalPoint = wallSnap?.point ?? chosenPoint;
    const finalRotation = explicitRotation ? completed.completion.rotation ?? 0 : wallSnap?.rotation ?? 0;
    const id = createId();
    const item: PlanItem = {
      id,
      layerId: completed.owner.layerId,
      category: furnitureChoice.category,
      catalogItemId: furnitureChoice.catalogItemId,
      customItemId: furnitureChoice.customItemId,
      width: furnitureChoice.width,
      depth: furnitureChoice.depth,
      height: furnitureChoice.height,
      locked: false,
      color: null,
      materialTag: null,
      transform: { x: finalPoint.x, y: finalPoint.y, elevation: 0, rotation: finalRotation },
    };
    try {
      if (furnitureChoice.customDefinition) {
        store.getState().execute('Place custom furniture', (draftDocument) => {
          draftDocument.customFurnitureDefinitions.push(furnitureChoice.customDefinition!);
          draftDocument.items.push(item);
        });
      } else store.getState().addItem(item);
      furniturePlacementRef.current = null;
      setFurniturePlacement(null);
      const overlapping = findItemOverlaps(id, finalPoint, furnitureChoice.width, furnitureChoice.depth, finalRotation, currentDocument.items);
      const name = furnitureChoice.customDefinition?.name ?? furnitureName(furnitureChoice, currentDocument.customFurnitureDefinitions, ORIGINAL_CATALOG);
      let placementMessage = `${name} added. Drag it to position it.`;
      if (wallSnap) placementMessage += ' Snapped to wall.';
      if (overlapping.length > 0) placementMessage += ' ⚠ Overlaps existing furniture.';
      select([id]);
      setFurnitureChoice(null);
      setFurnitureDrag(null);
      setTool('select');
      resetDrawingInput();
      setMessage(placementMessage);
      return true;
    } catch (error) { reportError(error); return false; }
  };

  const structuralOwnerIsLive = (ownerTool: string, layerId: string): boolean => {
    const workspace = useWorkspaceStore.getState();
    const proState = useProModeStore.getState();
    const proEnabled = proState.projectOverride ?? proState.profileDefault;
    const layer = store.getState().document.layers.find((entry) => entry.id === layerId);
    if (workspace.tool !== ownerTool || workspace.activeLayerId !== layerId || !proEnabled || !layer || layer.locked) {
      if (!layer || layer.locked) reportLockedLayer();
      else setMessage('Structural placement was canceled because its tool, layer, or Pro access changed.');
      return false;
    }
    return true;
  };

  const finishStructuralSuccess = (id: string, label: string) => {
    structuralPlacementRef.current = null;
    setStructuralPlacement(null);
    setStructuralParameters(null);
    setStructuralDrag(null);
    resetDrawingInput();
    select([id]);
    setTool('select');
    setMessage(`${label} added.`);
  };

  const commitStructuralColumn = (): boolean => {
    const current = structuralPlacementRef.current;
    if (!current || current.stage !== 'placement' || current.owner.tool !== 'column') return false;
    const parameters = current.parameters;
    if (!parameters || parameters.kind !== 'column') return false;
    if (parameters.shape === 'rectangular' && drawingText !== null) {
      const angle = parseDrawingAngle(drawingText);
      if (angle.status === 'invalid') { setDrawingGestureError(angle.message); setMessage(angle.message); return false; }
    }
    const completed = transitionPlacement(current, { type: 'finish' });
    if (completed.completion?.mode !== 'parametric-dialog-placement') return false;
    if (!structuralOwnerIsLive('column', completed.owner.layerId)) return false;
    const id = createId();
    const point = completed.completion.point.point;
    const column: Column = parameters.shape === 'rectangular'
      ? { id, layerId: completed.owner.layerId, shape: 'rectangular', x: point.x, y: point.y, rotation: completed.completion.rotation ?? 0, width: parameters.width, depth: parameters.depth, height: parameters.height }
      : { id, layerId: completed.owner.layerId, shape: 'circular', x: point.x, y: point.y, radius: parameters.radius, height: parameters.height };
    try {
      store.getState().addColumn(column);
      finishStructuralSuccess(id, 'Column');
      return true;
    } catch (error) { reportError(error); return false; }
  };

  const commitStructuralLineCompletion = (current: StructuralPlacementSession, completed: StructuralPlacementSession): boolean => {
    if (completed.completion?.mode !== 'two-point-line') return false;
    const ownerTool = completed.owner.tool;
    if (ownerTool !== 'beam' && ownerTool !== 'railing' && ownerTool !== 'stair') return false;
    if (!structuralOwnerIsLive(ownerTool, completed.owner.layerId)) return false;
    const [startCandidate, endCandidate] = completed.completion.points;
    const lengthError = structuralLineLengthError(distance(startCandidate.point, endCandidate.point));
    if (lengthError) {
      setDrawingGestureError(lengthError);
      setMessage(lengthError);
      return false;
    }
    const id = createId();
    try {
      if (ownerTool === 'stair') {
        const sParams = stairParameters;
        if (!sParams) return false;
        const stair: Stair = {
          id, layerId: completed.owner.layerId,
          stairType: sParams.stairType,
          startX: startCandidate.point.x, startY: startCandidate.point.y,
          endX: endCandidate.point.x, endY: endCandidate.point.y,
          width: sParams.width, totalRise: sParams.totalRise,
          numRisers: sParams.numRisers, landingFraction: sParams.landingFraction,
        };
        store.getState().addStair(stair);
        finishStructuralSuccess(id, 'Stair');
      } else if (ownerTool === 'beam') {
        const parameters = structuralParameters;
        if (!parameters || parameters.kind !== 'beam') return false;
        const beam: Beam = {
          id,
          layerId: completed.owner.layerId,
          startX: startCandidate.point.x,
          startY: startCandidate.point.y,
          endX: endCandidate.point.x,
          endY: endCandidate.point.y,
          width: parameters.width,
          depth: parameters.depth,
          elevation: parameters.elevation,
        };
        store.getState().addBeam(beam);
        finishStructuralSuccess(id, 'Beam');
      } else {
        const rParams = structuralParameters;
        if (!rParams || rParams.kind !== 'railing') return false;
        const railing: Railing = {
          id,
          layerId: completed.owner.layerId,
          vertices: [startCandidate.point, endCandidate.point],
          height: rParams.height,
          offset: rParams.offset,
        };
        store.getState().addRailing(railing);
        finishStructuralSuccess(id, 'Railing');
      }
      return true;
    } catch (error) {
      structuralPlacementRef.current = current;
      setStructuralPlacement(current);
      reportError(error);
      return false;
    }
  };

  const acceptStructuralLine = (candidateSnap: SnapResult, source: PlacementCandidate['source'] = 'pointer'): boolean => {
    const current = structuralPlacementRef.current;
    if (!current || current.stage !== 'placement') return false;
    const candidate = placementCandidate(candidateSnap, source);
    const attempted = transitionPlacement(current, { type: 'move', candidate });
    const completed = transitionPlacement(attempted, { type: 'accept', candidate });
    if (!completed.completion) {
      structuralPlacementRef.current = completed;
      setStructuralPlacement(completed);
      return false;
    }
    return commitStructuralLineCompletion(attempted, completed);
  };

  const finishStructuralLine = (): boolean => {
    const current = structuralPlacementRef.current;
    if (!current || current.stage !== 'placement') return false;
    return commitStructuralLineCompletion(current, transitionPlacement(current, { type: 'finish' }));
  };

  const finishRevisionCloud = (): boolean => {
    const current = revisionCloudPlacementRef.current;
    if (!current || current.stage !== 'placement') return false;
    const completed = transitionPlacement(current, { type: 'finish' });
    if (completed?.completion?.mode !== 'polygon') return false;
    const workspace = useWorkspaceStore.getState();
    if (workspace.tool !== 'revision-cloud' || workspace.activeLayerId !== completed.owner.layerId) return false;
    if (!effectiveProMode) { setMessage('Revision-cloud placement requires Pro mode.'); return false; }
    const layer = store.getState().document.layers.find((entry) => entry.id === completed.owner.layerId);
    if (!layer || layer.locked) { reportLockedLayer(); return false; }
    try {
      const id = createId();
      store.getState().addRevisionCloud({
        id,
        layerId: completed.owner.layerId,
        vertices: completed.completion.points.map((candidate) => candidate.point),
        arcRadius: 0.3,
        revision: '',
        date: '',
        description: '',
      });
      revisionCloudPlacementRef.current = null;
      setRevisionCloudPlacement(null);
      select([id]);
      resetDrawingInput();
      setTool('select');
      setMessage('Revision cloud added.');
      return true;
    } catch (error) { reportError(error); return false; }
  };

  const finishWiringPolyline = (): boolean => {
    const current = wiringPlacementRef.current;
    if (!current || current.stage !== 'placement') return false;
    const completed = transitionPlacement(current, { type: 'finish' });
    if (completed?.completion?.mode !== 'polygon' || completed.completion.points.length < 2) return false;
    const workspace = useWorkspaceStore.getState();
    if (workspace.tool !== 'wiring' || workspace.activeLayerId !== completed.owner.layerId) return false;
    if (!effectiveProMode) { setMessage('Wiring placement requires Pro mode.'); return false; }
    const layer = store.getState().document.layers.find((entry) => entry.id === completed.owner.layerId);
    if (!layer || layer.locked) { reportLockedLayer(); return false; }
    try {
      const id = createId();
      store.getState().addWiringPolyline({
        id,
        layerId: completed.owner.layerId,
        points: completed.completion.points.map((candidate) => candidate.point),
        routed: true,
        counts: 1,
      });
      wiringPlacementRef.current = null;
      setWiringPlacement(null);
      select([id]);
      resetDrawingInput();
      setTool('select');
      setMessage('Wiring polyline added.');
      return true;
    } catch (error) { reportError(error); return false; }
  };

  const commitSectionLine = useCallback((points: [Vec2, Vec2]): boolean => {
    const workspace = useWorkspaceStore.getState();
    if (workspace.tool !== 'section-mark') return false;
    const length = distance(points[0], points[1]);
    if (length + drawingLengthTolerance(MIN_TYPED_DRAWING_LENGTH_METRES) < MIN_TYPED_DRAWING_LENGTH_METRES) {
      setMessage('Section line is too short.');
      return false;
    }
    const id = createId();
    try {
      store.getState().addSectionLine({
        id,
        name: 'Section A',
        startX: points[0].x,
        startY: points[0].y,
        endX: points[1].x,
        endY: points[1].y,
        cutDepth: 5,
        showBackground: true,
      });
      select([id]);
      setMessage('Section line added.');
      return true;
    } catch (error) { reportError(error); return false; }
  }, [store, select, reportError, setMessage]);
  const commitElevationPlacement = useCallback((point: Vec2, direction: number): boolean => {
    const workspace = useWorkspaceStore.getState();
    if (workspace.tool !== 'elevation-marker') return false;
    const id = createId();
    try {
      store.getState().addElevation({
        id,
        name: 'Elevation A',
        viewpointX: point.x,
        viewpointY: point.y,
        direction,
        viewWidth: 20,
        viewHeight: 5,
      });
      select([id]);
      setMessage('Elevation marker added.');
      return true;
    } catch (error) { reportError(error); return false; }
  }, [store, select, reportError, setMessage]);
  const regionOwnerIsLive = (current: RegionPlacementState): boolean => {
    const workspace = useWorkspaceStore.getState();
    const proState = useProModeStore.getState();
    const proEnabled = proState.projectOverride ?? proState.profileDefault;
    const currentDocument = store.getState().document;
    const layer = currentDocument.layers.find((entry) => entry.id === current.owner.layerId);
    const requiresUnlockedLayer = current.tool !== 'site-pad';
    if (workspace.tool !== current.owner.tool || workspace.activeLayerId !== current.owner.layerId || !proEnabled || !layer || (requiresUnlockedLayer && layer.locked)) {
      setMessage(!layer || (requiresUnlockedLayer && layer.locked) ? 'Unlock the active layer before placing regions.' : 'Region placement was canceled because its tool, layer, or Pro access changed.');
      return false;
    }
    if (current.tool === 'slab-opening') {
      const target = currentDocument.slabs.find((slab) => slab.id === current.targetSlabId);
      if (!target || target.layerId !== current.owner.layerId || workspace.selectedIds.length !== 1 || workspace.selectedIds[0] !== target.id || !isEntityEditable(currentDocument, target.id)) {
        setMessage('The bound slab must remain selected, editable, and on the placement layer.');
        return false;
      }
    }
    return true;
  };

  const finishRegionPlacement = (): boolean => {
    const current = regionPlacementRef.current;
    if (!current?.session || current.session.stage !== 'placement') return false;
    const completed = transitionPlacement(current.session, { type: 'finish' });
    if (completed.completion?.mode !== 'polygon') return false;
    if (!regionOwnerIsLive(current)) return false;
    const vertices = completed.completion.points.map((candidate) => ({ ...candidate.point }));
    const validation = validateSimpleNonzeroRing(vertices);
    if (!validation.valid) { setDrawingGestureError(validation.reason); setMessage(validation.reason); return false; }
    const id = createId();
    try {
      if (current.tool === 'slab') {
        const parameters = current.parameters;
        if (!parameters || parameters.kind !== 'slab') return false;
        store.getState().addSlab({ id, layerId: current.owner.layerId, vertices, openings: [], thickness: parameters.thickness, elevation: parameters.elevation });
      } else if (current.tool === 'slab-opening') {
        if (!current.targetSlabId) return false;
        store.getState().addSlabOpening(current.targetSlabId, vertices);
      } else if (current.tool === 'zone') {
        const parameters = current.parameters;
        if (!parameters || parameters.kind !== 'zone') return false;
        store.getState().addZone({ id, name: parameters.name, color: parameters.color, geometry: { layerId: current.owner.layerId, vertices } });
      } else if (current.tool === 'roof') {
        const parameters = current.parameters;
        if (!parameters || parameters.kind !== 'roof') return false;
        store.getState().addRoof({ id, layerId: current.owner.layerId, vertices, roofType: parameters.roofType, pitch: parameters.pitch, overhang: parameters.overhang, fasciaDepth: parameters.fasciaDepth, elevation: parameters.elevation, thickness: parameters.thickness, ridgeDirection: parameters.ridgeDirection });
      } else {
        const parameters = current.parameters;
        if (!parameters || parameters.kind !== 'site-pad') return false;
        store.getState().addSitePad({ id, name: parameters.name, elevation: parameters.elevation, vertices });
      }
      clearRegionPlacement();
      resetDrawingInput();
      select(current.tool === 'slab-opening' ? [current.targetSlabId!] : current.tool === 'site-pad' ? [sitePadSelectionKey(id)] : [id]);
      setTool('select');
      setMessage(`${current.tool === 'slab-opening' ? 'Shaft opening' : current.tool === 'site-pad' ? 'Site pad' : current.tool[0].toUpperCase() + current.tool.slice(1)} added.`);
      return true;
    } catch (error) {
      regionPlacementRef.current = current;
      setRegionPlacement(current);
      setDrawingGestureError(error instanceof Error ? error.message : 'The region could not be added.');
      reportError(error);
      return false;
    }
  };

  const acceptRegionPoint = (candidateSnap: SnapResult, source: PlacementCandidate['source'] = 'pointer'): boolean => {
    const current = regionPlacementRef.current;
    if (!current?.session || current.session.stage !== 'placement') return false;
    const nextSession = transitionPlacement(current.session, { type: 'accept', candidate: placementCandidate(candidateSnap, source) });
    if (nextSession === current.session) {
      setMessage(current.session.accepted.length >= current.session.maxPoints ? `Regions may have at most ${current.session.maxPoints} points. Press Enter to finish.` : 'Choose a different point; region edges must have nonzero length.');
      return false;
    }
    const next = { ...current, session: nextSession };
    regionPlacementRef.current = next;
    setRegionPlacement(next);
    resetDrawingInput();
    setMessage(nextSession.accepted.length >= nextSession.maxPoints ? 'Maximum 200 points reached. Press Enter to finish.' : 'Click the next point, click the first point to close, or press Enter to finish.');
    return true;
  };

  const computePointAssociation = useCallback((pt: Vec2): { refId: string | null; refKind: 'wall' | 'vertex' | null; refParam: number | null } => {
    const TOLERANCE = 0.1;
    const nearestVertex = spatialIndex.queryNearestVertex(pt, TOLERANCE);
    if (nearestVertex) {
      return { refId: nearestVertex.id, refKind: 'vertex', refParam: null };
    }
    const nearestWall = spatialIndex.queryNearestWall(pt, TOLERANCE);
    if (nearestWall) {
      const wallLength = distance(nearestWall.start, nearestWall.end);
      if (wallLength > 0) {
        const proj = closestPointOnSegment(pt, nearestWall.start, nearestWall.end);
        return { refId: nearestWall.id, refKind: 'wall', refParam: proj.t };
      }
    }
    return { refId: null, refKind: null, refParam: null };
  }, [spatialIndex]);

  const addPointTool = (point: Vec2) => {
    if (tool !== 'measure' && tool !== 'section-mark' && tool !== 'elevation-marker' && activeLayer.locked) { reportLockedLayer(); return; }
    if (tool === 'item') {
      if (!furnitureChoice) setFurnitureOpen(true);
    } else if (tool === 'label') {
      setLabelPoint(point); setLabelText('');
    } else if (tool === 'dimension') {
      if (!draft) setDraft({ start: point, current: point, snap: { point, kind: 'none' } });
      else {
        const startAssoc = computePointAssociation(draft.start);
        const endAssoc = computePointAssociation(point);
        store.getState().addAnnotation({ kind: 'dimension', value: { id: createId(), layerId: activeLayerId, start: draft.start, end: point, offset: 0, labelOverride: null, kind: 'linear', refStartId: startAssoc.refId, refEndId: endAssoc.refId, refStartKind: startAssoc.refKind, refEndKind: endAssoc.refKind, refStartParam: startAssoc.refParam, refEndParam: endAssoc.refParam, styleId: null } }); setDraft(null); setTool('select');
      }
    } else if (tool === 'measure') {
      if (measureMode === 'distance') {
        if (!measure || measureFixed) { setMeasure({ start: point, current: point, snap: { point, kind: 'none' } }); setMeasureFixed(false); }
        else { setMeasure({ ...measure, current: point }); setMeasureFixed(true); }
      } else if (measureMode === 'angle') {
        const pts = [...measurePoints, point];
        if (pts.length < 3) { setMeasurePoints(pts); }
        else { setMeasurePoints(pts); setMessage(`Angle: ${formatAngle(angleBetween(pts[0], pts[1], pts[2]))}`); }
      } else if (measureMode === 'area' || measureMode === 'path') {
        setMeasurePoints([...measurePoints, point]);
      }
    }
  };

  const finishWallDrag = () => {
    if (!wallDrag) return;
    const delta = { x: wallDrag.currentPos.x - wallDrag.startPos.x, y: wallDrag.currentPos.y - wallDrag.startPos.y };
    if (distance(wallDrag.startPos, wallDrag.currentPos) > 0.001) {
      try {
        if (wallDrag.mode === 'vertex' && wallDrag.vertexId) {
          const start = document.vertices.find((v) => v.id === wallDrag.vertexId);
          if (start) {
            store.getState().moveVertex(wallDrag.vertexId, { x: start.x + delta.x, y: start.y + delta.y });
          }
        } else {
          store.getState().moveWholeWall(wallDrag.wallId, delta);
        }
      } catch (error) { reportError(error); }
    }
    setWallDrag(null);
  };

  const finishDrag = () => {
    if (!drag) return;
    if (!canEditEntities(drag.ids)) { setDrag(null); return; }
    const delta = { x: drag.current.x - drag.start.x, y: drag.current.y - drag.start.y };
    if (distance(drag.start, drag.current) > 0.001) {
      try {
        store.getState().execute('Move selection', (draftDocument) => {
          draftDocument.items.filter((item) => drag.ids.includes(item.id)).forEach((item) => { item.transform.x += delta.x; item.transform.y += delta.y; });
          draftDocument.labels.filter((label) => drag.ids.includes(label.id)).forEach((label) => { label.position.x += delta.x; label.position.y += delta.y; });
          draftDocument.backgrounds.filter((background) => drag.ids.includes(background.id)).forEach((background) => { background.transform.x += delta.x; background.transform.y += delta.y; });
          draftDocument.leaders.filter((leader) => drag.ids.includes(leader.id)).forEach((leader) => { leader.points.forEach((p) => { p.x += delta.x; p.y += delta.y; }); if (leader.textPosition) { leader.textPosition.x += delta.x; leader.textPosition.y += delta.y; } });
          draftDocument.markers.filter((marker) => drag.ids.includes(marker.id)).forEach((marker) => { marker.position.x += delta.x; marker.position.y += delta.y; });
          draftDocument.revisionClouds.filter((cloud) => drag.ids.includes(cloud.id)).forEach((cloud) => { cloud.vertices.forEach((v) => { v.x += delta.x; v.y += delta.y; }); });
        });
      } catch (error) { reportError(error); }
    }
    setDrag(null);
  };

  const regionEntityIsEditable = useCallback((currentDocument: ProjectDocument, id: string): boolean => {
    const sitePadId = sitePadIdFromSelectionKey(id);
    if (sitePadId && currentDocument.settings.site.flatPads.some((pad) => pad.id === sitePadId)) return true;
    const zone = currentDocument.zones.find((entry) => entry.id === id);
    if (zone && !zone.geometry) return true;
    // Section lines and elevations are project-global entities — no layerId, always editable.
    if (currentDocument.sectionLines.some((entry) => entry.id === id)) return true;
    if (currentDocument.elevations.some((entry) => entry.id === id)) return true;
    return isEntityEditable(currentDocument, id);
  }, []);

  const deleteSelection = useCallback(() => {
    if (!selectedIds.length) return;
    const currentDocument = store.getState().document;
    if (!selectedIds.every((id) => regionEntityIsEditable(currentDocument, id))) { setMessage('Unlock every selected entity layer before editing the selection.'); return; }
    const padIds = selectedIds.map(sitePadIdFromSelectionKey).filter((id): id is string => id !== null);
    if (padIds.some((id) => currentDocument.settings.site.flatPads.filter((pad) => pad.id === id).length !== 1)) { setMessage('A selected site pad ID is missing or ambiguous.'); return; }
    if (selectedIds.length === 1) {
      const id = selectedIds[0];
      const kind = entityKind(currentDocument, id);
      if (kind === 'slab' || kind === 'zone' || kind === 'roof' || kind === 'site-pad') {
        try {
          if (kind === 'slab') store.getState().deleteSlab(id);
          else if (kind === 'zone') store.getState().deleteZone(id);
          else if (kind === 'roof') store.getState().deleteRoof(id);
          else store.getState().deleteSitePad(padIds[0]);
          select([]);
        } catch (error) { reportError(error); }
        return;
      }
    }
    try {
      const selectedEntityIds = selectedIds.filter((id) => sitePadIdFromSelectionKey(id) === null);
      if (selectedEntityIds.length > 0 || padIds.length > 0) store.getState().execute('Delete selection', (draftDocument) => {
        const selectedIdSet = new Set(selectedEntityIds);
        const selectedPadIdSet = new Set(padIds);
        const wallIds = new Set(draftDocument.walls.filter((wall) => selectedIdSet.has(wall.id)).map((wall) => wall.id));
        const endpointCandidates = draftDocument.walls.filter((wall) => wallIds.has(wall.id)).flatMap((wall) => [wall.startVertexId, wall.endVertexId]);
        draftDocument.walls = draftDocument.walls.filter((wall) => !wallIds.has(wall.id));
        draftDocument.openings = draftDocument.openings.filter((opening) => !selectedIdSet.has(opening.id) && !wallIds.has(opening.wallId));
        draftDocument.items = draftDocument.items.filter((item) => !selectedIdSet.has(item.id));
        draftDocument.labels = draftDocument.labels.filter((label) => !selectedIdSet.has(label.id));
        draftDocument.dimensions = draftDocument.dimensions.filter((dimension) => !selectedIdSet.has(dimension.id));
        draftDocument.backgrounds = draftDocument.backgrounds.filter((background) => !selectedIdSet.has(background.id));
        draftDocument.guideLines = draftDocument.guideLines.filter((gl) => !selectedIdSet.has(gl.id));
        draftDocument.guidePoints = draftDocument.guidePoints.filter((gp) => !selectedIdSet.has(gp.id));
        draftDocument.columns = draftDocument.columns.filter((col) => !selectedIdSet.has(col.id));
        draftDocument.beams = draftDocument.beams.filter((beam) => !selectedIdSet.has(beam.id));
        draftDocument.wiringPolylines = draftDocument.wiringPolylines.filter((polyline) => !selectedIdSet.has(polyline.id));
        draftDocument.slabs = draftDocument.slabs.filter((slab) => !selectedIdSet.has(slab.id));
        const zoneIds = new Set(draftDocument.zones.filter((zone) => selectedIdSet.has(zone.id)).map((zone) => zone.id));
        draftDocument.zones = draftDocument.zones.filter((zone) => !zoneIds.has(zone.id));
        for (const room of draftDocument.rooms) if (room.zoneId && zoneIds.has(room.zoneId)) room.zoneId = null;
        draftDocument.stairs = draftDocument.stairs.filter((stair) => !selectedIdSet.has(stair.id));
        draftDocument.railings = draftDocument.railings.filter((railing) => !selectedIdSet.has(railing.id));
        draftDocument.roofs = draftDocument.roofs.filter((roof) => !selectedIdSet.has(roof.id));
        draftDocument.leaders = draftDocument.leaders.filter((entry) => !selectedIdSet.has(entry.id));
        draftDocument.markers = draftDocument.markers.filter((entry) => !selectedIdSet.has(entry.id));
        draftDocument.revisionClouds = draftDocument.revisionClouds.filter((entry) => !selectedIdSet.has(entry.id));
        draftDocument.sectionLines = draftDocument.sectionLines.filter((entry) => !selectedIdSet.has(entry.id));
        draftDocument.elevations = draftDocument.elevations.filter((entry) => !selectedIdSet.has(entry.id));
        draftDocument.settings.site.flatPads = draftDocument.settings.site.flatPads.filter((pad) => !selectedPadIdSet.has(pad.id));
        const usedVertices = new Set(draftDocument.walls.flatMap((wall) => [wall.startVertexId, wall.endVertexId]));
        const endpointCandidateSet = new Set(endpointCandidates);
        draftDocument.vertices = draftDocument.vertices.filter((vertex) => !endpointCandidateSet.has(vertex.id) || usedVertices.has(vertex.id));
      });
      select([]);
      } catch (error) { reportError(error); }
  }, [regionEntityIsEditable, select, selectedIds, store, reportError]);

  const nudgeSelection = useCallback((delta: Vec2) => {
    if (!selectedIds.length) return;
    const currentDocument = store.getState().document;
    if (!selectedIds.every((id) => regionEntityIsEditable(currentDocument, id))) { setMessage('Unlock every selected entity layer before editing the selection.'); return; }
    const padIds = selectedIds.map(sitePadIdFromSelectionKey).filter((id): id is string => id !== null);
    if (padIds.some((id) => currentDocument.settings.site.flatPads.filter((pad) => pad.id === id).length !== 1)) { setMessage('A selected site pad ID is missing or ambiguous.'); return; }
    if (padIds.some((id) => !validateSimpleNonzeroRing(currentDocument.settings.site.flatPads.find((pad) => pad.id === id)!.vertices).valid)) { setMessage('A selected site pad has invalid legacy geometry and cannot be moved.'); return; }
    if (selectedIds.length === 1) {
      const id = selectedIds[0];
      const translate = (point: Vec2) => ({ x: point.x + delta.x, y: point.y + delta.y });
      const slab = currentDocument.slabs.find((entry) => entry.id === id);
      const zone = currentDocument.zones.find((entry) => entry.id === id);
      const pad = padIds[0] ? currentDocument.settings.site.flatPads.find((entry) => entry.id === padIds[0]) : null;
      if (slab || zone || pad) {
        try {
          if (slab) store.getState().updateSlab(id, { vertices: slab.vertices.map(translate), openings: slab.openings.map((ring) => ring.map(translate)) });
          else if (zone?.geometry) store.getState().updateZone(id, { geometry: { ...zone.geometry, vertices: zone.geometry.vertices.map(translate) } });
          else if (pad) store.getState().updateSitePad(pad.id, { vertices: pad.vertices.map(translate) });
        } catch (error) { reportError(error); }
        return;
      }
    }
    try {
      const selectedEntityIds = selectedIds.filter((id) => sitePadIdFromSelectionKey(id) === null);
      if (selectedEntityIds.length > 0 || padIds.length > 0) store.getState().execute('Nudge selection', (draftDocument) => {
        const selectedIdSet = new Set(selectedEntityIds);
        const selectedPadIdSet = new Set(padIds);
        const verticesById = new Map(draftDocument.vertices.map((vertex) => [vertex.id, vertex]));
        const wallsById = new Map(draftDocument.walls.map((wall) => [wall.id, wall]));
        draftDocument.items.filter((item) => selectedIdSet.has(item.id)).forEach((item) => { item.transform.x += delta.x; item.transform.y += delta.y; });
        draftDocument.labels.filter((label) => selectedIdSet.has(label.id)).forEach((label) => { label.position.x += delta.x; label.position.y += delta.y; });
        draftDocument.backgrounds.filter((background) => selectedIdSet.has(background.id)).forEach((background) => { background.transform.x += delta.x; background.transform.y += delta.y; });
        draftDocument.columns.filter((col) => selectedIdSet.has(col.id)).forEach((col) => { col.x += delta.x; col.y += delta.y; });
        draftDocument.beams.filter((beam) => selectedIdSet.has(beam.id)).forEach((beam) => { beam.startX += delta.x; beam.startY += delta.y; beam.endX += delta.x; beam.endY += delta.y; });
        draftDocument.wiringPolylines.filter((polyline) => selectedIdSet.has(polyline.id)).forEach((polyline) => { polyline.points.forEach((p) => { p.x += delta.x; p.y += delta.y; }); });
        draftDocument.slabs.filter((slab) => selectedIdSet.has(slab.id)).forEach((slab) => { slab.vertices.forEach((p) => { p.x += delta.x; p.y += delta.y; }); slab.openings.forEach((ring) => ring.forEach((p) => { p.x += delta.x; p.y += delta.y; })); });
        draftDocument.zones.filter((zone) => selectedIdSet.has(zone.id) && zone.geometry).forEach((zone) => { zone.geometry!.vertices.forEach((p) => { p.x += delta.x; p.y += delta.y; }); });
        draftDocument.stairs.filter((stair) => selectedIdSet.has(stair.id)).forEach((stair) => { stair.startX += delta.x; stair.startY += delta.y; stair.endX += delta.x; stair.endY += delta.y; });
        draftDocument.railings.filter((railing) => selectedIdSet.has(railing.id)).forEach((railing) => { railing.vertices.forEach((p) => { p.x += delta.x; p.y += delta.y; }); });
        draftDocument.roofs.filter((roof) => selectedIdSet.has(roof.id)).forEach((roof) => { roof.vertices.forEach((p) => { p.x += delta.x; p.y += delta.y; }); });
        draftDocument.dimensions.filter((dimension) => selectedIdSet.has(dimension.id)).forEach((dimension) => { dimension.start.x += delta.x; dimension.start.y += delta.y; dimension.end.x += delta.x; dimension.end.y += delta.y; });
        draftDocument.leaders.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => {
          for (const p of entry.points) { p.x += delta.x; p.y += delta.y; }
          if (entry.textPosition) { entry.textPosition.x += delta.x; entry.textPosition.y += delta.y; }
        });
        draftDocument.markers.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => {
          entry.position.x += delta.x; entry.position.y += delta.y;
        });
        draftDocument.revisionClouds.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => {
          for (const v of entry.vertices) { v.x += delta.x; v.y += delta.y; }
        });
        draftDocument.sectionLines.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => {
          entry.startX += delta.x; entry.startY += delta.y;
          entry.endX += delta.x; entry.endY += delta.y;
        });
        draftDocument.elevations.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => {
          entry.viewpointX += delta.x; entry.viewpointY += delta.y;
        });
        draftDocument.settings.site.flatPads.filter((pad) => selectedPadIdSet.has(pad.id)).forEach((pad) => { pad.vertices.forEach((point) => { point.x += delta.x; point.y += delta.y; }); });
        const vertexIds = new Set(draftDocument.walls.filter((wall) => selectedIdSet.has(wall.id)).flatMap((wall) => [wall.startVertexId, wall.endVertexId]));
        draftDocument.vertices.filter((vertex) => vertexIds.has(vertex.id)).forEach((vertex) => { vertex.x += delta.x; vertex.y += delta.y; });
        draftDocument.openings.filter((opening) => selectedIdSet.has(opening.id)).forEach((opening) => {
          const wall = wallsById.get(opening.wallId);
          const start = wall && verticesById.get(wall.startVertexId);
          const end = wall && verticesById.get(wall.endVertexId);
          if (start && end) {
            const tangent = normalize({ x: end.x - start.x, y: end.y - start.y });
            opening.offset += tangent.x * delta.x + tangent.y * delta.y;
          }
        });
      });
    } catch (error) { reportError(error); }
  }, [regionEntityIsEditable, selectedIds, store, reportError]);

  const duplicateSelection = useCallback(() => {
    if (!selectedIds.length) return;
    const currentDocument = store.getState().document;
    if (!selectedIds.every((id) => regionEntityIsEditable(currentDocument, id))) { setMessage('Unlock every selected entity layer before editing the selection.'); return; }
    const padIds = selectedIds.map(sitePadIdFromSelectionKey).filter((id): id is string => id !== null);
    if (padIds.some((id) => currentDocument.settings.site.flatPads.filter((pad) => pad.id === id).length !== 1)) { setMessage('A selected site pad ID is missing or ambiguous.'); return; }
    if (currentDocument.settings.site.flatPads.length + padIds.length > 50) { setMessage('Project collection exceeds the 50 site pads limit.'); return; }
    if (padIds.some((id) => !validateSimpleNonzeroRing(currentDocument.settings.site.flatPads.find((pad) => pad.id === id)!.vertices).valid)) { setMessage('A selected site pad has invalid legacy geometry and cannot be duplicated.'); return; }
    if (selectedIds.length === 1) {
      const id = selectedIds[0];
      const shiftPoint = (point: Vec2) => ({ x: point.x + 0.25, y: point.y + 0.25 });
      const copyId = createId();
      const slab = currentDocument.slabs.find((entry) => entry.id === id);
      const zone = currentDocument.zones.find((entry) => entry.id === id);
      const pad = padIds[0] ? currentDocument.settings.site.flatPads.find((entry) => entry.id === padIds[0]) : null;
      if (slab || zone || pad) {
        try {
          if (slab) store.getState().addSlab({ ...slab, id: copyId, vertices: slab.vertices.map(shiftPoint), openings: slab.openings.map((ring) => ring.map(shiftPoint)) });
          else if (zone) store.getState().addZone({ ...zone, id: copyId, geometry: zone.geometry ? { ...zone.geometry, vertices: zone.geometry.vertices.map(shiftPoint) } : null });
          else if (pad) store.getState().addSitePad({ ...pad, id: copyId, vertices: pad.vertices.map(shiftPoint) });
          select([pad ? sitePadSelectionKey(copyId) : copyId]);
        } catch (error) { reportError(error); }
        return;
      }
    }
    try {
      const newIds: string[] = [];
      const selectedEntityIds = selectedIds.filter((id) => sitePadIdFromSelectionKey(id) === null);
      const padCopies = padIds.map((padId) => {
        const pad = currentDocument.settings.site.flatPads.find((entry) => entry.id === padId)!;
        const id = createId();
        return { ...pad, id, vertices: pad.vertices.map((point) => ({ x: point.x + 0.25, y: point.y + 0.25 })) };
      });
      if (selectedEntityIds.length > 0 || padCopies.length > 0) store.getState().execute('Duplicate selection', (draftDocument) => {
        const shift = 0.25;
        const selectedIdSet = new Set(selectedEntityIds);
        const verticesById = new Map(draftDocument.vertices.map((vertex) => [vertex.id, vertex]));
        const wallsById = new Map(draftDocument.walls.map((wall) => [wall.id, wall]));
        const openingsByWallId = new Map<string, typeof draftDocument.openings>();
        for (const opening of draftDocument.openings) {
          const openings = openingsByWallId.get(opening.wallId);
          if (openings) openings.push(opening);
          else openingsByWallId.set(opening.wallId, [opening]);
        }
        for (const wall of [...draftDocument.walls].filter((entry) => selectedIdSet.has(entry.id))) {
          const start = verticesById.get(wall.startVertexId);
          const end = verticesById.get(wall.endVertexId);
          if (!start || !end) continue;
          const newStart = { ...start, id: createId(), x: start.x + shift, y: start.y + shift };
          const newEnd = { ...end, id: createId(), x: end.x + shift, y: end.y + shift };
          const newWall = { ...wall, id: createId(), startVertexId: newStart.id, endVertexId: newEnd.id };
          draftDocument.vertices.push(newStart, newEnd); draftDocument.walls.push(newWall); newIds.push(newWall.id);
          for (const opening of openingsByWallId.get(wall.id) ?? []) draftDocument.openings.push({ ...opening, id: createId(), wallId: newWall.id });
        }
        draftDocument.items.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => { const copy = { ...entry, id: createId(), transform: { ...entry.transform, x: entry.transform.x + shift, y: entry.transform.y + shift } }; draftDocument.items.push(copy); newIds.push(copy.id); });
        draftDocument.labels.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => { const copy = { ...entry, id: createId(), position: { x: entry.position.x + shift, y: entry.position.y + shift } }; draftDocument.labels.push(copy); newIds.push(copy.id); });
        draftDocument.dimensions.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => { const copy = { ...entry, id: createId(), start: { x: entry.start.x + shift, y: entry.start.y + shift }, end: { x: entry.end.x + shift, y: entry.end.y + shift } }; draftDocument.dimensions.push(copy); newIds.push(copy.id); });
        draftDocument.backgrounds.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => { const copy = { ...entry, id: createId(), transform: { ...entry.transform, x: entry.transform.x + shift, y: entry.transform.y + shift } }; draftDocument.backgrounds.push(copy); newIds.push(copy.id); });
        draftDocument.columns.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => { const copy = { ...entry, id: createId(), x: entry.x + shift, y: entry.y + shift }; draftDocument.columns.push(copy); newIds.push(copy.id); });
        draftDocument.beams.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => { const copy = { ...entry, id: createId(), startX: entry.startX + shift, startY: entry.startY + shift, endX: entry.endX + shift, endY: entry.endY + shift }; draftDocument.beams.push(copy); newIds.push(copy.id); });
        draftDocument.wiringPolylines.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => { const copy = { ...entry, id: createId(), points: entry.points.map((p) => ({ x: p.x + shift, y: p.y + shift })) }; draftDocument.wiringPolylines.push(copy); newIds.push(copy.id); });
        draftDocument.slabs.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => { const copy = { ...entry, id: createId(), vertices: entry.vertices.map((p) => ({ x: p.x + shift, y: p.y + shift })), openings: entry.openings.map((ring) => ring.map((p) => ({ x: p.x + shift, y: p.y + shift }))) }; draftDocument.slabs.push(copy); newIds.push(copy.id); });
        draftDocument.zones.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => { const copy = { ...entry, id: createId(), geometry: entry.geometry ? { ...entry.geometry, vertices: entry.geometry.vertices.map((p) => ({ x: p.x + shift, y: p.y + shift })) } : null }; draftDocument.zones.push(copy); newIds.push(copy.id); });
        draftDocument.stairs.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => { const copy = { ...entry, id: createId(), startX: entry.startX + shift, startY: entry.startY + shift, endX: entry.endX + shift, endY: entry.endY + shift }; draftDocument.stairs.push(copy); newIds.push(copy.id); });
        draftDocument.railings.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => { const copy = { ...entry, id: createId(), vertices: entry.vertices.map((p) => ({ x: p.x + shift, y: p.y + shift })) }; draftDocument.railings.push(copy); newIds.push(copy.id); });
        draftDocument.roofs.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => { const copy = { ...entry, id: createId(), vertices: entry.vertices.map((p) => ({ x: p.x + shift, y: p.y + shift })) }; draftDocument.roofs.push(copy); newIds.push(copy.id); });
        draftDocument.leaders.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => {
          const copy = { ...entry, id: createId(), points: entry.points.map((p) => ({ x: p.x + shift, y: p.y + shift })), textPosition: entry.textPosition ? { x: entry.textPosition.x + shift, y: entry.textPosition.y + shift } : null };
          draftDocument.leaders.push(copy);
          newIds.push(copy.id);
        });
        draftDocument.markers.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => {
          const copy = { ...entry, id: createId(), position: { x: entry.position.x + shift, y: entry.position.y + shift } };
          draftDocument.markers.push(copy);
          newIds.push(copy.id);
        });
        draftDocument.revisionClouds.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => {
          const copy = { ...entry, id: createId(), vertices: entry.vertices.map((v) => ({ x: v.x + shift, y: v.y + shift })) };
          draftDocument.revisionClouds.push(copy);
          newIds.push(copy.id);
        });
        draftDocument.sectionLines.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => {
          const copy = { ...entry, id: createId(), startX: entry.startX + shift, startY: entry.startY + shift, endX: entry.endX + shift, endY: entry.endY + shift };
          draftDocument.sectionLines.push(copy);
          newIds.push(copy.id);
        });
        draftDocument.elevations.filter((entry) => selectedIdSet.has(entry.id)).forEach((entry) => {
          const copy = { ...entry, id: createId(), viewpointX: entry.viewpointX + shift, viewpointY: entry.viewpointY + shift };
          draftDocument.elevations.push(copy);
          newIds.push(copy.id);
        });
        const selectedWallIds = new Set(draftDocument.walls.filter((entry) => selectedIdSet.has(entry.id)).map((entry) => entry.id));
        for (const opening of [...draftDocument.openings].filter((entry) => selectedIdSet.has(entry.id) && !selectedWallIds.has(entry.wallId))) {
          const wall = wallsById.get(opening.wallId);
          const start = wall && verticesById.get(wall.startVertexId);
          const end = wall && verticesById.get(wall.endVertexId);
          if (!wall || !start || !end) continue;
          const wallLength = distance(start, end);
          const others = openingsByWallId.get(wall.id) ?? [];
          const positions = Array.from({ length: Math.max(1, Math.floor((wallLength - opening.width) / 0.1) + 1) }, (_, index) => index * 0.1)
            .sort((a, b) => Math.abs(a - opening.offset - shift) - Math.abs(b - opening.offset - shift));
          const offset = positions.find((candidate) => validateOpeningIntervals([...others, { ...opening, id: createId(), offset: candidate }], wallLength, wall.height).valid);
          if (offset === undefined) throw new Error('There is no free space on the wall for a duplicate opening.');
          const copy = { ...opening, id: createId(), offset }; draftDocument.openings.push(copy); others.push(copy); newIds.push(copy.id);
        }
        for (const copy of padCopies) { draftDocument.settings.site.flatPads.push(copy); newIds.push(sitePadSelectionKey(copy.id)); }
      });
      select(newIds);
    } catch (error) { reportError(error); }
  }, [regionEntityIsEditable, select, selectedIds, store, reportError]);

  const toggleDrawingAngle = useCallback(() => {
    const anchor = tool === 'wall' ? draft?.start : tool === 'rectangle-room' ? rectangleRoomDraft?.first : null;
    const point = tool === 'wall' ? wallResolution?.point : tool === 'rectangle-room' ? rectangleRoomResolution?.point : null;
    if (!anchor || !point) return false;
    const result = toggleDrawingAngleLock(anchor, point, lockedAngle);
    if (result.error) {
      setDrawingGestureError(result.error);
      setMessage(result.error);
      return true;
    }
    setDrawingGestureError(null);
    setLockedAngle(result.lockedAngle);
    setMessage(result.lockedAngle === null ? 'Angle lock released.' : `Angle locked at ${formatAngle(result.lockedAngle)}.`);
    return true;
  }, [draft, lockedAngle, rectangleRoomDraft, rectangleRoomResolution, tool, wallResolution]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const ownsDraft = (tool === 'wall' && draft !== null)
        || (tool === 'rectangle-room' && rectangleRoomDraft !== null)
        || (tool === 'item' && furniturePlacement?.stage === 'placement' && furniturePlacement.preview !== null)
        || (tool === 'column' && structuralParameters?.kind === 'column' && structuralParameters.shape === 'rectangular' && structuralPlacement?.stage === 'placement' && structuralPlacement.preview !== null)
        || (tool === 'elevation-marker' && elevationPlacement?.stage === 'placement' && elevationPlacement.preview !== null)
        || ((tool === 'beam' || tool === 'railing' || tool === 'stair') && structuralPlacement?.stage === 'placement' && structuralPlacement.accepted.length === 1 && structuralPlacement.preview !== null)
        || (tool === 'revision-cloud' && revisionCloudPlacement?.stage === 'placement' && revisionCloudPlacement.accepted.length > 0 && revisionCloudPlacement.preview !== null)
        || (tool === 'wiring' && wiringPlacement?.stage === 'placement' && wiringPlacement.accepted.length > 0 && wiringPlacement.preview !== null)
        || (REGION_TOOLS.has(tool) && regionPlacement?.session?.stage === 'placement' && regionPlacement.session.accepted.length > 0 && regionPlacement.session.preview !== null);
      if (!ownsDraft || event.target === drawingInputRef.current) return;
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, button, a[href], [contenteditable="true"]') || target?.closest('[role="dialog"], [role="menu"], .guided-tour') || globalThis.document.querySelector('[role="dialog"], [role="menu"], .guided-tour')) return;
      const unmodified = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
      if (event.key === 'Tab' && unmodified && (tool === 'wall' || tool === 'rectangle-room')) {
        event.preventDefault();
        if (!event.repeat) toggleDrawingAngle();
        return;
      }
      if (drawingText === null && unmodified && /^\d$/.test(event.key)) {
        event.preventDefault();
        if (!event.repeat) {
          setDrawingText(event.key);
          if (tool === 'item') {
            const angle = parseDrawingAngle(event.key);
            if (angle.status === 'valid') updateFurniturePlacement({ type: 'set-rotation', radians: angle.radians });
          } else if (tool === 'column') {
            const angle = parseDrawingAngle(event.key);
            if (angle.status === 'valid') updateStructuralPlacement({ type: 'set-rotation', radians: angle.radians });
          } else if (tool === 'elevation-marker') {
            const angle = parseDrawingAngle(event.key);
            if (angle.status === 'valid') updateElevationPlacement({ type: 'set-rotation', radians: angle.radians });
          }
        }
      }
    };
    window.addEventListener('keydown', keydown, true);
    return () => window.removeEventListener('keydown', keydown, true);
  }, [draft, drawingText, elevationPlacement, furniturePlacement, rectangleRoomDraft, regionPlacement, revisionCloudPlacement, wiringPlacement, structuralParameters, structuralPlacement, toggleDrawingAngle, tool, updateElevationPlacement, updateFurniturePlacement, updateStructuralPlacement]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, button, a[href], [contenteditable="true"]') || target?.closest('[role="dialog"], .guided-tour') || globalThis.document.querySelector('.guided-tour')) return;
      if (event.code === 'Space') { event.preventDefault(); setSpaceDown(true); return; }
      // Resolve Delete/Backspace against current state at event time.
      if ((event.key === 'Delete' || event.key === 'Backspace') && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const state = useWorkspaceStore.getState();
        if (state.selectedIds.length > 0) {
          event.preventDefault();
          deleteSelection();
        }
      }
    };
    const keyup = (event: KeyboardEvent) => { if (event.code === 'Space') setSpaceDown(false); };
    const blur = () => setSpaceDown(false);
    window.addEventListener('keydown', keydown); window.addEventListener('keyup', keyup); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', keydown); window.removeEventListener('keyup', keyup); window.removeEventListener('blur', blur); };
  }, [deleteSelection]);

  const vertexPointerDown = (vertexId: string, wallId: string, event: ReactPointerEvent<SVGElement>) => {
    if (tool !== 'select') return;
    event.stopPropagation();
    if (!areEntitiesEditable(document, [wallId])) { reportLockedLayer(); return; }
    select([wallId]);
    setWallDrag({ wallId, mode: 'vertex', vertexId, startPos: worldPoint(event.clientX, event.clientY), currentPos: worldPoint(event.clientX, event.clientY) });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const entityPointerDown = (id: string, event: ReactPointerEvent<SVGElement>) => {
    const kind = entityKind(document, id);

    if (tool === 'split' && kind === 'wall') {
      event.stopPropagation();
      try {
        store.getState().splitWall(id, worldPoint(event.clientX, event.clientY));
        setMessage('Wall split.');
      } catch (error) { reportError(error); }
      return;
    }

    if (tool !== 'select') return;
    event.stopPropagation();
    const next = event.shiftKey ? (selectedIds.includes(id) ? selectedIds.filter((entry) => entry !== id) : [...selectedIds, id]) : selectedIds.includes(id) ? selectedIds : [id];
    select(next);
    if (kind === 'item' || kind === 'label' || kind === 'background' || kind === 'leader' || kind === 'marker' || kind === 'revision-cloud' || kind === 'section-line' || kind === 'elevation') {
      if (kind !== 'section-line' && kind !== 'elevation' && !areEntitiesEditable(document, next)) { reportLockedLayer(); return; }
    } else if (kind === 'wall' && next.length === 1) {
      if (!areEntitiesEditable(document, next)) { reportLockedLayer(); return; }
      setWallDrag({ wallId: id, mode: 'whole', startPos: worldPoint(event.clientX, event.clientY), currentPos: worldPoint(event.clientX, event.clientY) });
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
  };

  const handleContextMenuAction = useCallback((actionId: string) => {
    setContextMenu(null);
    if (actionId === 'delete') {
      if (!selectedIds.length) return;
      const currentDocument = store.getState().document;
      if (!selectedIds.every((id) => regionEntityIsEditable(currentDocument, id))) { setMessage('Unlock every selected entity layer before editing the selection.'); return; }
      deleteSelection();
    } else if (actionId === 'duplicate') {
      try { duplicateSelection(); } catch (error) { reportError(error); }
    } else if (actionId === 'lock-unlock') {
      const id = selectedIds[0];
      if (id) {
        const item = store.getState().document.items.find((i) => i.id === id);
        if (item) {
          try { store.getState().toggleItemLock(id); setMessage(item.locked ? 'Unlocked.' : 'Locked.'); } catch (error) { reportError(error); }
        }
      }
    } else if (actionId === 'properties') {
      setMessage('Edit properties in the inspector panel.');
    }
  }, [selectedIds, store, deleteSelection, duplicateSelection, setMessage, reportError, regionEntityIsEditable]);

  const svgPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (rectangleRoomDraft && event.pointerId !== rectangleRoomDraft.pointerId) return;
    const point = worldPoint(event.clientX, event.clientY);
    const isTouchPan = event.pointerType === 'touch' && tool === 'select' && selectedIds.length === 0 && !(event.target as Element)?.closest?.('[data-eid]');
    if (event.button === 1 || spaceDown || isTouchPan) { event.preventDefault(); setPan({ client: { x: event.clientX, y: event.clientY }, camera }); event.currentTarget.setPointerCapture(event.pointerId); return; }
    if (event.button !== 0) return;
    // Detect multi-touch for pinch-zoom via pointer tracking.
    if (event.pointerType === 'touch') {
      touchPointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touchPointers.current.size >= 2 && pinchDistance === null) {
        const pointers = Array.from(touchPointers.current.values());
        const dist = Math.hypot(pointers[0].x - pointers[1].x, pointers[0].y - pointers[1].y);
        setPinchDistance(dist);
      }
    }
    if (tool === 'select') { select([]); return; }
    if (tool === 'split') { return; }
    // Second click of a door/window: the wall's own hit line already handled clicks
    // landing on it, so anything reaching here is projected onto the drafted wall.
    if (openingDraft && (tool === 'door' || tool === 'window')) {
      const draftWall = indexes.wallsById.get(openingDraft.wallId);
      const draftStart = draftWall ? indexes.verticesById.get(draftWall.startVertexId) : undefined;
      const draftEnd = draftWall ? indexes.verticesById.get(draftWall.endVertexId) : undefined;
      if (draftWall && draftStart && draftEnd) {
        commitOpening(draftWall, wallOffsetAt(draftWall, draftStart, draftEnd, point));
        return;
      }
      clearOpeningDraft();
    }
    if (tool !== 'measure' && tool !== 'site-pad' && tool !== 'section-mark' && tool !== 'elevation-marker' && activeLayer.locked) { reportLockedLayer(); return; }
    // Pro drafting tools
    if (tool === 'guide-line') {
      const result = snapped(point);
      if (!guideDraft) {
        setGuideDraft({ start: result.point, current: result.point });
        setMessage('Click a second point to define the guide line direction.');
      } else {
        const dx = result.point.x - guideDraft.start.x;
        const dy = result.point.y - guideDraft.start.y;
        if (Math.hypot(dx, dy) > 0.001) {
          store.getState().addGuideLine(createGuideLine(activeLayerId, guideDraft.start.x, guideDraft.start.y, dx, dy, false));
          setMessage('Guide line added. You can click again to add more, or switch tools.');
        } else {
          setMessage('Points are too close. Try again.');
        }
        setGuideDraft(null);
      }
      return;
    }
    if (tool === 'guide-point') {
      const result = snapped(point);
      store.getState().addGuidePoint(createGuidePoint(activeLayerId, result.point.x, result.point.y, false));
      setMessage('Guide point added.');
      return;
    }
    if (tool === 'offset' || tool === 'trim' || tool === 'extend' || tool === 'fillet' || tool === 'chamfer' || tool === 'array') {
      handleDraftingVerbClick(point);
      return;
    }
    if (tool === 'section-mark') {
      const snapResult = snapped(point);
      const next = updateSectionLinePlacement({ type: 'accept', candidate: placementCandidate(snapResult) });
      if (next?.completion?.mode === 'two-point-line') {
        const pts = next.completion.points;
        if (pts.length === 2) {
          commitSectionLine([pts[0].point, pts[1].point]);
          clearSectionLinePlacement();
          setTool('select');
        }
      } else if (next) {
        resetDrawingInput();
        setMessage('Click a second point to define the section cut line.');
      }
      return;
    }
    if (tool === 'elevation-marker') {
      const snapResult = snapped(point);
      const moved = updateElevationPlacement({ type: 'move', candidate: placementCandidate(snapResult) });
      if (!moved) return;
      const completed = updateElevationPlacement({ type: 'accept', candidate: placementCandidate(snapResult) });
      if (completed?.completion?.mode === 'point-rotation') {
        commitElevationPlacement(completed.completion.point.point, completed.completion.rotation ?? 0);
        clearElevationPlacement();
        setTool('select');
      }
      return;
    }
    const placementAnchor = tool === 'wall' ? draft?.start
      : tool === 'rectangle-room' ? rectangleRoomDraft?.first
        : tool === 'item' ? furniturePlacement?.accepted[0]?.point
          : STRUCTURAL_TOOLS.has(tool) ? structuralPlacement?.accepted.at(-1)?.point
            : tool === 'revision-cloud' ? revisionCloudPlacement?.accepted.at(-1)?.point
              : tool === 'wiring' ? wiringPlacement?.accepted.at(-1)?.point
                : REGION_TOOLS.has(tool) ? regionPlacement?.session?.accepted.at(-1)?.point
                  : undefined;
    const result = snapped(point, placementAnchor);
    if (tool === 'item') {
      if (!furnitureChoice || !furniturePlacementRef.current) { setFurnitureOpen(true); return; }
      updateFurniturePlacement({ type: 'move', candidate: placementCandidate(result) });
      const accepted = updateFurniturePlacement({ type: 'accept', candidate: placementCandidate(result) });
      if (!accepted || accepted.accepted.length === 0) return;
      setFurnitureDrag({ pointerId: event.pointerId });
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (tool === 'column') {
      const current = structuralPlacementRef.current;
      if (!current || !structuralParameters || structuralParameters.kind !== 'column') return;
      updateStructuralPlacement({ type: 'move', candidate: placementCandidate(result) });
      const accepted = updateStructuralPlacement({ type: 'accept', candidate: placementCandidate(result) });
      if (!accepted || accepted.accepted.length === 0) return;
      setStructuralDrag({ pointerId: event.pointerId });
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (tool === 'beam' || tool === 'railing' || tool === 'stair') {
      const current = structuralPlacementRef.current;
      if (!current || current.stage !== 'placement') return;
      const numericInputActive = drawingText !== null || Boolean(cadText.trim());
      if (current.accepted.length > 0 && numericInputActive && (!structuralLineResolution || structuralLineResolution.error)) {
        const error = structuralLineResolution?.error ?? `Move the pointer to set the ${tool} direction.`;
        setDrawingGestureError(error);
        setMessage(error);
        return;
      }
      const acceptedSnap = current.accepted.length > 0 && numericInputActive ? structuralLineResolution!.snap : result;
      const source: PlacementCandidate['source'] = numericInputActive ? 'numeric' : 'pointer';
      const hadAnchor = current.accepted.length > 0;
      acceptStructuralLine(acceptedSnap, source);
      if (!hadAnchor) {
        resetDrawingInput();
        setMessage(`Move to preview the ${tool}, then click again or enter an exact length.`);
      }
      return;
    }
    if (tool === 'revision-cloud') {
      const current = revisionCloudPlacementRef.current;
      if (!current || current.stage !== 'placement') return;
      const numericInputActive = drawingText !== null || Boolean(cadText.trim());
      if (numericInputActive && (!revisionCloudResolution || revisionCloudResolution.error)) {
        const error = revisionCloudResolution?.error ?? 'Move the pointer to set the revision-cloud edge direction.';
        setDrawingGestureError(error);
        setMessage(error);
        return;
      }
      const acceptedSnap = numericInputActive ? revisionCloudResolution!.snap : result;
      const source: PlacementCandidate['source'] = numericInputActive ? 'numeric' : 'pointer';
      const first = current.accepted[0];
      const closeTolerance = Math.max(document.settings.snap.tolerance, 10 / camera.zoom);
      if (first && current.accepted.length >= current.minPoints && distance(first.point, acceptedSnap.point) <= closeTolerance) {
        finishRevisionCloud();
        return;
      }
      const accepted = updateRevisionCloudPlacement({ type: 'accept', candidate: placementCandidate(acceptedSnap, source) });
      if (accepted === current) {
        setMessage(current.accepted.length >= current.maxPoints ? `Revision clouds may have at most ${current.maxPoints} points. Press Enter to finish.` : 'Choose a different point; revision-cloud edges must have nonzero length.');
      } else {
        resetDrawingInput();
        setMessage(accepted && accepted.accepted.length >= accepted.maxPoints ? 'Maximum 200 points reached. Press Enter to finish.' : 'Click the next point, click the first point to close, or press Enter to finish.');
      }
      return;
    }
    if (tool === 'wiring') {
      const current = wiringPlacementRef.current;
      if (!current || current.stage !== 'placement') return;
      const numericInputActive = drawingText !== null || Boolean(cadText.trim());
      if (numericInputActive && (!wiringResolution || wiringResolution.error)) {
        const error = wiringResolution?.error ?? 'Move the pointer to set the wiring edge direction.';
        setDrawingGestureError(error);
        setMessage(error);
        return;
      }
      const acceptedSnap = numericInputActive ? wiringResolution!.snap : result;
      const source: PlacementCandidate['source'] = numericInputActive ? 'numeric' : 'pointer';
      const accepted = updateWiringPlacement({ type: 'accept', candidate: placementCandidate(acceptedSnap, source) });
      if (accepted === current) {
        setMessage(current.accepted.length >= current.maxPoints ? `Wiring polylines may have at most ${current.maxPoints} points. Press Enter to finish.` : 'Choose a different point; wiring edges must have nonzero length.');
      } else {
        resetDrawingInput();
        setMessage(accepted && accepted.accepted.length >= accepted.maxPoints ? 'Maximum 200 points reached. Press Enter to finish.' : 'Click the next point, or press Enter to finish.');
      }
      return;
    }
    if (REGION_TOOLS.has(tool)) {
      const current = regionPlacementRef.current;
      if (!current?.session || current.session.stage !== 'placement') return;
      const numericInputActive = drawingText !== null || Boolean(cadText.trim());
      if (current.session.accepted.length > 0 && numericInputActive && (!regionResolution || regionResolution.error)) {
        const error = regionResolution?.error ?? 'Move the pointer to set the region edge direction.';
        setDrawingGestureError(error);
        setMessage(error);
        return;
      }
      const acceptedSnap = current.session.accepted.length > 0 && numericInputActive ? regionResolution!.snap : result;
      const source: PlacementCandidate['source'] = numericInputActive ? 'numeric' : 'pointer';
      const first = current.session.accepted[0];
      const closeTolerance = Math.max(document.settings.snap.tolerance, 10 / camera.zoom);
      if (first && current.session.accepted.length >= current.session.minPoints && distance(first.point, acceptedSnap.point) <= closeTolerance) {
        finishRegionPlacement();
        return;
      }
      acceptRegionPoint(acceptedSnap, source);
      return;
    }
    if (tool === 'rectangle-room') {
      if (rectangleRoomDraft) return;
      resetDrawingInput();
      setRectangleRoomDraft({ first: result.point, pointerId: event.pointerId, layerId: activeLayerId, snap: result });
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    const constrained = draft ? orthogonalSnap(draft.start, result, event.shiftKey) : result;
    if (tool === 'wall') {
      if (!draft) {
        resetDrawingInput();
        const placement = transitionPlacement(createPlacementSession({ mode: 'two-point-line', owner: { tool: 'wall', layerId: activeLayerId } }), { type: 'accept', candidate: placementCandidate(constrained) });
        setDraft({ start: constrained.point, startVertexId: constrained.kind === 'vertex' ? constrained.targetId : undefined, current: constrained.point, snap: constrained, layerId: activeLayerId, placement });
      } else {
        setDraft({ ...draft, current: constrained.point, snap: constrained });
        const resolution = resolveDrawingEndpoint(draft.start, constrained, drawingLengthStatus, lockedAngle, MAX_TYPED_WALL_LENGTH_METRES, cadInputResult);
        if (resolution.error) { setMessage(resolution.error); return; }
        commitWall(draft, resolution.snap, drawingText !== null || cadInputResult.kind === 'resolved' ? 'numeric' : 'pointer');
      }
      return;
    }
    if (tool === 'calibrate') {
      const background = document.backgrounds.find((entry) => selectedIds.includes(entry.id));
      if (!background) { setMessage('Select an unlocked background before calibrating.'); return; }
      const source = planToSource(point, background);
      if (source.x < 0 || source.y < 0 || source.x > background.pixelWidth || source.y > background.pixelHeight) { setMessage('Calibration points must be on the visible image.'); return; }
      setCalibrationPoints((points) => points.length === 0 ? [point] : [points[0], point]);
      return;
    }
    addPointTool(constrained.point);
  };

  const svgPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (pan) { setCamera({ ...pan.camera, x: pan.camera.x + event.clientX - pan.client.x, y: pan.camera.y + event.clientY - pan.client.y }); return; }
    // Pinch zoom for touch via pointer tracking
    if (event.pointerType === 'touch') {
      touchPointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (pinchDistance !== null && event.pointerType === 'touch' && touchPointers.current.size >= 2) {
      const pointers = Array.from(touchPointers.current.values());
      const newDist = Math.hypot(pointers[0].x - pointers[1].x, pointers[0].y - pointers[1].y);
      const scale = newDist / pinchDistance;
      const midX = (pointers[0].x + pointers[1].x) / 2;
      const midY = (pointers[0].y + pointers[1].y) / 2;
      const rect = event.currentTarget.getBoundingClientRect();
      setCamera((value) => zoomAroundClient(value, { x: midX, y: midY }, scale, { x: rect.left, y: rect.top }));
      setPinchDistance(newDist);
      return;
    }
    const point = worldPoint(event.clientX, event.clientY);
    if (wallDrag) { setWallDrag({ ...wallDrag, currentPos: point }); return; }
    if (drag) { setDrag({ ...drag, current: point }); return; }
    if (openingDraft) {
      const draftWall = indexes.wallsById.get(openingDraft.wallId);
      const draftStart = draftWall ? indexes.verticesById.get(draftWall.startVertexId) : undefined;
      const draftEnd = draftWall ? indexes.verticesById.get(draftWall.endVertexId) : undefined;
      if (draftWall && draftStart && draftEnd) {
        const currentOffset = wallOffsetAt(draftWall, draftStart, draftEnd, point);
        if (currentOffset !== openingDraft.currentOffset) setOpeningDraft({ ...openingDraft, currentOffset });
      }
      return;
    }
    const snapAnchor = (tool === 'wall' ? draft?.start : undefined)
      ?? (tool === 'item' ? furniturePlacement?.accepted[0]?.point : undefined)
      ?? (STRUCTURAL_TOOLS.has(tool) ? structuralPlacement?.accepted.at(-1)?.point : undefined)
      ?? (tool === 'revision-cloud' ? revisionCloudPlacement?.accepted.at(-1)?.point : undefined)
      ?? (tool === 'wiring' ? wiringPlacement?.accepted.at(-1)?.point : undefined)
      ?? (REGION_TOOLS.has(tool) ? regionPlacement?.session?.accepted.at(-1)?.point : undefined);
    const result = snapped(point, snapAnchor);
    if (tool === 'item' && furnitureChoice && furniturePlacement?.stage === 'placement') {
      if (furnitureDrag && event.pointerId !== furnitureDrag.pointerId) return;
      updateFurniturePlacement({ type: 'move', candidate: placementCandidate(result) });
      return;
    }
    if (tool === 'column' && structuralParameters?.kind === 'column' && structuralPlacement?.stage === 'placement') {
      if (structuralDrag && event.pointerId !== structuralDrag.pointerId) return;
      updateStructuralPlacement({ type: 'move', candidate: placementCandidate(result) });
      return;
    }
    if ((tool === 'beam' || tool === 'railing' || tool === 'stair') && structuralPlacement?.stage === 'placement') {
      updateStructuralPlacement({ type: 'move', candidate: placementCandidate(result) });
      return;
    }
    if (tool === 'revision-cloud' && revisionCloudPlacement?.stage === 'placement') {
      updateRevisionCloudPlacement({ type: 'move', candidate: placementCandidate(result) });
      return;
    }
    if (tool === 'wiring' && wiringPlacement?.stage === 'placement') {
      updateWiringPlacement({ type: 'move', candidate: placementCandidate(result) });
      return;
    }
    if (REGION_TOOLS.has(tool) && regionPlacement?.session?.stage === 'placement') {
      updateRegionPlacement({ type: 'move', candidate: placementCandidate(result) });
      return;
    }
    if (tool === 'section-mark' && sectionLinePlacement?.stage === 'placement') {
      updateSectionLinePlacement({ type: 'move', candidate: placementCandidate(result) });
      return;
    }
    if (tool === 'elevation-marker' && elevationPlacement?.stage === 'placement') {
      updateElevationPlacement({ type: 'move', candidate: placementCandidate(result) });
      return;
    }
    if (rectangleRoomDraft) {
      if (event.pointerId !== rectangleRoomDraft.pointerId) return;
      setDrawingGestureError(null);
      setRectangleRoomDraft({ ...rectangleRoomDraft, snap: result });
      return;
    }
    if (draft) {
      const constrained = orthogonalSnap(draft.start, result, event.shiftKey);
      if (tool === 'wall') setDrawingGestureError(null);
      setDraft({ ...draft, current: constrained.point, snap: constrained });
    }
    if (measure && !measureFixed) setMeasure({ ...measure, current: result.point });
    if (tool === 'guide-line' && guideDraft) {
      setGuideDraft({ ...guideDraft, current: result.point });
    }
  };

  const cleanupPointerTracking = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.pointerType === 'touch') touchPointers.current.delete(event.pointerId);
    setPinchDistance(null);
  };

  const svgPointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    cleanupPointerTracking(event);
    if (structuralDrag) {
      if (event.pointerId !== structuralDrag.pointerId) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      setStructuralDrag(null);
      commitStructuralColumn();
      return;
    }
    if (furnitureDrag) {
      if (event.pointerId !== furnitureDrag.pointerId) return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      setFurnitureDrag(null);
      commitFurniturePlacement();
      return;
    }
    if (rectangleRoomDraft) {
      if (event.pointerId !== rectangleRoomDraft.pointerId) return;
      const workspace = useWorkspaceStore.getState();
      if (workspace.tool !== 'rectangle-room' || workspace.activeLayerId !== rectangleRoomDraft.layerId) {
        clearRectangleRoomDraft();
        resetDrawingInput();
        return;
      }
      const finalSnap = snapped(worldPoint(event.clientX, event.clientY));
      const finalDraft = { ...rectangleRoomDraft, snap: finalSnap };
      const resolution = resolveDrawingEndpoint(finalDraft.first, finalSnap, drawingLengthStatus, lockedAngle, MAX_TYPED_RECTANGLE_DIAGONAL_METRES, cadInputResult);
      if (resolution.error) {
        setRectangleRoomDraft(finalDraft);
        releaseRectangleRoomPointer(finalDraft.pointerId);
        setMessage(resolution.error);
        return;
      }
      commitRectangleRoom(finalDraft, resolution);
      return;
    }
    setPan(null);
    finishWallDrag();
    finishDrag();
  };

  const svgPointerCancel = (event: ReactPointerEvent<SVGSVGElement>) => {
    cleanupPointerTracking(event);
    if (furnitureDrag) {
      if (event.pointerId !== furnitureDrag.pointerId) return;
      cancelDrawing();
      return;
    }
    if (structuralPlacementRef.current) {
      if (structuralDrag && event.pointerId !== structuralDrag.pointerId) return;
      cancelDrawing();
      return;
    }
    if (regionPlacementRef.current) {
      cancelDrawing();
      return;
    }
    if (rectangleRoomDraft) {
      if (event.pointerId !== rectangleRoomDraft.pointerId) return;
      clearRectangleRoomDraft();
      resetDrawingInput();
      return;
    }
    setPan(null);
    setWallDrag(null);
    setDrag(null);
    resetDrawingInput();
  };

  const onWheel = (event: WheelEvent<SVGSVGElement>) => {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    setCamera((value) => zoomAroundClient(value, { x: event.clientX, y: event.clientY }, Math.exp(-event.deltaY * 0.0015), { x: rect.left, y: rect.top }));
  };

  const onSvgContextMenu = useCallback((event: React.MouseEvent<SVGSVGElement>) => {
    event.preventDefault();
    let target = event.target as Element | null;
    while (target && target !== event.currentTarget) {
      const eid = target.getAttribute('data-eid');
      if (eid) {
        select([eid]);
        setContextMenu({ x: event.clientX, y: event.clientY, entityId: eid });
        return;
      }
      target = target.parentElement;
    }
  }, [select]);

  const onSvgKeyDown = useCallback((event: React.KeyboardEvent<SVGSVGElement>) => {
    const target = event.target as Element;
    const eid = target.getAttribute?.('data-eid');
    if (!eid) return;

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      // Select the entity (toggle if shift held, else select single)
      select(event.shiftKey ? [...selectedIds, eid] : [eid]);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      // Delete selected entity
      select([eid]);
      deleteSelection();
    } else if (event.key === 'Tab') {
      // Let Tab move naturally between focusable elements
      // SVG elements with tabindex will be in tab order
    }
  }, [select, deleteSelection, selectedIds]);

  const selected = selectedIds.length === 1 ? selectedIds[0] : null;
  const selectedWall = document.walls.find((wall) => wall.id === selected);
  const selectedOpening = document.openings.find((opening) => opening.id === selected);
  const selectedBackground = document.backgrounds.find((background) => background.id === selected);
  const selectedItem = document.items.find((item) => item.id === selected);
  const selectedLabel = document.labels.find((label) => label.id === selected);
  const selectedDimension = document.dimensions.find((dimension) => dimension.id === selected);
  const selectedLeader = selectedIds.length === 1 ? document.leaders.find((l) => l.id === selectedIds[0]) ?? null : null;
  const selectedMarker = selectedIds.length === 1 ? document.markers.find((m) => m.id === selectedIds[0]) ?? null : null;
  const selectedRevisionCloud = selectedIds.length === 1 ? document.revisionClouds.find((r) => r.id === selectedIds[0]) ?? null : null;
  const selectedSectionLine = selectedIds.length === 1 ? document.sectionLines.find((s) => s.id === selectedIds[0]) ?? null : null;
  const selectedElevationEntity = selectedIds.length === 1 ? document.elevations.find((e) => e.id === selectedIds[0]) ?? null : null;
  const selectedSlab = selectedIds.length === 1 ? document.slabs.find((entry) => entry.id === selectedIds[0]) ?? null : null;
  const selectedZone = selectedIds.length === 1 ? document.zones.find((entry) => entry.id === selectedIds[0]) ?? null : null;
  const selectedRoof = selectedIds.length === 1 ? document.roofs.find((entry) => entry.id === selectedIds[0]) ?? null : null;
  const selectedSitePadId = selectedIds.length === 1 ? sitePadIdFromSelectionKey(selectedIds[0]) : null;
  const selectedSitePad = selectedSitePadId ? document.settings.site.flatPads.find((entry) => entry.id === selectedSitePadId) ?? null : null;
  const selectedStair = selectedIds.length === 1 ? document.stairs.find((entry) => entry.id === selectedIds[0]) ?? null : null;
  const selectedEditable = selected !== null && regionEntityIsEditable(document, selected);
  const dragDelta = drag ? { x: drag.current.x - drag.start.x, y: drag.current.y - drag.start.y } : { x: 0, y: 0 };
  const gridMinor = document.settings.grid.spacing / document.settings.grid.subdivisions;
  const viewBox = cameraViewBox(camera, viewport);
  const estimatedSvgElements = estimateSvgElementCount(document);
  const threshold = canvasViewportThresholdOverride ?? CANVAS_VIEWPORT_SVG_ELEMENT_THRESHOLD;
  const useCanvasViewport = estimatedSvgElements > threshold;

  const labelDialogRef = useFocusTrap<HTMLFormElement>(labelPoint !== null);
  const calibrationDialogRef = useFocusTrap<HTMLFormElement>(calibrationPoints.length === 2 && selectedBackground !== null);

  // Make plan entities keyboard-focusable via a tabIndex on entity-hit elements
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const entityHits = svg.querySelectorAll<SVGElement>('[data-eid]');
    for (const el of entityHits) {
      if (!el.getAttribute('tabindex')) {
        el.setAttribute('tabindex', '0');
        el.setAttribute('role', 'button');
      }
    }
  }, [document, camera, viewBox]);

  const updateSelectedWallEndpoint = (vertexId: string, axis: 'x' | 'y', value: number) => {
    if (!Number.isFinite(value)) return;
    try { store.getState().execute('Update wall endpoint', (draftDocument) => { const vertex = draftDocument.vertices.find((entry) => entry.id === vertexId); if (!vertex) throw new Error('Wall endpoint not found.'); vertex[axis] = value; }); } catch (error) { reportError(error); }
  };
  const updateColumnSafely = (id: string, changes: Record<string, unknown>) => {
    try { store.getState().updateColumn(id, changes); return true; } catch (error) { reportError(error); return false; }
  };
  const updateBeamSafely = (id: string, changes: Partial<Omit<Beam, 'id'>>) => {
    try { store.getState().updateBeam(id, changes); return true; } catch (error) { reportError(error); return false; }
  };
  const updateRailingSafely = (id: string, changes: Partial<Omit<Railing, 'id'>>) => {
    try { store.getState().updateRailing(id, changes); return true; } catch (error) { reportError(error); return false; }
  };
  const updateStairSafely = (id: string, changes: Partial<Omit<Stair, 'id'>>) => {
    try { store.getState().updateStair(id, changes); return true; } catch (error) { reportError(error); return false; }
  };
  const updateSlabSafely = (id: string, changes: Partial<Omit<Slab, 'id'>>) => {
    try { store.getState().updateSlab(id, changes); return true; } catch (error) { reportError(error); return false; }
  };
  const updateZoneSafely = (id: string, changes: Partial<Omit<Zone, 'id'>>) => {
    try { store.getState().updateZone(id, changes); return true; } catch (error) { reportError(error); return false; }
  };
  const updateRoofSafely = (id: string, changes: Partial<Omit<Roof, 'id'>>) => {
    try { store.getState().updateRoof(id, changes); return true; } catch (error) { reportError(error); return false; }
  };
  const updateSitePadSafely = (id: string, changes: Partial<Omit<SitePad, 'id'>>) => {
    try { store.getState().updateSitePad(id, changes); return true; } catch (error) { reportError(error); return false; }
  };

  const addLayer = () => {
    const id = createId();
    try { store.getState().addLayer({ id, levelId: createId(), name: `Floor ${document.layers.length + 1}`, elevation: activeLayer.elevation + activeLayer.height, height: activeLayer.height, visible: true, locked: false }); setActiveLayer(id); } catch (error) { reportError(error); }
  };
  const renameLayer = () => {
    const name = window.prompt('Layer name', activeLayer.name)?.trim();
    if (!name || name === activeLayer.name) return;
    try { store.getState().updateLayer(activeLayer.id, { name }); } catch (error) { reportError(error); }
  };
  const removeLayer = () => {
    if (document.layers.length === 1) { setMessage('A project must keep at least one layer.'); return; }
    if (!window.confirm(`Delete “${activeLayer.name}” and all entities on it?`)) return;
    const next = document.layers.find((layer) => layer.id !== activeLayer.id)!;
    try { store.getState().deleteLayer(activeLayer.id); setActiveLayer(next.id); } catch (error) { reportError(error); }
  };

  const selectionDisabledReason = selectedIds.length === 0 ? 'Select an entity first.' : !selectedIds.every((id) => regionEntityIsEditable(document, id)) ? 'Unlock every selected entity layer before editing the selection.' : null;
  const multiSelectionReason = selectedIds.length < 2 ? 'Select at least two entities.' : !areEntitiesEditable(document, selectedIds) ? 'Unlock every selected entity layer.' : null;
  const lockedLayerReason = activeLayer.locked ? 'Unlock the active layer before using this command.' : null;
  const cancelDrawing = () => {
    if (furnitureDrag && svgRef.current?.hasPointerCapture(furnitureDrag.pointerId)) svgRef.current.releasePointerCapture(furnitureDrag.pointerId);
    if (structuralDrag && svgRef.current?.hasPointerCapture(structuralDrag.pointerId)) svgRef.current.releasePointerCapture(structuralDrag.pointerId);
    if (furniturePlacementRef.current) updateFurniturePlacement({ type: 'cancel' });
    if (revisionCloudPlacementRef.current) updateRevisionCloudPlacement({ type: 'cancel' });
    clearWiringPlacement();
    if (structuralPlacementRef.current) updateStructuralPlacement({ type: 'cancel' });
    clearRegionPlacement();
    clearSectionLinePlacement();
    clearElevationPlacement();
    furniturePlacementRef.current = null;
    revisionCloudPlacementRef.current = null;
    structuralPlacementRef.current = null;
    setFurniturePlacement(null);
    setRevisionCloudPlacement(null);
    setStructuralPlacement(null);
    setStructuralDialog(null);
    setStructuralParameters(null);
    setStructuralDrag(null);
    clearRectangleRoomDraft();
    setDraft(null);
    setOpeningDraft(null);
    setWallDrag(null);
    setFurnitureOpen(false);
    setFurnitureChoice(null);
    setFurnitureDrag(null);
    resetDrawingInput();
    setMeasure(null);
    setMeasureFixed(false);
    setMeasurePoints([]);
    setCalibrationPoints([]);
    setGuideDraft(null);
    setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null });
    select([]);
    setTool('select');
  };
  const acceptDrawingInput = (): boolean => {
    if (tool === 'item' && furniturePlacementRef.current) {
      if (drawingText === null) return false;
      if (furnitureAngleStatus.status === 'empty') {
        const error = 'Enter an angle before accepting numeric placement input.';
        setDrawingGestureError(error);
        setMessage(error);
        return true;
      }
      if (furnitureAngleStatus.status === 'invalid') { setMessage(furnitureAngleStatus.message); return true; }
      updateFurniturePlacement({ type: 'set-rotation', radians: furnitureAngleStatus.radians });
      commitFurniturePlacement();
      return true;
    }
    if (tool === 'column' && structuralPlacementRef.current) {
      if (structuralParameters?.kind !== 'column' || structuralParameters.shape !== 'rectangular' || drawingText === null) return false;
      if (structuralAngleStatus.status === 'empty') {
        const error = 'Enter an angle before accepting numeric placement input.';
        setDrawingGestureError(error);
        setMessage(error);
        return true;
      }
      if (structuralAngleStatus.status === 'invalid') { setMessage(structuralAngleStatus.message); return true; }
      updateStructuralPlacement({ type: 'set-rotation', radians: structuralAngleStatus.radians });
      commitStructuralColumn();
      return true;
    }
    if (tool === 'elevation-marker' && elevationPlacementRef.current) {
      if (drawingText === null) return false;
      if (structuralAngleStatus.status === 'empty') {
        const error = 'Enter an angle before accepting numeric placement input.';
        setDrawingGestureError(error);
        setMessage(error);
        return true;
      }
      if (structuralAngleStatus.status === 'invalid') { setMessage(structuralAngleStatus.message); return true; }
      updateElevationPlacement({ type: 'set-rotation', radians: structuralAngleStatus.radians });
      const current = elevationPlacementRef.current;
      if (current && current.preview) {
        const completed = transitionPlacement(current, { type: 'finish' });
        if (completed.completion?.mode === 'point-rotation') {
          commitElevationPlacement(completed.completion.point.point, completed.completion.rotation ?? 0);
          clearElevationPlacement();
          setTool('select');
        }
      }
      return true;
    }
    const hasCadInput = cadInputResult.kind !== 'empty';
    if (drawingText === null && !hasCadInput) return false;
    if (!hasCadInput && drawingLengthStatus.status === 'empty') {
      const error = 'Enter a length before accepting numeric drawing input.';
      setDrawingGestureError(error);
      setMessage(error);
      return true;
    }
    if (!hasCadInput && drawingLengthStatus.status === 'invalid') { setMessage(drawingLengthStatus.message); return true; }
    if (tool === 'wall' && draft && wallResolution) {
      if (wallResolution.error) { setMessage(wallResolution.error); return true; }
      commitWall(draft, wallResolution.snap, 'numeric');
      return true;
    }
    if (tool === 'rectangle-room' && rectangleRoomDraft && rectangleRoomResolution) {
      if (rectangleRoomResolution.error) { setMessage(rectangleRoomResolution.error); return true; }
      commitRectangleRoom(rectangleRoomDraft, rectangleRoomResolution);
      return true;
    }
    if (tool === 'revision-cloud' && revisionCloudResolution) {
      if (revisionCloudResolution.error) { setMessage(revisionCloudResolution.error); return true; }
      const current = revisionCloudPlacementRef.current;
      if (!current) return false;
      const accepted = updateRevisionCloudPlacement({ type: 'accept', candidate: placementCandidate(revisionCloudResolution.snap, 'numeric') });
      if (accepted === current) {
        setMessage(current.accepted.length >= current.maxPoints ? `Revision clouds may have at most ${current.maxPoints} points. Press Enter to finish.` : 'Choose a different edge length; revision-cloud edges must have nonzero length.');
      } else {
        resetDrawingInput();
        setMessage('Numeric revision-cloud edge accepted. Click the next point or press Enter to finish.');
      }
      return true;
    }
    if (tool === 'wiring' && wiringResolution) {
      if (wiringResolution.error) { setMessage(wiringResolution.error); return true; }
      const current = wiringPlacementRef.current;
      if (!current) return false;
      const accepted = updateWiringPlacement({ type: 'accept', candidate: placementCandidate(wiringResolution.snap, 'numeric') });
      if (accepted === current) {
        setMessage(current.accepted.length >= current.maxPoints ? `Wiring polylines may have at most ${current.maxPoints} points. Press Enter to finish.` : 'Choose a different edge length; wiring edges must have nonzero length.');
      } else {
        resetDrawingInput();
        setMessage('Numeric wiring edge accepted. Click the next point or press Enter to finish.');
      }
      return true;
    }
    if (REGION_TOOLS.has(tool) && regionResolution) {
      if (regionResolution.error) { setMessage(regionResolution.error); return true; }
      acceptRegionPoint(regionResolution.snap, 'numeric');
      return true;
    }
    if ((tool === 'beam' || tool === 'railing' || tool === 'stair') && structuralLineResolution) {
      if (structuralLineResolution.error) { setMessage(structuralLineResolution.error); return true; }
      acceptStructuralLine(structuralLineResolution.snap, 'numeric');
      return true;
    }
    return false;
  };
  const finishDrawing = () => {
    if (acceptDrawingInput()) return;
    if (tool === 'revision-cloud') { finishRevisionCloud(); return; }
    if (tool === 'wiring') { finishWiringPolyline(); return; }
    if (REGION_TOOLS.has(tool)) { finishRegionPlacement(); return; }
    if (tool === 'item') { commitFurniturePlacement(); return; }
    if (tool === 'column') { commitStructuralColumn(); return; }
    if (tool === 'elevation-marker') {
      const current = elevationPlacementRef.current;
      if (!current || current.stage !== 'placement') return;
      const completed = transitionPlacement(current, { type: 'finish' });
      if (completed.completion?.mode === 'point-rotation') {
        commitElevationPlacement(completed.completion.point.point, completed.completion.rotation ?? 0);
        clearElevationPlacement();
        setTool('select');
      }
      return;
    }
    if (tool === 'beam' || tool === 'railing' || tool === 'stair') { finishStructuralLine(); return; }
    if (tool === 'wall') {
      setDraft(null);
      resetDrawingInput();
      setTool('select');
    }
  };
  const drawingInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      finishDrawing();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelDrawing();
    } else if (event.key === 'Tab' && !event.shiftKey && (tool === 'wall' || tool === 'rectangle-room')) {
      event.preventDefault();
      event.stopPropagation();
      toggleDrawingAngle();
    }
  };
  const getSelectionBounds = useCallback(() => {
    if (!selectedIds.length) return null;
    const doc = store.getState().document;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const id of selectedIds) {
      const item = doc.items.find((e) => e.id === id);
      if (item) { minX = Math.min(minX, item.transform.x - item.width / 2); maxX = Math.max(maxX, item.transform.x + item.width / 2); minY = Math.min(minY, item.transform.y - item.depth / 2); maxY = Math.max(maxY, item.transform.y + item.depth / 2); continue; }
      const label = doc.labels.find((e) => e.id === id);
      if (label) { minX = Math.min(minX, label.position.x); maxX = Math.max(maxX, label.position.x); minY = Math.min(minY, label.position.y); maxY = Math.max(maxY, label.position.y); continue; }
      const bg = doc.backgrounds.find((e) => e.id === id);
      if (bg) {
        const w = bg.pixelWidth * bg.metresPerPixel * bg.transform.scaleX;
        const h = bg.pixelHeight * bg.metresPerPixel * bg.transform.scaleY;
        minX = Math.min(minX, bg.transform.x); maxX = Math.max(maxX, bg.transform.x + w);
        minY = Math.min(minY, bg.transform.y); maxY = Math.max(maxY, bg.transform.y + h);
      }
    }
    return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
  }, [selectedIds, store]);

  const alignSelection = useCallback((axis: 'x' | 'y', edge: 'min' | 'max' | 'center') => {
    if (!selectedIds.length) return;
    if (!areEntitiesEditable(store.getState().document, selectedIds)) { setMessage('Unlock every selected entity layer before editing the selection.'); return; }
    const bounds = getSelectionBounds();
    if (!bounds) return;
    const target = edge === 'min' ? (axis === 'x' ? bounds.minX : bounds.minY) : edge === 'max' ? (axis === 'x' ? bounds.maxX : bounds.maxY) : (axis === 'x' ? (bounds.minX + bounds.maxX) / 2 : (bounds.minY + bounds.maxY) / 2);
    try {
      store.getState().execute('Align selection', (draft) => {
        for (const id of selectedIds) {
          const item = draft.items.find((e) => e.id === id);
          if (item) {
            const itemEdge = edge === 'min' ? item.transform[axis] - (axis === 'x' ? item.width / 2 : item.depth / 2) : edge === 'max' ? item.transform[axis] + (axis === 'x' ? item.width / 2 : item.depth / 2) : item.transform[axis];
            item.transform[axis] += target - itemEdge;
            continue;
          }
          const label = draft.labels.find((e) => e.id === id);
          if (label) { label.position[axis] += target - label.position[axis]; continue; }
        }
      });
    } catch (error) { reportError(error); }
  }, [getSelectionBounds, reportError, selectedIds, store, setMessage]);

  const distributeSelection = useCallback((axis: 'x' | 'y') => {
    if (selectedIds.length < 3) { setMessage('Select at least three entities to distribute.'); return; }
    if (!areEntitiesEditable(store.getState().document, selectedIds)) { setMessage('Unlock every selected entity layer.'); return; }
    const doc = store.getState().document;
    const entries: { id: string; pos: number; size: number }[] = [];
    for (const id of selectedIds) {
      const item = doc.items.find((e) => e.id === id);
      if (item) { entries.push({ id, pos: item.transform[axis], size: axis === 'x' ? item.width : item.depth }); continue; }
      const label = doc.labels.find((e) => e.id === id);
      if (label) { entries.push({ id, pos: label.position[axis], size: 0 }); continue; }
    }
    if (entries.length < 3) { setMessage('Distribute needs at least three movable entities.'); return; }
    entries.sort((a, b) => a.pos - b.pos);
    const first = entries[0].pos;
    const last = entries[entries.length - 1].pos;
    const gap = (last - first) / (entries.length - 1);
    try {
      store.getState().execute('Distribute selection', (draft) => {
        for (let i = 1; i < entries.length - 1; i++) {
          const target = first + gap * i;
          const item = draft.items.find((e) => e.id === entries[i].id);
          if (item) { item.transform[axis] += target - entries[i].pos; continue; }
          const label = draft.labels.find((e) => e.id === entries[i].id);
          if (label) { label.position[axis] += target - entries[i].pos; }
        }
      });
    } catch (error) { reportError(error); }
  }, [reportError, selectedIds, store, setMessage]);

  const mirrorSelection = useCallback((axis: 'x' | 'y') => {
    if (!selectedIds.length) return;
    if (!areEntitiesEditable(store.getState().document, selectedIds)) { setMessage('Unlock every selected entity layer.'); return; }
    const doc = store.getState().document;
    let center = 0; let count = 0;
    for (const id of selectedIds) {
      const item = doc.items.find((e) => e.id === id);
      if (item) { center += item.transform[axis]; count++; continue; }
      const label = doc.labels.find((e) => e.id === id);
      if (label) { center += label.position[axis]; count++; continue; }
    }
    if (count === 0) return;
    center /= count;
    try {
      store.getState().execute('Mirror selection', (draft) => {
        for (const id of selectedIds) {
          const item = draft.items.find((e) => e.id === id);
          if (item) {
            item.transform[axis] = center + (center - item.transform[axis]);
            if (axis === 'x') item.transform.rotation = -item.transform.rotation;
            continue;
          }
          const label = draft.labels.find((e) => e.id === id);
          if (label) { label.position[axis] = center + (center - label.position[axis]); label.rotation = -label.rotation; }
        }
      });
    } catch (error) { reportError(error); }
  }, [reportError, selectedIds, store, setMessage]);

  const rotateSelection90 = useCallback(() => {
    if (!selectedIds.length) return;
    if (!areEntitiesEditable(store.getState().document, selectedIds)) { setMessage('Unlock every selected entity layer.'); return; }
    try {
      store.getState().execute('Rotate 90°', (draft) => {
        const pivot = { x: 0, y: 0 }; let count = 0;
        for (const id of selectedIds) {
          const item = draft.items.find((e) => e.id === id);
          if (item) { pivot.x += item.transform.x; pivot.y += item.transform.y; count++; }
        }
        if (count > 0) { pivot.x /= count; pivot.y /= count; }
        for (const id of selectedIds) {
          const item = draft.items.find((e) => e.id === id);
          if (item) {
            const dx = item.transform.x - pivot.x;
            const dy = item.transform.y - pivot.y;
            item.transform.x = pivot.x - dy;
            item.transform.y = pivot.y + dx;
            item.transform.rotation += Math.PI / 2;
            const w = item.width; item.width = item.depth; item.depth = w;
          }
        }
      });
    } catch (error) { reportError(error); }
  }, [reportError, selectedIds, store, setMessage]);

  const handleDraftingVerbClick = useCallback((point: Vec2) => {
    const doc = store.getState().document;
    const result = snapped(point);

    // Find the wall under the click point (for tools that operate on walls)
    const clickedWall = doc.walls.find((wall) => {
      if (wall.layerId !== activeLayerId) return false;
      const start = doc.vertices.find((v) => v.id === wall.startVertexId);
      const end = doc.vertices.find((v) => v.id === wall.endVertexId);
      if (!start || !end) return false;
      if (wall.curve) return false; // Skip curved walls for simplicity
      const proj = closestPointOnSegment(result.point, start, end);
      return proj.distance <= (wall.thickness / 2 + 0.1);
    });

    const state = draftingVerbState;

    if (tool === 'offset') {
      if (state.step === 0) {
        if (!clickedWall) { setMessage('Click on a wall to offset.'); return; }
        setDraftingVerbState({ ...state, kind: 'offset', step: 1, wallIds: [clickedWall.id], point1: result.point });
        setMessage('Click on the side to set the offset distance.');
      } else if (state.step === 1) {
        const wall = doc.walls.find((w) => w.id === state.wallIds[0]);
        if (!wall) { setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null }); return; }
        const start = doc.vertices.find((v) => v.id === wall.startVertexId);
        const end = doc.vertices.find((v) => v.id === wall.endVertexId);
        if (!start || !end) return;

        // Signed distance from the wall centerline to the clicked point
        const wx = end.x - start.x;
        const wy = end.y - start.y;
        const wLen = Math.hypot(wx, wy);
        if (wLen < 0.001) return;
        const cross = wx * (result.point.y - start.y) - wy * (result.point.x - start.x);
        const signedDist = cross / wLen;
        if (Math.abs(signedDist) < 0.001) { setMessage('Click on one side of the wall, not on it.'); return; }

        try {
          store.getState().offsetWall(state.wallIds[0], signedDist);
          setMessage(`Wall offset by ${formatLength(Math.abs(signedDist), document.settings.displayUnit)}.`);
        } catch (error) { setMessage(error instanceof Error ? error.message : 'Offset failed.'); }
        setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null });
      }
      return;
    }

    if (tool === 'trim') {
      if (state.step === 0) {
        if (!clickedWall) { setMessage('Click on the wall segment to trim.'); return; }
        setDraftingVerbState({ ...state, kind: 'trim', step: 1, wallIds: [clickedWall.id], point1: result.point });
        setMessage('Now click on the cutting wall (the wall that defines the trim boundary), or click near the end to trim to that end.');
      } else if (state.step === 1) {
        if (clickedWall && clickedWall.id !== state.wallIds[0]) {
          const wallToTrim = state.wallIds[0];
          const ws = doc.vertices.find((v) => v.id === clickedWall.startVertexId);
          const we = doc.vertices.find((v) => v.id === clickedWall.endVertexId);
          if (!ws || !we) return;
          const proj = closestPointOnSegment(state.point1!, ws, we);
          const trimEnd = proj.t < 0.5 ? 'start' : 'end';
          try {
            store.getState().trimWall(wallToTrim, clickedWall.id, trimEnd);
            setMessage('Wall trimmed.');
          } catch (error) { setMessage(error instanceof Error ? error.message : 'Trim failed.'); }
        } else {
          setMessage('Click on a different wall to use as the cutting edge.');
        }
        setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null });
      }
      return;
    }

    if (tool === 'extend') {
      if (state.step === 0) {
        if (!clickedWall) { setMessage('Click on the wall to extend.'); return; }
        setDraftingVerbState({ ...state, kind: 'extend', step: 1, wallIds: [clickedWall.id], point1: result.point });
        setMessage('Now click on the target wall to extend to.');
      } else if (state.step === 1) {
        if (clickedWall && clickedWall.id !== state.wallIds[0]) {
          try {
            store.getState().extendWall(state.wallIds[0], clickedWall.id, 'end');
            setMessage('Wall extended.');
          } catch (error) { setMessage(error instanceof Error ? error.message : 'Extend failed.'); }
        } else {
          setMessage('Click on a different wall to extend to.');
        }
        setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null });
      }
      return;
    }

    if (tool === 'fillet' || tool === 'chamfer') {
      if (state.step === 0) {
        if (!clickedWall) { setMessage(`Click on the first ${tool === 'fillet' ? 'wall to fillet' : 'wall to chamfer'}.`); return; }
        setDraftingVerbState({ ...state, kind: tool, step: 1, wallIds: [clickedWall.id], point1: result.point });
        setMessage(`Now click on the adjacent ${tool === 'fillet' ? 'wall to fillet' : 'wall to chamfer'}.`);
      } else if (state.step === 1) {
        if (clickedWall && clickedWall.id !== state.wallIds[0]) {
          const w1 = doc.walls.find((w) => w.id === state.wallIds[0])!;
          const w1start = doc.vertices.find((v) => v.id === w1.startVertexId)!;
          const w1end = doc.vertices.find((v) => v.id === w1.endVertexId)!;
          const w2start = doc.vertices.find((v) => v.id === clickedWall.startVertexId)!;
          const w2end = doc.vertices.find((v) => v.id === clickedWall.endVertexId)!;
          const shared = findSharedVertex(w1, w1start, w1end, clickedWall, w2start, w2end);
          if (!shared) { setMessage('Walls must share a vertex. Select adjacent walls.'); return; }

          const dist1 = distance(shared.shared, shared.outer1);
          const dist2 = distance(shared.shared, shared.outer2);
          const defaultVal = Math.min(dist1, dist2) * 0.3;

          if (tool === 'fillet') {
            const radius = window.prompt(`Enter fillet radius (max ${Math.min(dist1, dist2).toFixed(3)}m):`, defaultVal.toFixed(3));
            if (!radius) { setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null }); return; }
            const r = parseFloat(radius);
            if (!Number.isFinite(r) || r <= 0) { setMessage('Invalid radius.'); }
            else {
              try { store.getState().filletWalls(state.wallIds[0], clickedWall.id, r); setMessage('Fillet added.'); }
              catch (error) { setMessage(error instanceof Error ? error.message : 'Fillet failed.'); }
            }
          } else {
            const distStr = window.prompt(`Enter chamfer distance along first wall (max ${dist1.toFixed(3)}m):`, defaultVal.toFixed(3));
            if (!distStr) { setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null }); return; }
            const d1 = parseFloat(distStr);
            if (!Number.isFinite(d1) || d1 <= 0) { setMessage('Invalid distance.'); }
            else {
              const distStr2 = window.prompt(`Enter chamfer distance along second wall (max ${dist2.toFixed(3)}m):`, d1.toFixed(3));
              if (!distStr2) { setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null }); return; }
              const d2 = parseFloat(distStr2);
              if (!Number.isFinite(d2) || d2 <= 0) { setMessage('Invalid distance.'); }
              else {
                try { store.getState().chamferWalls(state.wallIds[0], clickedWall.id, d1, d2); setMessage('Chamfer added.'); }
                catch (error) { setMessage(error instanceof Error ? error.message : 'Chamfer failed.'); }
              }
            }
          }
        } else {
          setMessage(`Click on a different adjacent ${tool === 'fillet' ? 'wall' : 'wall'}.`);
        }
        setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null });
      }
      return;
    }

    if (tool === 'array') {
      const selected = useWorkspaceStore.getState().selectedIds;
      const selectedWalls = selected.filter((id) => doc.walls.some((w) => w.id === id));
      if (selectedWalls.length === 0) { setMessage('Select at least one wall first, then activate the Array tool.'); return; }

      const arrayType = window.prompt('Array type: "linear" or "polar"?', 'linear');
      if (!arrayType || !['linear', 'polar'].includes(arrayType.toLowerCase())) { setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null }); return; }

      if (arrayType.toLowerCase() === 'linear') {
        const dirStr = window.prompt('Array direction (e.g., "1,0" for right, "0,1" for up):', '1,0');
        if (!dirStr) { setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null }); return; }
        const [dx, dy] = dirStr.split(',').map(Number);
        if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) { setMessage('Invalid direction.'); return; }
        const spacing = parseFloat(window.prompt('Spacing between copies (metres):', '1') ?? '');
        if (!Number.isFinite(spacing) || spacing <= 0) { setMessage('Invalid spacing.'); return; }
        const count = parseInt(window.prompt('Number of copies (2-100):', '3') ?? '', 10);
        if (!Number.isFinite(count) || count < 2 || count > 100) { setMessage('Invalid count.'); return; }
        try {
          store.getState().linearArrayWalls(selectedWalls, { x: dx, y: dy }, spacing, count);
          setMessage(`Array complete: ${count} copies of ${selectedWalls.length} walls.`);
        } catch (error) { setMessage(error instanceof Error ? error.message : 'Array failed.'); }
      } else {
        const centerStr = window.prompt('Center point (x,y):', '0,0');
        if (!centerStr) { setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null }); return; }
        const [cx, cy] = centerStr.split(',').map(Number);
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) { setMessage('Invalid center.'); return; }
        const angleStep = parseFloat(window.prompt('Angle step between copies (degrees):', '45') ?? '');
        if (!Number.isFinite(angleStep) || Math.abs(angleStep) < 0.1) { setMessage('Invalid angle step.'); return; }
        const count = parseInt(window.prompt('Number of copies (2-100):', '4') ?? '', 10);
        if (!Number.isFinite(count) || count < 2 || count > 100) { setMessage('Invalid count.'); return; }
        try {
          store.getState().polarArrayWalls(selectedWalls, { x: cx, y: cy }, angleStep, count);
          setMessage(`Polar array complete: ${count} copies.`);
        } catch (error) { setMessage(error instanceof Error ? error.message : 'Array failed.'); }
      }
      setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null });
      return;
    }
  }, [tool, draftingVerbState, activeLayerId, document, snapped, store]);

  const mergeSelectedWalls = () => {
    if (selectedIds.length !== 2) { setMessage('Select exactly two adjacent walls to merge.'); return; }
    const wall1 = document.walls.find((w) => w.id === selectedIds[0]);
    const wall2 = document.walls.find((w) => w.id === selectedIds[1]);
    if (!wall1 || !wall2) { setMessage('Both selected entities must be walls.'); return; }
    if (!areWallsCollinear(document, wall1, wall2)) { setMessage('Selected walls must be adjacent and collinear to merge.'); return; }
    try { store.getState().mergeWalls(selectedIds[0], selectedIds[1]); select([]); setMessage('Walls merged.'); }
    catch (error) { reportError(error); }
  };

  const mergeDisabledReason = selectedIds.length !== 2
    ? 'Select exactly two walls to merge.'
    : !document.walls.some((w) => w.id === selectedIds[0]) || !document.walls.some((w) => w.id === selectedIds[1])
      ? 'Both selected entities must be walls.'
      : null;

  const activateTool = (nextTool: Tool) => {
    clearRectangleRoomDraft();
    resetDrawingInput();
    if (structuralPlacementRef.current) updateStructuralPlacement({ type: 'cancel' });
    structuralPlacementRef.current = null;
    setStructuralPlacement(null);
    setStructuralParameters(null);
    setStructuralDrag(null);
    setStructuralDialog(null);
    clearRegionPlacement();
    setTool(nextTool);
    if (nextTool === 'item') {
      setFurnitureChoice(null);
      furniturePlacementRef.current = null;
      setFurniturePlacement(null);
      setFurnitureOpen(true);
    } else setFurnitureOpen(false);
    if (nextTool === 'revision-cloud') {
      const placement = createPlacementSession({ mode: 'polygon', owner: { tool: 'revision-cloud', layerId: activeLayerId } });
      revisionCloudPlacementRef.current = placement;
      setRevisionCloudPlacement(placement);
    }
    if (nextTool === 'wiring') {
      const placement = createPlacementSession({ mode: 'polygon', owner: { tool: 'wiring', layerId: activeLayerId }, minPoints: 2, maxPoints: 200 });
      wiringPlacementRef.current = placement;
      setWiringPlacement(placement);
    }
    if (nextTool === 'section-mark') {
      const placement = createPlacementSession({ mode: 'two-point-line', owner: { tool: 'section-mark', layerId: activeLayerId } });
      sectionLinePlacementRef.current = placement;
      setSectionLinePlacement(placement);
    }
    if (nextTool === 'elevation-marker') {
      const placement = createPlacementSession({ mode: 'point-rotation', owner: { tool: 'elevation-marker', layerId: activeLayerId } });
      elevationPlacementRef.current = placement;
      setElevationPlacement(placement);
    }
    if (STRUCTURAL_TOOLS.has(nextTool)) setStructuralDialog(nextTool as StructuralTool);
    setDraft(null); setWallDrag(null); setMeasure(null); setMeasureFixed(false); setCalibrationPoints([]);
    setGuideDraft(null);
    setDraftingVerbState({ kind: null, step: 0, wallIds: [], point1: null, point2: null, value: '', numValue: 0, error: null });
    // Set appropriate message for pro tools
    if (nextTool === 'guide-line') setMessage('Click two points to define a guide line, or click one point and enter a direction.');
    else if (nextTool === 'guide-point') setMessage('Click to place a guide point.');
    else if (nextTool === 'offset') setMessage('Click a wall to offset, then click to set the offset distance and side.');
    else if (nextTool === 'trim') setMessage('Click the wall segment to trim, then click the cutting wall.');
    else if (nextTool === 'extend') setMessage('Click the wall to extend, then click the target wall to extend to.');
    else if (nextTool === 'fillet') setMessage('Click two adjacent walls to fillet (rounded corner), then enter a radius.');
    else if (nextTool === 'chamfer') setMessage('Click two adjacent walls to chamfer (beveled corner), then enter distances.');
    else if (nextTool === 'array') setMessage('Select walls to array, then choose linear or polar, and set parameters.');
    else if (nextTool === 'column') setMessage('Choose the column shape and dimensions before placement.');
    else if (nextTool === 'beam') setMessage('Choose beam dimensions before drawing it.');
    else if (nextTool === 'railing') setMessage('Choose railing properties before drawing it.');
    else if (nextTool === 'revision-cloud') setMessage('Click snapped points to draw a revision cloud. Enter or click the first point closes it after three points.');
    else if (nextTool === 'wiring') setMessage('Click snapped points to draw a wiring polyline. Press Enter to finish after at least two points.');
    else if (nextTool === 'section-mark') setMessage('Click two points to define the section cut line.');
    else if (nextTool === 'elevation-marker') setMessage('Click to place the elevation marker viewpoint.');
    else if (nextTool === 'door' || nextTool === 'window') setMessage(`Click one edge of the ${nextTool} on a wall, then click the other edge to set its width.`);
  };
  const activateRegionTool = (nextTool: RegionTool, targetSlabId: string | null = null) => {
    activateTool(nextTool);
    const owner = { tool: nextTool, layerId: activeLayerId };
    const state: RegionPlacementState = {
      tool: nextTool,
      owner,
      parameters: null,
      targetSlabId,
      session: nextTool === 'slab-opening' ? createPlacementSession({ mode: 'polygon', owner, minPoints: 3, maxPoints: 200 }) : null,
    };
    regionPlacementRef.current = state;
    setRegionPlacement(state);
    setMessage(nextTool === 'slab-opening'
      ? 'Draw a shaft opening inside the selected slab. Enter or click the first point closes it after three points.'
      : `Set ${nextTool === 'site-pad' ? 'site pad' : nextTool} parameters before drawing its boundary.`);
  };
  const selectedSlabForOpening = selectedIds.length === 1 ? document.slabs.find((slab) => slab.id === selectedIds[0]) ?? null : null;
  const slabOpeningDisabledReason = !effectiveProMode
    ? 'Pro mode only'
    : activeLayer.locked
      ? lockedLayerReason
      : !selectedSlabForOpening || selectedSlabForOpening.layerId !== activeLayerId || !isEntityEditable(document, selectedSlabForOpening.id)
        ? 'Select exactly one editable slab on the active layer.'
        : null;
  useCommandRegistrations([
    ['edit.undo', { handler: () => store.getState().undo(), disabledReason: undoCount ? null : 'There is nothing to undo.' }],
    ['edit.redo', { handler: () => store.getState().redo(), disabledReason: redoCount ? null : 'There is nothing to redo.' }],
    ['selection.duplicate', { handler: duplicateSelection, disabledReason: selectionDisabledReason }],
    ['selection.delete', { handler: deleteSelection, disabledReason: selectionDisabledReason }],
    ['selection.nudge.left', { handler: () => nudgeSelection({ x: -.01, y: 0 }), disabledReason: selectionDisabledReason }],
    ['selection.nudge.right', { handler: () => nudgeSelection({ x: .01, y: 0 }), disabledReason: selectionDisabledReason }],
    ['selection.nudge.up', { handler: () => nudgeSelection({ x: 0, y: -.01 }), disabledReason: selectionDisabledReason }],
    ['selection.nudge.down', { handler: () => nudgeSelection({ x: 0, y: .01 }), disabledReason: selectionDisabledReason }],
    ['selection.nudgeLarge.left', { handler: () => nudgeSelection({ x: -.1, y: 0 }), disabledReason: selectionDisabledReason }],
    ['selection.nudgeLarge.right', { handler: () => nudgeSelection({ x: .1, y: 0 }), disabledReason: selectionDisabledReason }],
    ['selection.nudgeLarge.up', { handler: () => nudgeSelection({ x: 0, y: -.1 }), disabledReason: selectionDisabledReason }],
    ['selection.nudgeLarge.down', { handler: () => nudgeSelection({ x: 0, y: .1 }), disabledReason: selectionDisabledReason }],
    ['drawing.cancel', { handler: cancelDrawing }],
    ['drawing.finish', { handler: finishDrawing, disabledReason: tool === 'wall' || tool === 'item' || tool === 'column' || tool === 'elevation-marker' || ((tool === 'beam' || tool === 'railing' || tool === 'stair') && (structuralPlacement?.accepted.length ?? 0) > 0) || (tool === 'revision-cloud' && (revisionCloudPlacement?.accepted.length ?? 0) >= 3) || (tool === 'wiring' && (wiringPlacement?.accepted.length ?? 0) >= 2) || (REGION_TOOLS.has(tool) && (regionPlacement?.session?.accepted.length ?? 0) >= 3) || (tool === 'rectangle-room' && rectangleRoomDraft !== null && (drawingText !== null || cadInputResult.kind !== 'empty')) ? null : 'There is no active placement or numeric drawing input to finish.' }],
    ...TOOL_BUTTONS.filter((entry) => !['tool.revisionCloud', 'tool.wiring', 'tool.column', 'tool.beam', 'tool.railing', 'tool.stair', 'tool.slab', 'tool.slabOpening', 'tool.zone', 'tool.roof', 'tool.sitePad', 'tool.section-mark', 'tool.elevation-marker'].includes(entry.commandId)).map((entry) => [entry.commandId, { handler: () => activateTool(entry.tool), active: tool === entry.tool, disabledReason: activeLayer.locked && LAYER_EDITING_TOOLS.has(entry.tool) ? lockedLayerReason : null }] as const),

    ['tool.stair', { handler: () => activateTool('stair'), active: tool === 'stair', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['project.importReference', { handler: () => setImportOpen(true), disabledReason: lockedLayerReason }],
    ['background.calibrate', { handler: () => { setTool('calibrate'); setCalibrationPoints([]); setMessage('Calibration: click two known points on the image.'); }, disabledReason: !selectedBackground ? 'Select a reference background first.' : !selectedEditable ? 'Unlock the selected background layer before calibrating.' : null }],
    ['view.fit', { handler: () => setCamera(fitCamera(boundsForDocument(document), viewport)) }],
    ['view.zoomIn', { handler: () => setCamera((value) => ({ ...value, zoom: Math.min(800, value.zoom * 1.25) })) }],
    ['view.zoomOut', { handler: () => setCamera((value) => ({ ...value, zoom: Math.max(4, value.zoom / 1.25) })) }],
    ['edit.mergeWalls', { handler: mergeSelectedWalls, disabledReason: mergeDisabledReason }],
    ['selection.alignLeft', { handler: () => alignSelection('x', 'min'), disabledReason: selectionDisabledReason }],
    ['selection.alignRight', { handler: () => alignSelection('x', 'max'), disabledReason: selectionDisabledReason }],
    ['selection.alignTop', { handler: () => alignSelection('y', 'min'), disabledReason: selectionDisabledReason }],
    ['selection.alignBottom', { handler: () => alignSelection('y', 'max'), disabledReason: selectionDisabledReason }],
    ['selection.alignCenter', { handler: () => alignSelection('x', 'center'), disabledReason: selectionDisabledReason }],
    ['selection.alignMiddle', { handler: () => alignSelection('y', 'center'), disabledReason: selectionDisabledReason }],
    ['selection.distributeH', { handler: () => distributeSelection('x'), disabledReason: multiSelectionReason }],
    ['selection.distributeV', { handler: () => distributeSelection('y'), disabledReason: multiSelectionReason }],
    ['selection.mirrorH', { handler: () => mirrorSelection('x'), disabledReason: selectionDisabledReason }],
    ['selection.mirrorV', { handler: () => mirrorSelection('y'), disabledReason: selectionDisabledReason }],
    ['selection.rotate90', { handler: rotateSelection90, disabledReason: selectionDisabledReason }],
    ['layer.add', { handler: addLayer }],
    ['layer.rename', { handler: renameLayer }],
    ['layer.delete', { handler: removeLayer, disabledReason: document.layers.length === 1 ? 'A project must keep at least one layer.' : null }],
    ['tool.section-mark', { handler: () => activateTool('section-mark'), active: tool === 'section-mark', disabledReason: !effectiveProMode ? 'Pro mode only' : null }],
    ['tool.elevation-marker', { handler: () => activateTool('elevation-marker'), active: tool === 'elevation-marker', disabledReason: !effectiveProMode ? 'Pro mode only' : null }],
    ['tool.guideLine', { handler: () => activateTool('guide-line'), active: tool === 'guide-line', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['tool.guidePoint', { handler: () => activateTool('guide-point'), active: tool === 'guide-point', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['tool.revisionCloud', { handler: () => activateTool('revision-cloud'), active: tool === 'revision-cloud', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['tool.wiring', { handler: () => activateTool('wiring'), active: tool === 'wiring', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['tool.column', { handler: () => activateTool('column'), active: tool === 'column', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['tool.beam', { handler: () => activateTool('beam'), active: tool === 'beam', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['tool.railing', { handler: () => activateTool('railing'), active: tool === 'railing', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['tool.slab', { handler: () => activateRegionTool('slab'), active: tool === 'slab', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['tool.slabOpening', { handler: () => selectedSlabForOpening && activateRegionTool('slab-opening', selectedSlabForOpening.id), active: tool === 'slab-opening', disabledReason: slabOpeningDisabledReason }],
    ['tool.zone', { handler: () => activateRegionTool('zone'), active: tool === 'zone', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['tool.roof', { handler: () => activateRegionTool('roof'), active: tool === 'roof', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['tool.sitePad', { handler: () => activateRegionTool('site-pad'), active: tool === 'site-pad', disabledReason: !effectiveProMode ? 'Pro mode only' : null }],
    ['drafting.offset', { handler: () => activateTool('offset'), active: tool === 'offset', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['drafting.trim', { handler: () => activateTool('trim'), active: tool === 'trim', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['drafting.extend', { handler: () => activateTool('extend'), active: tool === 'extend', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['drafting.fillet', { handler: () => activateTool('fillet'), active: tool === 'fillet', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['drafting.chamfer', { handler: () => activateTool('chamfer'), active: tool === 'chamfer', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],
    ['drafting.array', { handler: () => activateTool('array'), active: tool === 'array', disabledReason: !effectiveProMode ? 'Pro mode only' : (activeLayer.locked ? lockedLayerReason : null) }],

  ]);

  const contextMenuItems: ContextMenuItem[] = [];
  if (contextMenu) {
    const kind = entityKind(document, contextMenu.entityId);
    if (kind) {
      contextMenuItems.push({ id: 'delete', label: 'Delete', shortcut: 'Delete' });
      contextMenuItems.push({ id: 'duplicate', label: 'Duplicate', shortcut: '⌘D' });
      if (kind === 'item') {
        const item = document.items.find((i) => i.id === contextMenu.entityId);
        if (item) contextMenuItems.push({ id: 'lock-unlock', label: item.locked ? 'Unlock' : 'Lock' });
      }
      contextMenuItems.push({ id: 'properties', label: 'Properties' });
    }
  }

  const complianceChecks = useMemo(() => {
    if (!effectiveProMode) return [];
    const result = runComplianceChecks(document);
    return result.checks.filter((c): c is ComplianceCheck & { entityId: string } =>
      c.status !== 'pass' && !!c.entityId,
    );
  }, [document, effectiveProMode]);

  return <div className="editor-layout">
    <nav className="tool-rail" data-tour="editor-tools" aria-label="Drawing tools">
      {TOOL_BUTTONS.map((entry) => <RailCommandButton key={entry.tool} commandId={entry.commandId} icon={entry.icon} active={tool === entry.tool} />)}
      <RailCommandButton commandId="project.importReference" icon="⇧" dataTour="editor-import" />
    </nav>
    <section className="plan-stage" data-tour="editor-canvas">
      <div className="view-actions" aria-label="View actions">
        <CommandButton commandId="edit.undo">↶</CommandButton>
        <CommandButton commandId="edit.redo">↷</CommandButton>
        <CommandButton commandId="view.fit">Fit</CommandButton>
        <CommandButton commandId="view.zoomIn">+</CommandButton>
        <CommandButton commandId="view.zoomOut">−</CommandButton>
        <CommandButton commandId="project.save" />
      </div>
      {drawingText !== null && (drawingResolution || tool === 'item' || tool === 'column' || tool === 'elevation-marker') && <div className="drawing-input" data-tool={tool}>
        <label htmlFor="drawing-length-input">{tool === 'rectangle-room' ? 'Rectangle diagonal' : tool === 'item' ? 'Furniture angle' : tool === 'column' ? 'Column angle' : tool === 'elevation-marker' ? 'Elevation direction' : tool === 'revision-cloud' || tool === 'wiring' || REGION_TOOLS.has(tool) ? 'Edge length' : tool === 'beam' ? 'Beam length' : tool === 'railing' ? 'Railing length' : tool === 'stair' ? 'Stair length' : 'Wall length'}</label>
        <input
          ref={drawingInputRef}
          id="drawing-length-input"
          value={drawingText}
          maxLength={MAX_DRAWING_INPUT_LENGTH}
          inputMode="decimal"
          aria-invalid={drawingInputError ? 'true' : undefined}
          aria-describedby={`drawing-input-help drawing-input-status${drawingInputError ? ' drawing-input-error' : ''}`}
          onChange={(event) => {
            setDrawingGestureError(null);
            setDrawingText(event.target.value);
            if (tool === 'item') {
              const angle = parseDrawingAngle(event.target.value);
              if (angle.status === 'valid') updateFurniturePlacement({ type: 'set-rotation', radians: angle.radians });
              else updateFurniturePlacement({ type: 'clear-rotation' });
            } else if (tool === 'column') {
              const angle = parseDrawingAngle(event.target.value);
              if (angle.status === 'valid') updateStructuralPlacement({ type: 'set-rotation', radians: angle.radians });
              else updateStructuralPlacement({ type: 'clear-rotation' });
            } else if (tool === 'elevation-marker') {
              const angle = parseDrawingAngle(event.target.value);
              if (angle.status === 'valid') updateElevationPlacement({ type: 'set-rotation', radians: angle.radians });
              else updateElevationPlacement({ type: 'clear-rotation' });
            }
          }}
          onKeyDown={drawingInputKeyDown}
        />
        <span id="drawing-input-help">{tool === 'item' || tool === 'column' || tool === 'elevation-marker' ? 'Enter an angle from -360° to 360°. Enter places; Escape cancels.' : `Bare values use ${document.settings.displayUnit === 'metric' ? 'metres' : 'feet'}; unit notation overrides this. Enter accepts and Escape cancels.`}</span>
        {drawingInputError && <span id="drawing-input-error" role="alert">{drawingInputError}</span>}
        <span id="drawing-input-status" aria-live="polite">{tool === 'item'
          ? furnitureAngleStatus.status === 'valid' ? `Parsed angle ${furnitureAngleStatus.degrees}°.` : furnitureAngleStatus.status === 'empty' ? 'Enter an angle.' : 'Angle is invalid.'
          : tool === 'column'
            ? structuralAngleStatus.status === 'valid' ? `Parsed angle ${structuralAngleStatus.degrees}°.` : structuralAngleStatus.status === 'empty' ? 'Enter an angle.' : 'Angle is invalid.'
          : tool === 'elevation-marker'
            ? structuralAngleStatus.status === 'valid' ? `Parsed angle ${structuralAngleStatus.degrees}°.` : structuralAngleStatus.status === 'empty' ? 'Enter an angle.' : 'Angle is invalid.'
          : <>{drawingLengthStatus.status === 'valid' ? `Parsed length ${formatLength(drawingLengthStatus.metres, document.settings.displayUnit)}.` : drawingLengthStatus.status === 'empty' ? 'Enter a positive length.' : 'Length is invalid.'} {lockedAngle === null ? 'Angle unlocked.' : `Angle locked at ${formatAngle(lockedAngle)}.`}</>}</span>
      </div>}
      {effectiveProMode && (draft || rectangleRoomDraft || ((tool === 'beam' || tool === 'railing' || tool === 'stair') && (structuralPlacement?.accepted.length ?? 0) > 0) || (revisionCloudPlacement?.accepted.length ?? 0) > 0 || (wiringPlacement?.accepted.length ?? 0) > 0 || (regionPlacement?.session?.accepted.length ?? 0) > 0) && <div className="cad-command-line" role="region" aria-label="CAD command line">
        <span className="cad-command-line__prompt" aria-hidden="true">&gt;</span>
        <input
          ref={cadInputRef}
          id="cad-command-input"
          className="cad-command-line__input"
          value={cadText}
          maxLength={MAX_CAD_INPUT_LENGTH}
          placeholder="@dx,dy  dist&lt;ang  @dist&lt;ang"
          aria-label="CAD command input"
          onChange={(event) => setCadText(event.target.value)}
          onKeyDown={(event) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              event.stopPropagation();
              finishDrawing();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              cancelDrawing();
            }
          }}
        />
        <span className="cad-command-line__status" aria-live="polite">
          {cadInputResult.kind === 'resolved' ? `→ ${formatLength(cadInputResult.actualLength, document.settings.displayUnit)}` : cadInputResult.kind === 'invalid' ? cadInputResult.message : 'Enter @dx,dy (relative), dist<ang (polar), or @dist<ang'}
        </span>
      </div>}
      {useCanvasViewport && <CanvasViewport
        document={document}
        indexes={indexes}
        camera={camera}
        viewport={viewport}
        selectedIds={selectedIds}
        activeLayerId={activeLayerId}
        assetUrls={urls}
        dragDelta={drag ? dragDelta : null}
        draft={null}
        draftLabel={null}
        measure={measure}
        rectangleRoomPreview={null}
        placementPreview={null}
        displayUnit={document.settings.displayUnit}
      />}
      <svg ref={svgRef} className={`plan-svg ${pan || spaceDown ? 'is-panning' : ''}${document.settings.plotPreview ? ' plot-preview' : ''}`} viewBox={viewBox.join(' ')} preserveAspectRatio="none" aria-label="2D floor plan editor" role="application" onPointerDown={svgPointerDown} onPointerMove={svgPointerMove} onPointerUp={svgPointerUp} onPointerCancel={svgPointerCancel} onWheel={onWheel} onContextMenu={onSvgContextMenu} onKeyDown={onSvgKeyDown} onDoubleClick={() => { if (tool === 'wall') { setDraft(null); resetDrawingInput(); setTool('select'); } }}>
        {!useCanvasViewport && <defs>
          {(() => {
            const rot = document.settings.grid.rotation;
            const ox = document.settings.grid.originX;
            const oy = document.settings.grid.originY;
            const pt = rot !== 0 || ox !== 0 || oy !== 0
              ? `translate(${ox},${oy}) rotate(${rot * 180 / Math.PI}) translate(${-ox},${-oy})`
              : undefined;
            return <>
              <pattern id="minorGrid" width={gridMinor} height={gridMinor} patternUnits="userSpaceOnUse" patternTransform={pt}><path d={`M ${gridMinor} 0 L 0 0 0 ${gridMinor}`} fill="none" stroke="#d9d8d2" strokeWidth={0.5 / camera.zoom} /></pattern>
              <pattern id="majorGrid" width={document.settings.grid.spacing} height={document.settings.grid.spacing} patternUnits="userSpaceOnUse" patternTransform={pt}><rect width={document.settings.grid.spacing} height={document.settings.grid.spacing} fill="url(#minorGrid)" /><path d={`M ${document.settings.grid.spacing} 0 L 0 0 0 ${document.settings.grid.spacing}`} fill="none" stroke="#c3c5bd" strokeWidth={0.8 / camera.zoom} /></pattern>
              {effectiveProMode && document.settings.plotPreview && <>
                <pattern id="hatch-diagonal" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <line x1="0" y1="0" x2="0" y2="10" stroke="#999" strokeWidth="0.5"/>
                </pattern>
                <pattern id="hatch-crosshatch" width="10" height="10" patternUnits="userSpaceOnUse">
                  <line x1="0" y1="0" x2="10" y2="10" stroke="#999" strokeWidth="0.5"/>
                  <line x1="10" y1="0" x2="0" y2="10" stroke="#999" strokeWidth="0.5"/>
                </pattern>
                <pattern id="hatch-dots" width="8" height="8" patternUnits="userSpaceOnUse">
                  <circle cx="4" cy="4" r="1" fill="#999"/>
                </pattern>
                <pattern id="hatch-brick" width="16" height="8" patternUnits="userSpaceOnUse">
                  <rect x="0" y="0" width="16" height="4" fill="none" stroke="#999" strokeWidth="0.5"/>
                  <line x1="8" y1="0" x2="8" y2="4" stroke="#999" strokeWidth="0.5"/>
                  <rect x="-8" y="4" width="16" height="4" fill="none" stroke="#999" strokeWidth="0.5"/>
                  <line x1="0" y1="4" x2="0" y2="8" stroke="#999" strokeWidth="0.5"/>
                </pattern>
                <pattern id="hatch-solid" width="4" height="4" patternUnits="userSpaceOnUse">
                  <rect x="0" y="0" width="4" height="4" fill="#ddd"/>
                </pattern>
              </>}
            </>;
          })()}
        </defs>}
        <g>
          {!useCanvasViewport && <rect x={-10000} y={-10000} width={20000} height={20000} fill={document.settings.grid.enabled ? 'url(#majorGrid)' : '#f3f2ed'} />}
          {/* Structural axes overlay */}
          {!useCanvasViewport && document.settings.grid.showAxes && (() => {
            const spacing = document.settings.grid.spacing;
            const ox = document.settings.grid.originX;
            const oy = document.settings.grid.originY;
            const rot = document.settings.grid.rotation;
            const range = 60;
            const colLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
            const lines: React.JSX.Element[] = [];
            const labels: React.JSX.Element[] = [];
            for (let i = -range; i <= range; i++) {
              const x = ox + i * spacing;
              lines.push(<line key={`av${i}`} className="grid-axis-line" x1={x} y1={oy - range * spacing} x2={x} y2={oy + range * spacing} />);
              const numLabel = i === 0 ? '0' : String(i);
              labels.push(<text key={`avn${i}`} className="grid-axis-label" x={x} y={oy - range * spacing - 0.25} textAnchor="middle" fontSize={0.16}>{numLabel}</text>);
            }
            for (let i = -range; i <= range; i++) {
              if (i === 0) continue;
              const y = oy + i * spacing;
              lines.push(<line key={`ah${i}`} className="grid-axis-line" x1={ox - range * spacing} y1={y} x2={ox + range * spacing} y2={y} />);
              const letterIndex = i > 0 ? (i - 1) % 26 : (26 - ((-i - 1) % 26)) % 26;
              const col = colLetters[letterIndex];
              labels.push(<text key={`ahn${i}`} className="grid-axis-label" x={ox - range * spacing - 0.25} y={y + 0.06} textAnchor="end" fontSize={0.16}>{col}</text>);
            }
            const g = <g key="axis-group" className="grid-axes" pointerEvents="none" aria-hidden="true"
              transform={rot !== 0 ? `rotate(${rot * 180 / Math.PI} ${ox} ${oy})` : undefined}>
              {lines}{labels}
              <circle cx={ox} cy={oy} r={0.12} className="grid-origin" />
            </g>;
            return g;
          })()}
          {document.settings.site.flatPads.map((pad) => {
            const path = polygonPath([pad.vertices]);
            const selectionKey = sitePadSelectionKey(pad.id);
            const isSelected = selectedIds.includes(selectionKey);
            const valid = validateSimpleNonzeroRing(pad.vertices).valid;
            return useCanvasViewport
              ? <path key={pad.id} data-eid={selectionKey} data-pad-id={pad.id} className="entity-hit region-hit site-pad-hit" d={path} fill="transparent" pointerEvents="all" onPointerDown={(event) => entityPointerDown(selectionKey, event)} />
              : <path key={pad.id} data-eid={selectionKey} data-pad-id={pad.id} className={`site-pad-region ${isSelected ? 'is-selected' : ''}`} d={path} fill={valid ? (isSelected ? 'rgba(193,94,62,0.25)' : 'rgba(157,174,139,0.35)') : 'none'} stroke={isSelected ? '#c15e3e' : '#718066'} strokeWidth={1 / camera.zoom} pointerEvents="all" onPointerDown={(event) => entityPointerDown(selectionKey, event)} />;
          })}
          {document.layers.filter((layer) => layer.visible).map((layer) => <g key={layer.id} opacity={layer.id === activeLayerId ? 1 : 0.25} pointerEvents={layer.id === activeLayerId && !layer.locked ? 'auto' : 'none'}>
            {!useCanvasViewport && document.backgrounds.filter((background) => background.layerId === layer.id).map((background) => {
              const url = urls.get(background.assetId); const selectedBackgroundNow = selectedIds.includes(background.id); const dragging = drag?.ids.includes(background.id);
              return url && <image key={background.id} data-eid={background.id} href={url} width={background.pixelWidth} height={background.pixelHeight} opacity={background.opacity} className={selectedBackgroundNow ? 'is-selected' : ''} transform={`translate(${background.transform.x + (dragging ? dragDelta.x : 0)} ${background.transform.y + (dragging ? dragDelta.y : 0)}) rotate(${background.transform.rotation * 180 / Math.PI}) scale(${background.metresPerPixel * background.transform.scaleX} ${background.metresPerPixel * background.transform.scaleY})`} onPointerDown={(event) => entityPointerDown(background.id, event)} />;
            })}
            {document.zones.filter((zone) => zone.geometry?.layerId === layer.id).map((zone) => {
              const path = polygonPath([zone.geometry!.vertices]);
              const isSelected = selectedIds.includes(zone.id);
              return useCanvasViewport
                ? <path key={zone.id} data-eid={zone.id} className="entity-hit region-hit zone-hit" d={path} fill="transparent" onPointerDown={(event) => entityPointerDown(zone.id, event)} />
                : <path key={zone.id} data-eid={zone.id} className={`zone-region ${isSelected ? 'is-selected' : ''}`} d={path} fill={isSelected ? 'rgba(193,94,62,0.25)' : `${zone.color}33`} stroke={isSelected ? '#c15e3e' : zone.color} strokeWidth={1 / camera.zoom} onPointerDown={(event) => entityPointerDown(zone.id, event)} />;
            })}
            {!useCanvasViewport && document.rooms.filter((room) => room.layerId === layer.id).map((room) => {
              const geometry = roomGeometries.get(room.id);
              if (!geometry) return null;
              const fillColor = room.fill ?? 'rgba(80, 112, 100, 0.06)';
              return <polygon key={room.id} data-eid={room.id} className={`room-fill ${selectedIds.includes(room.id) ? 'is-selected' : ''}`} points={geometry.points.map((p) => `${p.x},${p.y}`).join(' ')} fill={fillColor} stroke={selectedIds.includes(room.id) ? '#c15e3e' : 'none'} strokeWidth={selectedIds.includes(room.id) ? 2 / camera.zoom : 0} onPointerDown={(event) => entityPointerDown(room.id, event)} />;
            })}
            {!useCanvasViewport && (wallJoinsByLayer.get(layer.id) ?? []).map((patch, index) => {
              const joined = patch.wallIds.map((id) => indexes.wallsById.get(id));
              const color = wallJoinColor({
                selected: patch.wallIds.every((id) => selectedIds.includes(id)),
                phase: joined[0]?.phase === joined[1]?.phase ? joined[0]?.phase : undefined,
                plotPreview: document.settings.plotPreview,
              });
              return <polygon key={`${patch.vertexId}-${index}`} className="wall-join" style={{ fill: color, stroke: color }} points={patch.points.map((p) => `${p.x},${p.y}`).join(' ')} />;
            })}
            {document.walls.filter((wall) => wall.layerId === layer.id && isPhaseVisible(wall.phase, document.settings.phaseFilter)).map((wall) => {
              const start = indexes.verticesById.get(wall.startVertexId); const end = indexes.verticesById.get(wall.endVertexId); if (!start || !end) return null;
              const openings = indexes.openingsByWallId.get(wall.id) ?? []; const isSelected = selectedIds.includes(wall.id);
              const wallIsCurved = isCurvedWall(wall);
              const wallType = wall.typeId ? document.wallTypes.find((wt) => wt.id === wall.typeId) : null;
              const hatchLayer = wallType && effectiveProMode && document.settings.plotPreview && wallType.layers.length > 0
                ? (wallType.layers.length > 1 ? wallType.layers[1] : wallType.layers[0]) : null;
              const hatchPattern = hatchLayer ? hatchLayer.hatchPattern : 'none';
              return <g key={wall.id} data-eid={wall.id} className={`${isSelected ? 'is-selected' : ''}${wall.phase && wall.phase !== 'existing' ? ` phase-${wall.phase}` : ''}`}>
                {!useCanvasViewport && wallPlanSegments(wall, start, end, openings).map((segment, index) => {
                  const hatchPoly = hatchPattern !== 'none' ? (() => {
                    const dx = segment.end.x - segment.start.x;
                    const dy = segment.end.y - segment.start.y;
                    const len = Math.hypot(dx, dy);
                    if (len < 1e-9) return null;
                    const ndx = dx / len;
                    const ndy = dy / len;
                    const px = -ndy * wall.thickness / 2;
                    const py = ndx * wall.thickness / 2;
                    const sx = segment.start.x;
                    const sy = segment.start.y;
                    const ex = segment.end.x;
                    const ey = segment.end.y;
                    return <polygon key={`hatch-${index}`} points={`${sx + px},${sy + py} ${sx - px},${sy - py} ${ex - px},${ey - py} ${ex + px},${ey + py}`} fill={`url(#hatch-${hatchPattern})`} />;
                  })() : null;
                  return <g key={index}>
                    {hatchPoly}
                    <line className="wall-line" x1={segment.start.x} y1={segment.start.y} x2={segment.end.x} y2={segment.end.y} strokeWidth={wall.thickness} />
                  </g>;
                })}
                {wallIsCurved
                  ? <path className="entity-hit" d={wallPlanSegments(wall, start, end, []).map((s) => `M ${s.start.x} ${s.start.y} L ${s.end.x} ${s.end.y}`).join(' ')} fill="none" onPointerDown={(event) => { if (tool === 'door' || tool === 'window') { event.stopPropagation(); openingPointerDown(wall, worldPoint(event.clientX, event.clientY), tool); } else entityPointerDown(wall.id, event); }} />
                  : <line className="entity-hit" x1={start.x} y1={start.y} x2={end.x} y2={end.y} onPointerDown={(event) => { if (tool === 'door' || tool === 'window') { event.stopPropagation(); openingPointerDown(wall, worldPoint(event.clientX, event.clientY), tool); } else entityPointerDown(wall.id, event); }} />}
                {isSelected && <><circle className="entity-handle" cx={start.x} cy={start.y} r={6 / camera.zoom} onPointerDown={(event) => vertexPointerDown(wall.startVertexId, wall.id, event)} /><circle className="entity-handle" cx={end.x} cy={end.y} r={6 / camera.zoom} onPointerDown={(event) => vertexPointerDown(wall.endVertexId, wall.id, event)} /></>}
                {!useCanvasViewport && openings.map((opening) => <OpeningSymbol key={opening.id} opening={opening} wall={wall} start={start} end={end} selected={selectedIds.includes(opening.id)} onPointerDown={(event) => entityPointerDown(opening.id, event)} />)}
                {useCanvasViewport && openings.map((opening) => { const begin = pointAtWallOffset(start, end, opening.offset, wall); const finish = pointAtWallOffset(start, end, opening.offset + opening.width, wall); return <line key={opening.id} data-eid={opening.id} className="entity-hit" x1={begin.x} y1={begin.y} x2={finish.x} y2={finish.y} onPointerDown={(event) => entityPointerDown(opening.id, event)} />; })}
              </g>;
            })}
            {!useCanvasViewport && document.items.filter((item) => item.layerId === layer.id && isPhaseVisible(item.phase, document.settings.phaseFilter)).map((item) => { const dragging = drag?.ids.includes(item.id); return <g key={item.id} data-eid={item.id} transform={`translate(${item.transform.x + (dragging ? dragDelta.x : 0)} ${item.transform.y + (dragging ? dragDelta.y : 0)}) rotate(${item.transform.rotation * 180 / Math.PI})`} className={`plan-item ${selectedIds.includes(item.id) ? 'is-selected' : ''}${item.phase && item.phase !== 'existing' ? ` phase-${item.phase}` : ''}`} onPointerDown={(event) => entityPointerDown(item.id, event)}><FurnitureSymbol item={item} /></g>; })}
            {useCanvasViewport && document.items.filter((item) => item.layerId === layer.id).map((item) => { const dragging = drag?.ids.includes(item.id); const cx = item.transform.x + (dragging ? dragDelta.x : 0); const cy = item.transform.y + (dragging ? dragDelta.y : 0); return <rect key={item.id} data-eid={item.id} className="entity-hit" x={cx - item.width / 2} y={cy - item.depth / 2} width={item.width} height={item.depth} transform={`rotate(${item.transform.rotation * 180 / Math.PI} ${cx} ${cy})`} onPointerDown={(event) => entityPointerDown(item.id, event)} />; })}
            {!useCanvasViewport && document.labels.filter((label) => label.layerId === layer.id).map((label) => { const dragging = drag?.ids.includes(label.id); return <text key={label.id} data-eid={label.id} className={`plan-label ${selectedIds.includes(label.id) ? 'is-selected' : ''}`} x={label.position.x + (dragging ? dragDelta.x : 0)} y={label.position.y + (dragging ? dragDelta.y : 0)} fontSize={label.fontSize} transform={`rotate(${label.rotation * 180 / Math.PI} ${label.position.x} ${label.position.y})`} onPointerDown={(event) => entityPointerDown(label.id, event)}>{label.text}</text>; })}
            {useCanvasViewport && document.labels.filter((label) => label.layerId === layer.id).map((label) => { const dragging = drag?.ids.includes(label.id); const x = label.position.x + (dragging ? dragDelta.x : 0); const y = label.position.y + (dragging ? dragDelta.y : 0); return <rect key={label.id} data-eid={label.id} className="entity-hit" x={x - 0.5} y={y - label.fontSize} width={1} height={label.fontSize * 1.2} onPointerDown={(event) => entityPointerDown(label.id, event)} />; })}
            {!useCanvasViewport && document.rooms.filter((room) => room.layerId === layer.id).map((room) => {
              const geometry = roomGeometries.get(room.id);
              if (!geometry) return null;
              const labelPos = room.labelPosition ?? roomCentroid(geometry.points);
              const selectedId = selectedIds.includes(room.id);
              return <text key={`room-label-${room.id}`} data-eid={room.id} className={`room-label ${selectedId ? 'is-selected' : ''}`} x={labelPos.x} y={labelPos.y} fontSize={16 / camera.zoom} textAnchor="middle" dominantBaseline="middle" onPointerDown={(event) => entityPointerDown(room.id, event)}>{room.name} — {formatArea(geometry.area, document.settings.displayUnit)}</text>;
            })}
            {useCanvasViewport && document.rooms.filter((room) => room.layerId === layer.id).map((room) => {
              const geometry = roomGeometries.get(room.id);
              if (!geometry) return null;
              const labelPos = room.labelPosition ?? roomCentroid(geometry.points);
              return <rect key={room.id} data-eid={room.id} className="entity-hit" x={labelPos.x - 2} y={labelPos.y - 0.5} width={4} height={1} onPointerDown={(event) => entityPointerDown(room.id, event)} />;
            })}
            {!useCanvasViewport && document.dimensions.filter((dimension) => dimension.layerId === layer.id).map((dimension) => <g key={dimension.id} data-eid={dimension.id} className={`dimension ${selectedIds.includes(dimension.id) ? 'is-selected' : ''}`} onPointerDown={(event) => entityPointerDown(dimension.id, event)}><line x1={dimension.start.x} y1={dimension.start.y} x2={dimension.end.x} y2={dimension.end.y} /><circle cx={dimension.start.x} cy={dimension.start.y} r={2.5 / camera.zoom} /><circle cx={dimension.end.x} cy={dimension.end.y} r={2.5 / camera.zoom} /><text x={(dimension.start.x + dimension.end.x) / 2} y={(dimension.start.y + dimension.end.y) / 2 - 8 / camera.zoom} fontSize={12 / camera.zoom}>{dimension.labelOverride ?? formatLength(distance(dimension.start, dimension.end), document.settings.displayUnit)}</text></g>)}
            {useCanvasViewport && document.dimensions.filter((dimension) => dimension.layerId === layer.id).map((dimension) => { const minX = Math.min(dimension.start.x, dimension.end.x); const minY = Math.min(dimension.start.y, dimension.end.y); const w = Math.abs(dimension.end.x - dimension.start.x); const h = Math.abs(dimension.end.y - dimension.start.y); return <rect key={dimension.id} data-eid={dimension.id} className="entity-hit" x={minX - 0.2} y={minY - 0.2} width={Math.max(0.4, w)} height={Math.max(0.4, h)} onPointerDown={(event) => entityPointerDown(dimension.id, event)} />; })}
            {!useCanvasViewport && document.leaders.filter((leader) => leader.layerId === layer.id).map((leader) => {
              const isLdrSelected = selectedIds.includes(leader.id);
              return <g key={leader.id} data-eid={leader.id} className={`leader ${isLdrSelected ? 'is-selected' : ''}`} onPointerDown={(event) => entityPointerDown(leader.id, event)}>
                <polyline className="leader-line" points={leader.points.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" />
                {leader.text && leader.textPosition && <text className="leader-text" x={leader.textPosition.x} y={leader.textPosition.y} transform={`rotate(${leader.textRotation * 180 / Math.PI} ${leader.textPosition.x} ${leader.textPosition.y})`}>{leader.text}</text>}
              </g>;
            })}
            {!useCanvasViewport && document.markers.filter((marker) => marker.layerId === layer.id).map((marker) => {
              const isMkrSelected = selectedIds.includes(marker.id);
              const markerSize = (marker.kind === 'north-arrow' ? marker.size : 0.3);
              const s = markerSize;
              let inner = null;
              if (marker.kind === 'north-arrow') {
                inner = <g transform={`rotate(${marker.rotation * 180 / Math.PI})`}>
                  <polygon points={`0,${s} ${s * 0.4},${-s} 0,${-s * 0.6} ${-s * 0.4},${-s}`} fill="#314a40" stroke="none" />
                  <text x={0} y={(-s - 0.04) / camera.zoom} textAnchor="middle" fontSize={0.12}>N</text>
                </g>;
              } else if (marker.kind === 'scale-bar') {
                inner = <g transform={`rotate(${marker.rotation * 180 / Math.PI})`}>
                  <line x1={0} y1={0} x2={marker.length} y2={0} stroke="#314a40" strokeWidth={0.02} />
                  {Array.from({ length: marker.segments + 1 }, (_, i) => {
                    const x = (i / marker.segments) * marker.length;
                    const h = (i === 0 || i === marker.segments) ? 0.08 : 0.06;
                    return <line key={i} x1={x} y1={0} x2={x} y2={h} stroke="#314a40" strokeWidth={0.02} />;
                  })}
                  {Array.from({ length: marker.segments }, (_, i) => {
                    const segLen = marker.length / marker.segments;
                    const sx = i * segLen;
                    const fill = i % 2 === 0 ? '#314a40' : '#fffdf8';
                    return <rect key={i} x={sx} y={0} width={segLen} height={0.04} fill={fill} stroke="none" />;
                  })}
                  <text x={marker.length / 2} y={0.14} textAnchor="middle" fontSize={0.12} fill="#314a40">{`${marker.length} m`}</text>
                </g>;
              } else if (marker.kind === 'section-mark') {
                const label = marker.label ?? marker.sectionId;
                const ss = 0.15;
                inner = <g transform={`rotate(${marker.rotation * 180 / Math.PI})`}>
                  <line x1={0} y1={-ss} x2={0} y2={ss} stroke="#314a40" strokeWidth={0.03} />
                  <line x1={0} y1={-ss} x2={ss * 0.6} y2={-ss} stroke="#314a40" strokeWidth={0.02} />
                  <line x1={0} y1={ss} x2={ss * 0.6} y2={ss} stroke="#314a40" strokeWidth={0.02} />
                  <text x={ss * 0.7} y={-ss + 0.05} fontSize={0.12} fill="#314a40">{label}</text>
                  <text x={ss * 0.7} y={ss + 0.05} fontSize={0.1} fill="#314a40">A</text>
                </g>;
              } else if (marker.kind === 'elevation-marker') {
                const label = marker.label ?? `${marker.elevation.toFixed(2)} m`;
                const ss = 0.15;
                inner = <g transform={`rotate(${marker.rotation * 180 / Math.PI})`}>
                  <circle cx={0} cy={0} r={ss} fill="none" stroke="#314a40" strokeWidth={0.02} />
                  <line x1={0} y1={-ss} x2={0} y2={ss} stroke="#314a40" strokeWidth={0.02} />
                  <text x={ss + 0.04} y={0.04} fontSize={0.12} fill="#314a40">{label}</text>
                </g>;
              }
              return <g key={marker.id} data-eid={marker.id} className={`marker ${isMkrSelected ? 'is-selected' : ''}`} onPointerDown={(event) => entityPointerDown(marker.id, event)} transform={`translate(${marker.position.x} ${marker.position.y})`}>
                {inner}
              </g>;
            })}
            {!useCanvasViewport && document.revisionClouds.filter((cloud) => cloud.layerId === layer.id).map((cloud) => {
              const isCloudSelected = selectedIds.includes(cloud.id);
              const r = cloud.arcRadius;
              let d = '';
              const verts = cloud.vertices;
              for (let i = 0; i < verts.length; i++) {
                const p = verts[i];
                const pNext = verts[(i + 1) % verts.length];
                const midX = (p.x + pNext.x) / 2;
                const midY = (p.y + pNext.y) / 2;
                const dx = pNext.x - p.x;
                const dy = pNext.y - p.y;
                const len = Math.hypot(dx, dy);
                if (len < 0.001) continue;
                const nx = -dy / len;
                const ny = dx / len;
                d += `${i === 0 ? 'M' : ''} ${p.x} ${p.y} Q ${midX + nx * r} ${midY + ny * r} ${pNext.x} ${pNext.y}`;
              }
              return <g key={cloud.id} data-eid={cloud.id} className={`revision-cloud ${isCloudSelected ? 'is-selected' : ''}`} onPointerDown={(event) => entityPointerDown(cloud.id, event)}>
                {d && <path className="revision-cloud__path" d={d} fill="none" stroke="#c0392b" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
                {cloud.revision && <text x={verts.reduce((s, v) => s + v.x, 0) / verts.length} y={verts.reduce((s, v) => s + v.y, 0) / verts.length} textAnchor="middle" fontSize={0.12}>{cloud.revision}</text>}
              </g>;
            })}
            {useCanvasViewport && document.leaders.filter((leader) => leader.layerId === layer.id).map((leader) => {
              const minX = Math.min(...leader.points.map((p) => p.x));
              const minY = Math.min(...leader.points.map((p) => p.y));
              const maxX = Math.max(...leader.points.map((p) => p.x));
              const maxY = Math.max(...leader.points.map((p) => p.y));
              return <rect key={leader.id} data-eid={leader.id} className="entity-hit" x={minX - 0.1} y={minY - 0.1} width={Math.max(0.2, maxX - minX)} height={Math.max(0.2, maxY - minY)} onPointerDown={(event) => entityPointerDown(leader.id, event)} />;
            })}
            {useCanvasViewport && document.markers.filter((marker) => marker.layerId === layer.id).map((marker) => (
              <circle key={marker.id} data-eid={marker.id} className="entity-hit" cx={marker.position.x} cy={marker.position.y} r={0.3} onPointerDown={(event) => entityPointerDown(marker.id, event)} />
            ))}
            {useCanvasViewport && document.revisionClouds.filter((cloud) => cloud.layerId === layer.id).map((cloud) => {
              const minX = Math.min(...cloud.vertices.map((v) => v.x));
              const minY = Math.min(...cloud.vertices.map((v) => v.y));
              const maxX = Math.max(...cloud.vertices.map((v) => v.x));
              const maxY = Math.max(...cloud.vertices.map((v) => v.y));
              return <rect key={cloud.id} data-eid={cloud.id} className="entity-hit" x={minX - 0.2} y={minY - 0.2} width={Math.max(0.4, maxX - minX)} height={Math.max(0.4, maxY - minY)} onPointerDown={(event) => entityPointerDown(cloud.id, event)} />;
            })}
            {useCanvasViewport && document.guideLines.filter((gl) => gl.layerId === layer.id).map((gl) => {
              const viewSize = 10000;
              return <line key={gl.id} data-eid={gl.id} className="entity-hit" x1={gl.x - gl.dx * viewSize} y1={gl.y - gl.dy * viewSize} x2={gl.x + gl.dx * viewSize} y2={gl.y + gl.dy * viewSize} onPointerDown={(event) => entityPointerDown(gl.id, event)} />;
            })}
            {useCanvasViewport && document.guidePoints.filter((gp) => gp.layerId === layer.id).map((gp) => (
              <rect key={gp.id} data-eid={gp.id} className="entity-hit" x={gp.x - 0.5} y={gp.y - 0.5} width={1} height={1} onPointerDown={(event) => entityPointerDown(gp.id, event)} />
            ))}
            {/* Columns */}
            {!useCanvasViewport && document.columns.filter((col) => col.layerId === layer.id).map((col) => {
              const isSelected = selectedIds.includes(col.id);
              const colEl = col.shape === 'rectangular'
                ? <rect key={col.id} x={col.x - col.width / 2} y={col.y - col.depth / 2} width={col.width} height={col.depth} transform={`rotate(${col.rotation * 180 / Math.PI} ${col.x} ${col.y})`} fill={isSelected ? '#c15e3e' : '#b8c4bc'} stroke={isSelected ? '#c15e3e' : '#6b7d73'} strokeWidth={1 / camera.zoom} rx={0.02} />
                : <circle key={col.id} cx={col.x} cy={col.y} r={col.radius} fill={isSelected ? '#c15e3e' : '#b8c4bc'} stroke={isSelected ? '#c15e3e' : '#6b7d73'} strokeWidth={1 / camera.zoom} />;
              return <g key={col.id} data-eid={col.id} className={isSelected ? 'is-selected' : ''} onPointerDown={(event) => entityPointerDown(col.id, event)}>
                {colEl}
                {isSelected && <circle className="entity-handle" cx={col.x} cy={col.y} r={6 / camera.zoom} />}
              </g>;
            })}
            {useCanvasViewport && document.columns.filter((col) => col.layerId === layer.id).map((col) => {
              const w = col.shape === 'rectangular' ? col.width : col.radius * 2;
              const d = col.shape === 'rectangular' ? col.depth : col.radius * 2;
              const transform = col.shape === 'rectangular' ? `rotate(${col.rotation * 180 / Math.PI} ${col.x} ${col.y})` : undefined;
              return <rect key={col.id} data-eid={col.id} className="entity-hit" x={col.x - w / 2} y={col.y - d / 2} width={w} height={d} transform={transform} fill="transparent" onPointerDown={(event) => entityPointerDown(col.id, event)} />;
            })}
            {/* Beams (overhead symbology: dashed line) */}
            {!useCanvasViewport && document.beams.filter((beam) => beam.layerId === layer.id).map((beam) => {
              const isSelected = selectedIds.includes(beam.id);
              return <g key={beam.id} data-eid={beam.id} className={isSelected ? 'is-selected' : ''} onPointerDown={(event) => entityPointerDown(beam.id, event)}>
                <line className="entity-hit" x1={beam.startX} y1={beam.startY} x2={beam.endX} y2={beam.endY} />
                <line className="beam-line" x1={beam.startX} y1={beam.startY} x2={beam.endX} y2={beam.endY} strokeWidth={beam.width} />
                <line className="beam-overhead" x1={beam.startX} y1={beam.startY} x2={beam.endX} y2={beam.endY} strokeWidth={beam.width * 0.3} strokeDasharray={`${0.1 / camera.zoom} ${0.1 / camera.zoom}`} />
                {isSelected && <>
                  <circle className="entity-handle" cx={beam.startX} cy={beam.startY} r={6 / camera.zoom} onPointerDown={(event) => entityPointerDown(beam.id, event)} />
                  <circle className="entity-handle" cx={beam.endX} cy={beam.endY} r={6 / camera.zoom} onPointerDown={(event) => entityPointerDown(beam.id, event)} />
                </>}
              </g>;
            })}
            {useCanvasViewport && document.beams.filter((beam) => beam.layerId === layer.id).map((beam) => (
              <line key={beam.id} data-eid={beam.id} className="entity-hit" x1={beam.startX} y1={beam.startY} x2={beam.endX} y2={beam.endY} onPointerDown={(event) => entityPointerDown(beam.id, event)} />
            ))}
            {/* Wiring polylines */}
            {!useCanvasViewport && document.wiringPolylines.filter((polyline) => polyline.layerId === layer.id).map((polyline) => {
              const isSelected = selectedIds.includes(polyline.id);
              const d = polyline.points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
              return <g key={polyline.id} data-eid={polyline.id} className={isSelected ? 'is-selected' : ''} onPointerDown={(event) => entityPointerDown(polyline.id, event)}>
                <path className="wiring-polyline" d={d} fill="none" />
                {isSelected && polyline.points.map((p, i) => (
                  <circle key={i} className="entity-handle" cx={p.x} cy={p.y} r={4 / camera.zoom} />
                ))}
              </g>;
            })}
            {useCanvasViewport && document.wiringPolylines.filter((polyline) => polyline.layerId === layer.id).map((polyline) => {
              if (polyline.points.length < 2) return null;
              const minX = Math.min(...polyline.points.map(p => p.x));
              const minY = Math.min(...polyline.points.map(p => p.y));
              const maxX = Math.max(...polyline.points.map(p => p.x));
              const maxY = Math.max(...polyline.points.map(p => p.y));
              return <rect key={polyline.id} data-eid={polyline.id} className="entity-hit" x={minX - 0.1} y={minY - 0.1} width={Math.max(0.2, maxX - minX + 0.2)} height={Math.max(0.2, maxY - minY + 0.2)} onPointerDown={(event) => entityPointerDown(polyline.id, event)} />;
            })}
            {/* Slabs */}
            {!useCanvasViewport && document.slabs.filter((slab) => slab.layerId === layer.id).map((slab) => {
              const isSelected = selectedIds.includes(slab.id);
              const path = polygonPath([slab.vertices, ...slab.openings]);
              return <g key={slab.id} data-eid={slab.id} className={isSelected ? 'is-selected' : ''} onPointerDown={(event) => entityPointerDown(slab.id, event)}>
                <path className="slab-region" d={path} fill={isSelected ? 'rgba(193,94,62,0.3)' : 'rgba(200,200,200,0.5)'} fillRule="evenodd" stroke={isSelected ? '#c15e3e' : '#999'} strokeWidth={1 / camera.zoom} />
              </g>;
            })}
            {useCanvasViewport && document.slabs.filter((slab) => slab.layerId === layer.id).map((slab) => {
              if (slab.vertices.length < 3) return null;
              return <path key={slab.id} data-eid={slab.id} className="entity-hit region-hit slab-hit" d={polygonPath([slab.vertices, ...slab.openings])} fill="transparent" fillRule="evenodd" onPointerDown={(event) => entityPointerDown(slab.id, event)} />;
            })}
            {/* Stairs */}
            {!useCanvasViewport && document.stairs.filter((stair) => stair.layerId === layer.id).map((stair) => {
              const isSelected = selectedIds.includes(stair.id);
              const dx = stair.endX - stair.startX;
              const dy = stair.endY - stair.startY;
              const len = Math.hypot(dx, dy);
              const nx = -dy / len;
              const ny = dx / len;
              const hw = stair.width / 2;
              return <g key={stair.id} data-eid={stair.id} className={isSelected ? 'is-selected' : ''} onPointerDown={(event) => entityPointerDown(stair.id, event)}>
                <polygon points={`${stair.startX + nx * hw},${stair.startY + ny * hw} ${stair.startX - nx * hw},${stair.startY - ny * hw} ${stair.endX - nx * hw},${stair.endY - ny * hw} ${stair.endX + nx * hw},${stair.endY + ny * hw}`} fill={isSelected ? 'rgba(193,94,62,0.25)' : '#e8e0d0'} stroke={isSelected ? '#c15e3e' : '#8a7a60'} strokeWidth={1 / camera.zoom} />
                {/* Tread lines */}
                {Array.from({ length: Math.min(stair.numRisers, 20) }, (_, i) => {
                  const t = (i + 1) / Math.min(stair.numRisers, 20);
                  const tx = stair.startX + dx * t;
                  const ty = stair.startY + dy * t;
                  return <line key={i} x1={tx - nx * hw * 0.9} y1={ty - ny * hw * 0.9} x2={tx + nx * hw * 0.9} y2={ty + ny * hw * 0.9} stroke="#8a7a60" strokeWidth={0.5 / camera.zoom} />;
                })}
                {/* Up arrow */}
                <line className="stair-arrow" x1={(stair.startX + stair.endX) / 2} y1={(stair.startY + stair.endY) / 2} x2={(stair.startX + stair.endX) / 2 + dx * 0.15} y2={(stair.startY + stair.endY) / 2 + dy * 0.15} stroke="#8a7a60" strokeWidth={1.5 / camera.zoom} markerEnd={isSelected ? 'none' : 'url(#arrowhead)'} />
              </g>;
            })}
            {useCanvasViewport && document.stairs.filter((stair) => stair.layerId === layer.id).map((stair) => {
              const minX = Math.min(stair.startX, stair.endX) - stair.width;
              const minY = Math.min(stair.startY, stair.endY) - stair.width;
              const maxX = Math.max(stair.startX, stair.endX) + stair.width;
              const maxY = Math.max(stair.startY, stair.endY) + stair.width;
              return <rect key={stair.id} data-eid={stair.id} className="entity-hit" x={minX} y={minY} width={maxX - minX} height={maxY - minY} onPointerDown={(event) => entityPointerDown(stair.id, event)} />;
            })}
            {/* Railings */}
            {!useCanvasViewport && document.railings.filter((railing) => railing.layerId === layer.id).map((railing) => {
              const isSelected = selectedIds.includes(railing.id);
              const d = railing.vertices.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
              return <g key={railing.id} data-eid={railing.id} className={isSelected ? 'is-selected' : ''} onPointerDown={(event) => entityPointerDown(railing.id, event)}>
                <path className="railing-line" d={d} fill="none" />
                {isSelected && railing.vertices.map((p, i) => (
                  <circle key={i} className="entity-handle" cx={p.x} cy={p.y} r={4 / camera.zoom} />
                ))}
              </g>;
            })}
            {useCanvasViewport && document.railings.filter((railing) => railing.layerId === layer.id).map((railing) => {
              if (railing.vertices.length < 2) return null;
              const points = railing.vertices.map((point) => `${point.x},${point.y}`).join(' ');
              return <polyline key={railing.id} data-eid={railing.id} className="entity-hit" points={points} fill="none" onPointerDown={(event) => entityPointerDown(railing.id, event)} />;
            })}
            {/* Roofs */}
            {!useCanvasViewport && document.roofs.filter((roof) => roof.layerId === layer.id).map((roof) => {
              const isSelected = selectedIds.includes(roof.id);
              const pts = roof.vertices.map(p => `${p.x},${p.y}`).join(' ');
              // Slope arrow direction
              const cx = roof.vertices.reduce((s, p) => s + p.x, 0) / roof.vertices.length;
              const cy = roof.vertices.reduce((s, p) => s + p.y, 0) / roof.vertices.length;
              const arrowLen = 0.5;
              const adx = Math.cos(roof.ridgeDirection) * arrowLen;
              const ady = Math.sin(roof.ridgeDirection) * arrowLen;
              return <g key={roof.id} data-eid={roof.id} className={isSelected ? 'is-selected' : ''} onPointerDown={(event) => entityPointerDown(roof.id, event)}>
                <polygon points={pts} fill={isSelected ? 'rgba(193,94,62,0.25)' : 'rgba(200,200,200,0.35)'} stroke={isSelected ? '#c15e3e' : '#888'} strokeWidth={1 / camera.zoom} strokeDasharray={roof.roofType === 'flat' ? 'none' : `${0.1 / camera.zoom} ${0.05 / camera.zoom}`} />
                {roof.roofType !== 'flat' && <><line x1={cx - adx} y1={cy - ady} x2={cx + adx} y2={cy + ady} stroke="#666" strokeWidth={1.5 / camera.zoom} markerEnd={isSelected ? 'none' : 'url(#arrowhead)'} />
                  <text x={cx + adx + 0.1} y={cy + ady} fill="#666" fontSize={0.2 / camera.zoom} textAnchor="start">{roof.pitch}°</text></>}
              </g>;
            })}
            {useCanvasViewport && document.roofs.filter((roof) => roof.layerId === layer.id).map((roof) => {
              if (roof.vertices.length < 3) return null;
              return <path key={roof.id} data-eid={roof.id} className="entity-hit region-hit roof-hit" d={polygonPath([roof.vertices])} fill="transparent" onPointerDown={(event) => entityPointerDown(roof.id, event)} />;
            })}
          </g>)}
          {/* Guide lines */}
          {!useCanvasViewport && document.guideLines.filter((gl) => gl.layerId === activeLayerId).map((gl) => {
            const viewSize = 10000;
            const startX = gl.x - gl.dx * viewSize;
            const startY = gl.y - gl.dy * viewSize;
            const endX = gl.x + gl.dx * viewSize;
            const endY = gl.y + gl.dy * viewSize;
            return <line key={gl.id} data-eid={gl.id} className={`guide-line ${selectedIds.includes(gl.id) ? 'is-selected' : ''} ${gl.locked ? 'is-locked' : ''}`} x1={startX} y1={startY} x2={endX} y2={endY} onPointerDown={(event) => entityPointerDown(gl.id, event)} />;
          })}
          {/* Guide points */}
          {!useCanvasViewport && document.guidePoints.filter((gp) => gp.layerId === activeLayerId).map((gp) => (
            <g key={gp.id} data-eid={gp.id} className={`guide-point ${selectedIds.includes(gp.id) ? 'is-selected' : ''} ${gp.locked ? 'is-locked' : ''}`} onPointerDown={(event) => entityPointerDown(gp.id, event)}>
              <circle cx={gp.x} cy={gp.y} r={4 / camera.zoom} />
              <line x1={gp.x - 6 / camera.zoom} y1={gp.y} x2={gp.x + 6 / camera.zoom} y2={gp.y} />
              <line x1={gp.x} y1={gp.y - 6 / camera.zoom} x2={gp.x} y2={gp.y + 6 / camera.zoom} />
            </g>
          ))}
          {/* Section lines (project-wide) */}
          {!useCanvasViewport && document.sectionLines.map((sl) => {
            const isSelected = selectedIds.includes(sl.id);
            const cx = (sl.startX + sl.endX) / 2;
            const cy = (sl.startY + sl.endY) / 2;
            return <g key={sl.id} data-eid={sl.id} className={`section-line ${isSelected ? 'is-selected' : ''}`} onPointerDown={(event) => entityPointerDown(sl.id, event)}>
              <line className="section-cut-line" x1={sl.startX} y1={sl.startY} x2={sl.endX} y2={sl.endY} stroke="#c0392b" strokeWidth={2 / camera.zoom} />
              {/* Arrow heads at both ends */}
              <polygon className="section-arrow" points="0,-0.08 0.15,0 0,0.08" fill="#c0392b" stroke="none" transform={`translate(${sl.startX},${sl.startY}) rotate(${Math.atan2(sl.startY - sl.endY, sl.startX - sl.endX) * 180 / Math.PI})`} />
              <polygon className="section-arrow" points="0,-0.08 0.15,0 0,0.08" fill="#c0392b" stroke="none" transform={`translate(${sl.endX},${sl.endY}) rotate(${Math.atan2(sl.endY - sl.startY, sl.endX - sl.startX) * 180 / Math.PI})`} />
              {/* Name label */}
              <text className="section-label" x={cx} y={cy - 0.12} textAnchor="middle" fontSize={0.16} fill="#c0392b">{sl.name}</text>
              <text className="section-depth-label" x={cx} y={cy + 0.12} textAnchor="middle" fontSize={0.12} fill="#c0392b">Depth {sl.cutDepth}m</text>
            </g>;
          })}
          {useCanvasViewport && document.sectionLines.map((sl) => (
            <line key={sl.id} data-eid={sl.id} className="entity-hit" x1={sl.startX} y1={sl.startY} x2={sl.endX} y2={sl.endY} onPointerDown={(event) => entityPointerDown(sl.id, event)} />
          ))}
          {/* Elevations (project-wide) */}
          {!useCanvasViewport && document.elevations.map((el) => {
            const isSelected = selectedIds.includes(el.id);
            const arrowLen = 0.6;
            const ex = el.viewpointX + Math.cos(el.direction) * arrowLen;
            const ey = el.viewpointY + Math.sin(el.direction) * arrowLen;
            return <g key={el.id} data-eid={el.id} className={`elevation ${isSelected ? 'is-selected' : ''}`} onPointerDown={(event) => entityPointerDown(el.id, event)}>
              <circle className="elevation-viewpoint" cx={el.viewpointX} cy={el.viewpointY} r={0.1} fill="#2980b9" stroke="#2980b9" strokeWidth={1 / camera.zoom} />
              <line className="elevation-direction" x1={el.viewpointX} y1={el.viewpointY} x2={ex} y2={ey} stroke="#2980b9" strokeWidth={2 / camera.zoom} markerEnd={isSelected ? 'none' : 'url(#arrowhead)'} />
              {/* View width indicator */}
              <line className="elevation-view-width" x1={el.viewpointX + Math.cos(el.direction + Math.PI / 2) * el.viewWidth / 2} y1={el.viewpointY + Math.sin(el.direction + Math.PI / 2) * el.viewWidth / 2} x2={el.viewpointX + Math.cos(el.direction - Math.PI / 2) * el.viewWidth / 2} y2={el.viewpointY + Math.sin(el.direction - Math.PI / 2) * el.viewWidth / 2} stroke="#2980b9" strokeWidth={0.5 / camera.zoom} strokeDasharray={`${2 / camera.zoom} ${2 / camera.zoom}`} />
              <text className="elevation-label" x={el.viewpointX + 0.15} y={el.viewpointY - 0.15} fontSize={0.16} fill="#2980b9">{el.name}</text>
            </g>;
          })}
          {useCanvasViewport && document.elevations.map((el) => (
            <circle key={el.id} data-eid={el.id} className="entity-hit" cx={el.viewpointX} cy={el.viewpointY} r={0.3} onPointerDown={(event) => entityPointerDown(el.id, event)} />
          ))}
          {/* Guide line draft */}
          {!useCanvasViewport && tool === 'guide-line' && guideDraft && <g className="draft-line" pointerEvents="none" aria-hidden="true">
            <line x1={guideDraft.start.x} y1={guideDraft.start.y} x2={guideDraft.current.x} y2={guideDraft.current.y} stroke="#c15e3e" strokeWidth={1 / camera.zoom} strokeDasharray={`${4 / camera.zoom} ${4 / camera.zoom}`} />
            <circle cx={guideDraft.start.x} cy={guideDraft.start.y} r={4 / camera.zoom} fill="#c15e3e" />
          </g>}
          {/* Section line draft preview */}
          {tool === 'section-mark' && sectionLinePlacement?.stage === 'placement' && sectionLinePlacement.accepted[0] && (() => {
            const start = sectionLinePlacement.accepted[0].point;
            const endpoint = sectionLinePlacement.preview?.point ?? start;
            if (distance(start, endpoint) <= 1e-9) return null;
            return <g className="section-mark-preview" pointerEvents="none" aria-hidden="true">
              <line x1={start.x} y1={start.y} x2={endpoint.x} y2={endpoint.y} stroke="#c0392b" strokeWidth={2 / camera.zoom} strokeDasharray={`${4 / camera.zoom} ${4 / camera.zoom}`} />
              <text className="placement-preview-label" x={(start.x + endpoint.x) / 2} y={(start.y + endpoint.y) / 2 - 10 / camera.zoom} fontSize={12 / camera.zoom}>{formatLength(distance(start, endpoint), document.settings.displayUnit)}</text>
            </g>;
          })()}
          {/* Elevation marker draft preview */}
          {tool === 'elevation-marker' && elevationPlacement?.stage === 'placement' && elevationPlacement.preview && (
            <g className="elevation-marker-preview" pointerEvents="none" aria-hidden="true">
              <circle cx={elevationPlacement.preview.point.x} cy={elevationPlacement.preview.point.y} r={0.1} fill="#2980b9" opacity={0.5} />
              <line x1={elevationPlacement.preview.point.x} y1={elevationPlacement.preview.point.y} x2={elevationPlacement.preview.point.x + 0.6} y2={elevationPlacement.preview.point.y} stroke="#2980b9" strokeWidth={1.5 / camera.zoom} opacity={0.5} strokeDasharray={`${2 / camera.zoom} ${2 / camera.zoom}`} />
            </g>
          )}
          {tool === 'item' && furnitureChoice && furniturePlacement?.stage === 'placement' && furniturePlacementPreview && <PlacementPreview kind="point-rotation" point={furniturePlacementPreview.point} rotation={furniturePlacementPreview.rotation} item={furnitureChoice} />}
          {tool === 'column' && structuralParameters?.kind === 'column' && structuralPlacement?.stage === 'placement' && structuralColumnCandidate && (structuralParameters.shape === 'rectangular'
            ? <PlacementPreview kind="column" shape="rectangular" point={structuralColumnCandidate.point} rotation={structuralPlacement.rotation ?? 0} width={structuralParameters.width} depth={structuralParameters.depth} />
            : <PlacementPreview kind="column" shape="circular" point={structuralColumnCandidate.point} rotation={0} radius={structuralParameters.radius} />)}
          {(tool === 'beam' || tool === 'railing' || tool === 'stair') && structuralPlacement?.stage === 'placement' && structuralPlacement.accepted[0] && (() => {
            const start = structuralPlacement.accepted[0].point;
            const endpoint = structuralLineResolution && !structuralLineResolution.error ? structuralLineResolution.point : structuralPlacement.preview?.point;
            if (!endpoint || distance(start, endpoint) <= 1e-9) return null;
            return <>{tool === 'beam' && structuralParameters?.kind === 'beam'
              ? <PlacementPreview kind="beam" points={[start, endpoint]} endpointRadius={5 / camera.zoom} width={structuralParameters.width} />
              : <PlacementPreview kind="railing" points={[start, endpoint]} endpointRadius={5 / camera.zoom} />}
              <text className="placement-preview-label" x={(start.x + endpoint.x) / 2} y={(start.y + endpoint.y) / 2 - 10 / camera.zoom} fontSize={12 / camera.zoom}>{formatLength(distance(start, endpoint), document.settings.displayUnit)}</text>
            </>;
          })()}
          {tool === 'revision-cloud' && revisionCloudPlacement?.stage === 'placement' && (() => {
            const acceptedPoints = revisionCloudPlacement.accepted.map((candidate) => candidate.point);
            const endpoint = revisionCloudResolution && !revisionCloudResolution.error ? revisionCloudResolution.point : revisionCloudPlacement.preview?.point;
            const points = endpoint && (!acceptedPoints.length || distance(acceptedPoints.at(-1)!, endpoint) > 1e-9) ? [...acceptedPoints, endpoint] : acceptedPoints;
            return <PlacementPreview kind="polygon" points={points} vertexRadius={4 / camera.zoom} />;
          })()}
          {tool === 'wiring' && wiringPlacement?.stage === 'placement' && (() => {
            const acceptedPoints = wiringPlacement.accepted.map((candidate) => candidate.point);
            const endpoint = wiringResolution && !wiringResolution.error ? wiringResolution.point : wiringPlacement.preview?.point;
            const points = endpoint && (!acceptedPoints.length || distance(acceptedPoints.at(-1)!, endpoint) > 1e-9) ? [...acceptedPoints, endpoint] : acceptedPoints;
            return <PlacementPreview kind="polygon" points={points} vertexRadius={4 / camera.zoom} />;
          })()}
          {REGION_TOOLS.has(tool) && regionPlacement?.session?.stage === 'placement' && (() => {
            const acceptedPoints = regionPlacement.session.accepted.map((candidate) => candidate.point);
            const endpoint = regionResolution && !regionResolution.error ? regionResolution.point : regionPlacement.session.preview?.point;
            const points = endpoint && (!acceptedPoints.length || distance(acceptedPoints.at(-1)!, endpoint) > 1e-9) ? [...acceptedPoints, endpoint] : acceptedPoints;
            return <PlacementPreview kind="polygon" points={points} vertexRadius={4 / camera.zoom} />;
          })()}
          {rectangleRoomPreview && <g className="rectangle-room-preview" pointerEvents="none" aria-hidden="true">
            {rectangleRoomPreview.corners.map((corner, index) => { const next = rectangleRoomPreview.corners[(index + 1) % rectangleRoomPreview.corners.length]; return <line key={index} x1={corner.x} y1={corner.y} x2={next.x} y2={next.y} />; })}
            <text x={(rectangleRoomPreview.corners[0].x + rectangleRoomPreview.corners[1].x) / 2} y={rectangleRoomPreview.corners[0].y - 10 / camera.zoom} fontSize={12 / camera.zoom}>Width {formatLength(rectangleRoomPreview.width, document.settings.displayUnit)}</text>
            <text className="rectangle-room-preview__height" x={rectangleRoomPreview.corners[1].x + 10 / camera.zoom} y={(rectangleRoomPreview.corners[1].y + rectangleRoomPreview.corners[2].y) / 2} fontSize={12 / camera.zoom}>Height {formatLength(rectangleRoomPreview.height, document.settings.displayUnit)}</text>
            <text x={(rectangleRoomPreview.corners[0].x + rectangleRoomPreview.corners[2].x) / 2} y={(rectangleRoomPreview.corners[0].y + rectangleRoomPreview.corners[2].y) / 2} fontSize={12 / camera.zoom}>Area {formatArea(rectangleRoomPreview.area, document.settings.displayUnit)} · preview</text>
          </g>}
          {openingDraft && (() => {
            const previewWall = indexes.wallsById.get(openingDraft.wallId);
            const previewStart = previewWall ? indexes.verticesById.get(previewWall.startVertexId) : undefined;
            const previewEnd = previewWall ? indexes.verticesById.get(previewWall.endVertexId) : undefined;
            if (!previewWall || !previewStart || !previewEnd) return null;
            const from = pointAtWallOffset(previewStart, previewEnd, openingDraft.startOffset, previewWall);
            const to = pointAtWallOffset(previewStart, previewEnd, openingDraft.currentOffset, previewWall);
            const width = Math.abs(openingDraft.currentOffset - openingDraft.startOffset);
            return <g className="opening-placement-preview">
              <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} strokeWidth={previewWall.thickness} />
              <circle cx={from.x} cy={from.y} r={4 / camera.zoom} />
              <circle cx={to.x} cy={to.y} r={4 / camera.zoom} />
              <text className="placement-preview-label" x={(from.x + to.x) / 2} y={(from.y + to.y) / 2 - 10 / camera.zoom} fontSize={12 / camera.zoom}>{formatLength(width, document.settings.displayUnit)}</text>
            </g>;
          })()}
          {draft && (() => { const endpoint = tool === 'wall' && wallResolution ? wallResolution.point : draft.current; return <><PlacementPreview kind="two-point-line" points={[draft.start, endpoint]} endpointRadius={5 / camera.zoom} /><text className="placement-preview-label" x={(draft.start.x + endpoint.x) / 2} y={(draft.start.y + endpoint.y) / 2 - 10 / camera.zoom} fontSize={12 / camera.zoom}>{formatLength(distance(draft.start, endpoint), document.settings.displayUnit)}</text></>; })()}
          {!useCanvasViewport && measure && <g className="measure-line"><line x1={measure.start.x} y1={measure.start.y} x2={measure.current.x} y2={measure.current.y} /><text x={(measure.start.x + measure.current.x) / 2} y={(measure.start.y + measure.current.y) / 2 - 10 / camera.zoom} fontSize={12 / camera.zoom}>{formatLength(distance(measure.start, measure.current), document.settings.displayUnit)}</text></g>}
          {!useCanvasViewport && measureMode === 'area' && measurePoints.length >= 3 && <g className="measure-area" pointerEvents="none" aria-hidden="true"><polygon points={measurePoints.map((p) => `${p.x},${p.y}`).join(' ')} fill="rgba(193,94,62,0.08)" stroke="#c15e3e" strokeWidth={1 / camera.zoom} strokeDasharray={`${3 / camera.zoom} ${3 / camera.zoom}`} /><text x={measurePoints.reduce((s, p) => s + p.x, 0) / measurePoints.length} y={measurePoints.reduce((s, p) => s + p.y, 0) / measurePoints.length} fontSize={12 / camera.zoom} textAnchor="middle">Area {formatArea(polygonArea(measurePoints), document.settings.displayUnit)}</text></g>}
          {!useCanvasViewport && measureMode === 'path' && measurePoints.length >= 2 && <g className="measure-path" pointerEvents="none" aria-hidden="true">{measurePoints.slice(0, -1).map((p, i) => <line key={i} x1={p.x} y1={p.y} x2={measurePoints[i + 1].x} y2={measurePoints[i + 1].y} stroke="#c15e3e" strokeWidth={1.5 / camera.zoom} />)}<text x={measurePoints[0].x} y={measurePoints[0].y - 10 / camera.zoom} fontSize={12 / camera.zoom}>Path {formatLength(pathLength(measurePoints), document.settings.displayUnit)}</text></g>}
          {!useCanvasViewport && measureMode === 'angle' && measurePoints.length === 3 && <g className="measure-angle" pointerEvents="none" aria-hidden="true"><line x1={measurePoints[0].x} y1={measurePoints[0].y} x2={measurePoints[1].x} y2={measurePoints[1].y} stroke="#c15e3e" strokeWidth={1.5 / camera.zoom} /><line x1={measurePoints[1].x} y1={measurePoints[1].y} x2={measurePoints[2].x} y2={measurePoints[2].y} stroke="#c15e3e" strokeWidth={1.5 / camera.zoom} /><circle cx={measurePoints[1].x} cy={measurePoints[1].y} r={3 / camera.zoom} fill="#c15e3e" /><text x={measurePoints[1].x + 10 / camera.zoom} y={measurePoints[1].y - 10 / camera.zoom} fontSize={12 / camera.zoom}>{formatAngle(angleBetween(measurePoints[0], measurePoints[1], measurePoints[2]))}</text></g>}
          {calibrationPoints.length > 0 && <g className="calibration-line"><circle cx={calibrationPoints[0].x} cy={calibrationPoints[0].y} r={6 / camera.zoom} />{calibrationPoints[1] && <><line x1={calibrationPoints[0].x} y1={calibrationPoints[0].y} x2={calibrationPoints[1].x} y2={calibrationPoints[1].y} /><circle cx={calibrationPoints[1].x} cy={calibrationPoints[1].y} r={6 / camera.zoom} /></>}</g>}
          {/* Compliance annotation markers (P5.7) — gated on Pro mode, advisory only */}
          {effectiveProMode && complianceChecks.length > 0 && <g className="compliance-markers" pointerEvents="none" aria-label="Compliance annotations">
            {complianceChecks.flatMap((check) => {
              const pos = entityPosition(document, check.entityId);
              if (!pos) return [];
              const color = check.status === 'fail' ? '#d32f2f'
                : check.status === 'warn' ? '#f9a825'
                : '#1976d2';
              const icon = check.status === 'fail' ? '\u2715'
                : check.status === 'warn' ? '\u26A0'
                : '\u2139';
              const size = 6 / camera.zoom;
              return <g key={check.entityId} className={`compliance-marker compliance-${check.status}`}
                pointerEvents="auto"
                style={{ cursor: 'pointer' }}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  event.currentTarget.parentElement?.querySelector?.('.compliance-marker-tooltip')?.remove();
                  select([check.entityId]);
                }}>
                <title>{`${check.name}: ${check.message} · Advisory only — verify against local codes and a qualified professional.`}</title>
                <circle cx={pos.x} cy={pos.y} r={size} fill={color} opacity={0.85}
                  stroke="#fff" strokeWidth={1.5 / camera.zoom} />
                <text x={pos.x} y={pos.y + size * 0.35} textAnchor="middle"
                  fontSize={size * 1.1} fill="#fff" pointerEvents="none"
                  style={{ fontFamily: 'sans-serif', fontWeight: 'bold' }}>{icon}</text>
              </g>;
            })}
          </g>}
          {effectiveProMode && document.constraints.length > 0 && <g className="constraint-markers" pointerEvents="none" aria-label="Constraint indicators">
            {document.constraints.map((c) => {
              const pos = entityPosition(document, c.entityIdA);
              if (!pos) return null;
              const satisfied = checkConstraint(document, c);
              const color = satisfied ? '#2e7d32' : '#d32f2f';
              const size = 4 / camera.zoom;
              return <g key={c.id} className={`constraint-marker constraint-${satisfied ? 'satisfied' : 'violated'}`}>
                <title>{`${c.kind}${c.name ? ` · ${c.name}` : ''} · ${satisfied ? 'Satisfied' : 'Violated'}`}</title>
                <circle cx={pos.x} cy={pos.y} r={size} fill={color} opacity={0.85}
                  stroke="#fff" strokeWidth={1 / camera.zoom} />
              </g>;
            })}
          </g>}
        </g>
      </svg>
      <div className="editor-status" role="status"><span>{assets.error ?? drawingResolution?.error ?? rectangleRoomPreviewState.error ?? drawingGestureError ?? (rectangleRoomPreview ? `Rectangle room preview · Diagonal ${formatLength(rectangleRoomResolution?.actualLength ?? 0, document.settings.displayUnit)} · Width ${formatLength(rectangleRoomPreview.width, document.settings.displayUnit)} · Height ${formatLength(rectangleRoomPreview.height, document.settings.displayUnit)} · Centerline area ${formatArea(rectangleRoomPreview.area, document.settings.displayUnit)} · Preview only; no room entity is persisted.${lockedAngle === null ? '' : ` Angle locked at ${formatAngle(lockedAngle)}.`}` : tool === 'wall' && wallResolution ? `Wall preview · Length ${formatLength(wallResolution.actualLength, document.settings.displayUnit)}.${lockedAngle === null ? '' : ` Angle locked at ${formatAngle(lockedAngle)}.`}` : tool === 'revision-cloud' && revisionCloudPlacement ? `Revision cloud preview · ${revisionCloudPlacement.accepted.length} accepted point${revisionCloudPlacement.accepted.length === 1 ? '' : 's'} · no document changes until closed.` : tool === 'wiring' && wiringPlacement ? `Wiring preview · ${wiringPlacement.accepted.length} accepted point${wiringPlacement.accepted.length === 1 ? '' : 's'} · no document changes until closed.` : REGION_TOOLS.has(tool) && regionPlacement?.session ? `Region preview · ${regionPlacement.session.accepted.length} accepted point${regionPlacement.session.accepted.length === 1 ? '' : 's'} · no document changes until closed.` : message)}</span><span>{Math.round(camera.zoom)} px/m · {document.settings.snap.enabled ? `Snap on${(rectangleRoomResolution?.snap.kind && rectangleRoomResolution.snap.kind !== 'none') ? ` · ${SNAP_LABEL[rectangleRoomResolution.snap.kind]}` : (tool === 'wall' && wallResolution?.snap.kind && wallResolution.snap.kind !== 'none') ? ` · ${SNAP_LABEL[wallResolution.snap.kind]}` : (tool === 'revision-cloud' && revisionCloudResolution?.snap.kind && revisionCloudResolution.snap.kind !== 'none') ? ` · ${SNAP_LABEL[revisionCloudResolution.snap.kind]}` : (tool === 'wiring' && wiringResolution?.snap.kind && wiringResolution.snap.kind !== 'none') ? ` · ${SNAP_LABEL[wiringResolution.snap.kind]}` : (REGION_TOOLS.has(tool) && regionResolution?.snap.kind && regionResolution.snap.kind !== 'none') ? ` · ${SNAP_LABEL[regionResolution.snap.kind]}` : (draft?.snap.kind && draft.snap.kind !== 'none') ? ` · ${SNAP_LABEL[draft.snap.kind]}` : ''}` : 'Snap off'}</span>{countUncalibratedPdfPages(document.backgrounds) > 0 && <span className="uncalibrated-indicator">{countUncalibratedPdfPages(document.backgrounds)} uncalibrated page{countUncalibratedPdfPages(document.backgrounds) !== 1 ? 's' : ''}</span>}</div>
      <Minimap document={document} camera={camera} viewport={viewport} selectedIds={selectedIds} />
      {contextMenu && <ContextMenu x={contextMenu.x} y={contextMenu.y} items={contextMenuItems} onSelect={handleContextMenuAction} onClose={() => setContextMenu(null)} />}
    </section>
    <aside className="inspector" data-tour="editor-inspector" aria-label="Layers and properties">
       <section><div className="panel-heading"><div><span className="eyebrow">Structure</span><h2>Layers</h2></div><CommandButton commandId="layer.add" className="top-action" /></div>
         <div className="layers-list">{document.layers.map((layer) => <div key={layer.id} className={`inspector-layer ${layer.id === activeLayerId ? 'is-active' : ''}`}><button className="layer-name" onClick={() => setActiveLayer(layer.id)}><strong>{layer.name}</strong><small>{layer.elevation} m · {layer.height} m</small></button><button aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`} onClick={() => store.getState().updateLayer(layer.id, { visible: !layer.visible })}>{layer.visible ? '◉' : '○'}</button><button aria-label={`${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`} onClick={() => store.getState().updateLayer(layer.id, { locked: !layer.locked })}>{layer.locked ? '▣' : '▢'}</button></div>)}</div>
         <div className="layer-controls"><CommandButton commandId="layer.rename" /><CommandButton commandId="layer.delete" className="danger-link" /><PropertyField label="Elevation" value={activeLayer.elevation} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) { try { store.getState().updateLayer(activeLayer.id, { elevation: value }); } catch (error) { reportError(error); } } }} /><PropertyField label="Height" value={activeLayer.height} suffix="m" onCommit={(value) => { if (Number.isFinite(value) && value > 0) { try { store.getState().updateLayer(activeLayer.id, { height: value }); } catch (error) { reportError(error); } } }} /></div>
               </section>
        {document.levels.length > 0 && <section className="levels-section"><span className="eyebrow">Structure</span><h2>Levels</h2><div className="levels-list">{document.levels.map((level) => {
          const layerCount = document.layers.filter((l) => l.levelId === level.id).length;
          return <div key={level.id} className="inspector-level"><strong>{level.name}</strong><small>{level.type} · {level.datumElevation.toFixed(2)} m · {layerCount} layer{layerCount !== 1 ? 's' : ''}</small></div>;
        })}</div><div className="level-controls"><button onClick={() => {
          const lastLevel = document.levels[document.levels.length - 1];
          try { store.getState().addLevel({ id: createId(), name: `Level ${document.levels.length + 1}`, datumElevation: lastLevel ? lastLevel.datumElevation + 2.7 : 0, type: 'floor', aboveLevelId: lastLevel?.id ?? null, backgroundColor: null, underlayOpacity: 0.2 }); } catch (error) { reportError(error); }
        }}>+ Add level</button></div></section>}
        {effectiveProMode && <section className="sheets-section"><span className="eyebrow">Documentation</span><h2>Sheets</h2>
          <div className="sheets-list">{document.sheets.map((sheet) =>
            <div key={sheet.id} className="inspector-sheet">
              <strong>{sheet.name}</strong>
              <small>{sheet.sheetSize.toUpperCase()} · {sheet.orientation} · {sheet.viewports.length} viewport{sheet.viewports.length !== 1 ? 's' : ''}</small>
            </div>
          )}</div>
          <div className="sheet-controls">
            <button onClick={() => {
              const sheetSizes = ['a4', 'a3', 'a2'] as const;
              const size = sheetSizes[document.sheets.length % sheetSizes.length];
              try { store.getState().addSheet({
                id: createId(),
                name: `Sheet ${document.sheets.length + 1}`,
                sheetSize: size,
                orientation: 'landscape',
                viewports: [],
                titleBlock: { projectName: document.metadata.name, projectAddress: '', sheetNumber: String(document.sheets.length + 1), sheetTitle: '', date: new Date().toISOString().slice(0, 10), revision: '', designedBy: '', checkedBy: '', logoAssetId: null },
                revisionTable: [],
                plotStamp: null,
              }); } catch (error) { reportError(error); }
            }}>+ Add sheet</button>
            {document.sheets.length > 0 && <button className="danger-link" onClick={() => {
              const last = document.sheets[document.sheets.length - 1];
              try { store.getState().deleteSheet(last.id); } catch (error) { reportError(error); }
            }}>Remove last</button>}
          </div>
        </section>}
        <section className="settings-section"><span className="eyebrow">Project</span><h2>Settings</h2><label className="property-field"><span>Units</span><select value={document.settings.displayUnit} onChange={(event) => store.getState().updateSettings({ displayUnit: event.target.value as ProjectDocument['settings']['displayUnit'] })}><option value="metric">Metric</option><option value="imperial">Imperial</option></select></label><label className="check-row"><input type="checkbox" checked={document.settings.grid.enabled} onChange={(event) => store.getState().updateSettings({ grid: { enabled: event.target.checked } })} /> Show grid</label><PropertyField label="Grid spacing" value={document.settings.grid.spacing} suffix="m" onCommit={(value) => { if (value > 0) store.getState().updateSettings({ grid: { spacing: value } }); }} /><label className="check-row"><input type="checkbox" checked={document.settings.snap.enabled} onChange={(event) => store.getState().updateSettings({ snap: { enabled: event.target.checked } })} /> Enable snapping</label>{effectiveProMode && <><label className="property-field"><span>Precision (metric)</span><select value={document.settings.displayPrecision.metricDecimals} onChange={(event) => store.getState().updateSettings({ displayPrecision: { ...document.settings.displayPrecision, metricDecimals: Number(event.target.value) } })}><option value={0}>0 decimals</option><option value={1}>1 decimal</option><option value={2}>2 decimals</option><option value={3}>3 decimals</option><option value={4}>4 decimals</option><option value={5}>5 decimals</option><option value={6}>6 decimals</option></select></label><label className="property-field"><span>Precision (imperial)</span><select value={document.settings.displayPrecision.imperialDenominator} onChange={(event) => store.getState().updateSettings({ displayPrecision: { ...document.settings.displayPrecision, imperialDenominator: Number(event.target.value) } })}><option value={2}>1/2"</option><option value={4}>1/4"</option><option value={8}>1/8"</option><option value={16}>1/16"</option><option value={32}>1/32"</option><option value={64}>1/64"</option><option value={128}>1/128"</option></select></label><PropertyField label="Grid rotation" value={document.settings.grid.rotation * 180 / Math.PI} suffix="°" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateSettings({ grid: { rotation: value * Math.PI / 180 } }); }} /><PropertyField label="Grid origin X" value={document.settings.grid.originX} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateSettings({ grid: { originX: value } }); }} /><PropertyField label="Grid origin Y" value={document.settings.grid.originY} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateSettings({ grid: { originY: value } }); }} /><label className="check-row"><input type="checkbox" checked={document.settings.grid.showAxes} onChange={(event) => store.getState().updateSettings({ grid: { showAxes: event.target.checked } })} /> Show structural axes</label><label className="check-row"><input type="checkbox" checked={document.settings.plotPreview} onChange={(event) => store.getState().updateSettings({ plotPreview: event.target.checked })} /> Plot preview (line weights)</label><label className="property-field"><span>Phase filter</span><select value={document.settings.phaseFilter ?? 'all'} onChange={(event) => store.getState().updateSettings({ phaseFilter: event.target.value as 'all' | 'existing' | 'demolition' | 'new' })}><option value="all">All phases</option><option value="existing">Existing only</option><option value="demolition">Demolition only</option><option value="new">New only</option></select></label></>}</section>
       <section className="history-section"><span className="eyebrow">Undo history</span><h2>History</h2><div className="history-list">{[...undoStack].reverse().map((item, index) => <button key={undoStack.length - 1 - index} className="history-item" onClick={() => { const count = undoStack.length - (undoStack.length - 1 - index); for (let i = 0; i < count; i++) store.getState().undo(); }}><small>#{undoStack.length - index}</small><span>{item.name}</span></button>)}</div><div className="history-controls"><CommandButton commandId="edit.undo" /><CommandButton commandId="edit.redo" /></div></section>
      {document.rooms.length > 0 && <section className="rooms-section"><span className="eyebrow">Areas</span><h2>Rooms</h2><div className="rooms-list">{activeRooms.map((room) => {
        const geo = roomGeometries.get(room.id);
        return <div key={room.id} className={`inspector-room ${selectedIds.includes(room.id) ? 'is-selected' : ''}`} onClick={() => select([room.id])}>
          <strong>{room.name}</strong>
          <small>{geo ? `${formatArea(geo.area, document.settings.displayUnit)} · ${formatLength(geo.perimeter, document.settings.displayUnit)}` : 'No geometry'}</small>
          <div className="room-controls">
            <label>Fill <input type="color" value={room.fill ?? '#506e64'} disabled={!isEntityEditable(document, room.id)} onChange={(event) => { try { store.getState().execute('Update room fill', (draft) => { const r = draft.rooms.find((entry) => entry.id === room.id); if (r) r.fill = event.target.value; }); } catch (error) { reportError(error); } }} /></label>
            <label>Name <input defaultValue={room.name} maxLength={80} disabled={!isEntityEditable(document, room.id)} onBlur={(event) => { if (event.target.value.trim()) { try { store.getState().execute('Update room name', (draft) => { const r = draft.rooms.find((entry) => entry.id === room.id); if (r) r.name = event.target.value.trim(); }); } catch (error) { reportError(error); } } }} /></label>
          </div>
        </div>;
      })}</div><div className="room-summary"><strong>Total</strong><small>{formatArea(totalArea, document.settings.displayUnit)} · {formatLength(totalPerimeter, document.settings.displayUnit)}</small></div>{effectiveProMode && document.rooms.length > 0 && <div className="room-actions"><button className="button button--secondary" onClick={handleAutoFurnish} disabled={activeRooms.length === 0}>⚡ Auto-furnish rooms</button></div>}</section>}
      {document.rooms.length > 0 && activeRooms.length > 0 && (() => {
        const room = activeRooms[0];
        const geo = roomGeometries.get(room.id);
        if (!geo) return null;
        const openingsOnRoom: { width: number; height: number }[] = [];
        for (const wallId of room.wallIds) {
          const wallOpenings = document.openings.filter((o) => o.wallId === wallId);
          openingsOnRoom.push(...wallOpenings);
        }
        const paint = paintCalculator(geo.perimeter, document.layers.find((l) => l.id === room.layerId)?.height ?? 2.7, openingsOnRoom);
        const flooring = flooringCalculator(geo.area);
        const wallpaper = wallpaperCalculator(geo.perimeter, document.layers.find((l) => l.id === room.layerId)?.height ?? 2.7);
        return <section className="calculators-section"><span className="eyebrow">Estimates</span><h2>Calculators</h2><div className="calculator-card"><h3>Paint</h3><p>{paint.totalLitres} L ({paint.coats} coats) · {formatArea(paint.netWallAreaM2, document.settings.displayUnit)} net</p><details><summary>Assumptions</summary><ul>{paint.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul></details></div><div className="calculator-card"><h3>Flooring</h3><p>{flooring.packsNeeded} packs · {formatArea(flooring.roomAreaM2, document.settings.displayUnit)} at {Math.round(flooring.wasteFraction * 100)}% waste</p><details><summary>Assumptions</summary><ul>{flooring.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul></details></div><div className="calculator-card"><h3>Wallpaper</h3><p>{wallpaper.rollsNeeded} rolls · {wallpaper.stripsNeeded} strips of {wallpaper.wallHeightM.toFixed(2)}m</p><details><summary>Assumptions</summary><ul>{wallpaper.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul></details></div></section>;
      })()}
      <section className="properties-section"><span className="eyebrow">Selection</span><h2>Properties</h2>
        {!selected && selectedIds.length === 0 && <p className="panel-empty">Select an entity in the plan or from the accessible list below.</p>}
        {selectedIds.length > 1 && <p>{selectedIds.length} entities selected</p>}
        {selectedWall && (() => { const start = indexes.verticesById.get(selectedWall.startVertexId)!; const end = indexes.verticesById.get(selectedWall.endVertexId)!; return <div className="property-grid"><strong>Wall · {formatLength(distance(start, end), document.settings.displayUnit)}</strong><PropertyField disabled={!selectedEditable} label="Thickness" value={selectedWall.thickness} suffix="m" onCommit={(value) => { try { store.getState().updateWall(selectedWall.id, { thickness: value }); } catch (error) { reportError(error); } }} /><PropertyField disabled={!selectedEditable} label="Height" value={selectedWall.height} suffix="m" onCommit={(value) => { try { store.getState().updateWall(selectedWall.id, { height: value }); } catch (error) { reportError(error); } }} />{effectiveProMode && <label className="property-field"><span>Wall type</span><select value={selectedWall.typeId ?? ''} disabled={!selectedEditable} onChange={(event) => { const typeId = event.target.value || undefined; try { store.getState().updateWall(selectedWall.id, { typeId }); } catch (error) { reportError(error); } }}><option value="">No type</option>{document.wallTypes.map((wt) => <option key={wt.id} value={wt.id}>{wt.name}</option>)}</select></label>}<h3>Start point</h3><PropertyField disabled={!selectedEditable} label="X" value={start.x} suffix="m" onCommit={(value) => updateSelectedWallEndpoint(start.id, 'x', value)} /><PropertyField disabled={!selectedEditable} label="Y" value={start.y} suffix="m" onCommit={(value) => updateSelectedWallEndpoint(start.id, 'y', value)} /><h3>End point</h3><PropertyField disabled={!selectedEditable} label="X" value={end.x} suffix="m" onCommit={(value) => updateSelectedWallEndpoint(end.id, 'x', value)} /><PropertyField disabled={!selectedEditable} label="Y" value={end.y} suffix="m" onCommit={(value) => updateSelectedWallEndpoint(end.id, 'y', value)} /></div>; })()}
        {selectedOpening && <div className="property-grid"><strong>{selectedOpening.kind === 'door' ? 'Door' : 'Window'}</strong>{(['offset', 'width', 'height', 'sillHeight'] as const).map((key) => <PropertyField key={key} disabled={!selectedEditable} label={key === 'sillHeight' ? 'Sill' : key[0].toUpperCase() + key.slice(1)} value={selectedOpening[key]} suffix="m" onCommit={(value) => { if (!Number.isFinite(value)) return; try { store.getState().updateOpening(selectedOpening.id, { [key]: value }); } catch (error) { reportError(error); } }} />)}{selectedOpening.kind === 'door' ? <><label className="property-field"><span>Door subtype</span><select disabled={!selectedEditable} value={(selectedOpening as import('../domain/model').DoorOpening).subtype ?? 'hinged'} onChange={(event) => { try { store.getState().updateOpening(selectedOpening.id, { subtype: event.target.value as import('../domain/model').DoorSubtype }); } catch (error) { reportError(error); } }}><option value="hinged">Hinged (swing)</option><option value="sliding">Sliding</option><option value="pocket">Pocket</option><option value="double">Double</option><option value="folding">Folding</option><option value="cased">Cased opening</option></select></label>{((selectedOpening as import('../domain/model').DoorOpening).subtype ?? 'hinged') !== 'cased' && <><label className="property-field"><span>Door hinge side</span><select disabled={!selectedEditable} value={selectedOpening.hingeSide} onChange={(event) => { try { store.getState().updateOpening(selectedOpening.id, { hingeSide: event.target.value === 'start' ? 'start' : 'end' }); } catch (error) { reportError(error); } }}><option value="start">Start jamb</option><option value="end">End jamb</option></select></label><label className="property-field"><span>Door swing side</span><select disabled={!selectedEditable} value={selectedOpening.swingSide} onChange={(event) => { try { store.getState().updateOpening(selectedOpening.id, { swingSide: event.target.value === 'positive' ? 'positive' : 'negative' }); } catch (error) { reportError(error); } }}><option value="positive">Positive wall normal</option><option value="negative">Negative wall normal</option></select></label></>}</> : <label className="property-field"><span>Window subtype</span><select disabled={!selectedEditable} value={(selectedOpening as import('../domain/model').WindowOpening).subtype ?? 'fixed'} onChange={(event) => { try { store.getState().updateOpening(selectedOpening.id, { subtype: event.target.value as import('../domain/model').WindowSubtype }); } catch (error) { reportError(error); } }}><option value="fixed">Fixed</option><option value="casement">Casement (hinged)</option><option value="sliding">Sliding</option></select></label>}</div>}
        {selectedBackground && <div className="property-grid"><strong>{document.assets.find((asset) => asset.id === selectedBackground.assetId)?.fileName ?? 'Background'}</strong><span className={`calibration-badge ${selectedBackground.calibrated ? 'is-calibrated' : ''}`}>{selectedBackground.calibrated ? `Calibrated · ${selectedBackground.metresPerPixel.toPrecision(4)} m/px` : 'Uncalibrated · measurements are provisional'}</span><PropertyField disabled={!selectedEditable} label="Opacity" value={selectedBackground.opacity * 100} suffix="%" onCommit={(value) => { try { store.getState().updateBackground(selectedBackground.id, { opacity: Math.max(0, Math.min(1, value / 100)) }); } catch (error) { reportError(error); } }} /><CommandButton commandId="background.calibrate" className="button button--secondary" /></div>}
        {selectedItem && <div className="property-grid"><strong>{furnitureName(selectedItem, document.customFurnitureDefinitions, ORIGINAL_CATALOG)}</strong><small>Type · {selectedItem.category}</small><PropertyField disabled={!selectedEditable} label="X" value={selectedItem.transform.x} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateItem(selectedItem.id, { transform: { ...selectedItem.transform, x: value } }); }} /><PropertyField disabled={!selectedEditable} label="Y" value={selectedItem.transform.y} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateItem(selectedItem.id, { transform: { ...selectedItem.transform, y: value } }); }} />{(['width', 'depth', 'height'] as const).map((key) => <LengthField key={key} disabled={!selectedEditable} label={key[0].toUpperCase() + key.slice(1)} value={selectedItem[key]} unit={document.settings.displayUnit} onCommit={(value) => { try { store.getState().updateItem(selectedItem.id, { [key]: value }); } catch (error) { reportError(error); } }} />)}<PropertyField disabled={!selectedEditable} label="Elevation" value={selectedItem.transform.elevation} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateItem(selectedItem.id, { transform: { ...selectedItem.transform, elevation: value } }); }} /><PropertyField disabled={!selectedEditable} label="Rotation" value={selectedItem.transform.rotation * 180 / Math.PI} suffix="°" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateItem(selectedItem.id, { transform: { ...selectedItem.transform, rotation: value * Math.PI / 180 } }); }} /><CommandButton commandId="selection.duplicate" className="button button--secondary" /></div>}
        {selectedLabel && <div className="property-grid"><strong>Label</strong><label className="property-field"><span>Text</span><input disabled={!selectedEditable} defaultValue={selectedLabel.text} onBlur={(event) => store.getState().updateAnnotation('label', selectedLabel.id, { text: event.target.value })} /></label></div>}
        {selectedDimension && <div className="property-grid"><strong>Dimension · {formatLength(distance(selectedDimension.start, selectedDimension.end), document.settings.displayUnit)}</strong>{(selectedDimension.refEndKind === 'vertex' || selectedDimension.refEndKind === 'wall') && selectedDimension.refEndId && <LengthField label="Length" value={distance(selectedDimension.start, selectedDimension.end)} unit={document.settings.displayUnit} disabled={!selectedEditable} onCommit={(value) => { try { store.getState().setDimensionLength(selectedDimension.id, value); setMessage(`Dimension set to ${formatLength(value, document.settings.displayUnit)} — geometry moved.`); } catch (error) { reportError(error); } }} />}{!(selectedDimension.refEndKind === 'vertex' || selectedDimension.refEndKind === 'wall') && <small>No geometry reference — length is read-only.</small>}</div>}
        {selectedLeader && <div className="property-grid">
          <strong>Leader</strong>
          {selectedLeader.text && <label className="property-field"><span>Text</span><input disabled={!selectedEditable} defaultValue={selectedLeader.text} /></label>}
          <p className="property-note">Points: {selectedLeader.points.length}</p>
        </div>}
        {selectedMarker && <div className="property-grid">
          <strong>Marker · {selectedMarker.kind.replace('-', ' ')}</strong>
          <PropertyField label="X" value={selectedMarker.position.x} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateMarker(selectedMarker.id, { position: { ...selectedMarker.position, x: value } }); }} />
          <PropertyField label="Y" value={selectedMarker.position.y} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateMarker(selectedMarker.id, { position: { ...selectedMarker.position, y: value } }); }} />
          {'rotation' in selectedMarker && <PropertyField label="Rotation" value={selectedMarker.rotation * 180 / Math.PI} suffix="°" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateMarker(selectedMarker.id, { rotation: value * Math.PI / 180 }); }} />}
        </div>}
        {selectedRevisionCloud && <div className="property-grid">
          <strong>Revision cloud</strong>
          <PropertyField label="Revision" value={Number(selectedRevisionCloud.revision) || 0} onCommit={(value) => { store.getState().updateRevisionCloud(selectedRevisionCloud.id, { revision: String(value) }); }} />
          <PropertyField label="Date" value={Number(selectedRevisionCloud.date) || 0} onCommit={(value) => { store.getState().updateRevisionCloud(selectedRevisionCloud.id, { date: String(value) }); }} />
          <PropertyField label="Arc radius" value={selectedRevisionCloud.arcRadius} suffix="m" onCommit={(value) => { if (value > 0) store.getState().updateRevisionCloud(selectedRevisionCloud.id, { arcRadius: value }); }} />
          <p className="property-note">Vertices: {selectedRevisionCloud.vertices.length}</p>
        </div>}
        {selectedSectionLine && <div className="property-grid">
          <strong>Section line</strong>
          <label className="property-field"><span>Name</span><input key={selectedSectionLine.name} defaultValue={selectedSectionLine.name} maxLength={80} onBlur={(event) => { const name = event.currentTarget.value.trim(); if (name) store.getState().updateSectionLine(selectedSectionLine.id, { name }); }} /></label>
          <PropertyField label="Start X" value={selectedSectionLine.startX} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateSectionLine(selectedSectionLine.id, { startX: value }); }} />
          <PropertyField label="Start Y" value={selectedSectionLine.startY} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateSectionLine(selectedSectionLine.id, { startY: value }); }} />
          <PropertyField label="End X" value={selectedSectionLine.endX} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateSectionLine(selectedSectionLine.id, { endX: value }); }} />
          <PropertyField label="End Y" value={selectedSectionLine.endY} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateSectionLine(selectedSectionLine.id, { endY: value }); }} />
          <PropertyField label="Cut depth" value={selectedSectionLine.cutDepth} suffix="m" onCommit={(value) => { if (Number.isFinite(value) && value > 0 && value <= 20) store.getState().updateSectionLine(selectedSectionLine.id, { cutDepth: value }); }} />
          <label className="check-row"><input type="checkbox" checked={selectedSectionLine.showBackground} onChange={(event) => store.getState().updateSectionLine(selectedSectionLine.id, { showBackground: event.target.checked })} /> Show background</label>
        </div>}
        {selectedElevationEntity && <div className="property-grid">
          <strong>Elevation</strong>
          <label className="property-field"><span>Name</span><input key={selectedElevationEntity.name} defaultValue={selectedElevationEntity.name} maxLength={80} onBlur={(event) => { const name = event.currentTarget.value.trim(); if (name) store.getState().updateElevation(selectedElevationEntity.id, { name }); }} /></label>
          <PropertyField label="Viewpoint X" value={selectedElevationEntity.viewpointX} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateElevation(selectedElevationEntity.id, { viewpointX: value }); }} />
          <PropertyField label="Viewpoint Y" value={selectedElevationEntity.viewpointY} suffix="m" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateElevation(selectedElevationEntity.id, { viewpointY: value }); }} />
          <PropertyField label="Direction" value={selectedElevationEntity.direction * 180 / Math.PI} suffix="°" onCommit={(value) => { if (Number.isFinite(value)) store.getState().updateElevation(selectedElevationEntity.id, { direction: value * Math.PI / 180 }); }} />
          <PropertyField label="View width" value={selectedElevationEntity.viewWidth} suffix="m" onCommit={(value) => { if (Number.isFinite(value) && value > 0 && value <= 100) store.getState().updateElevation(selectedElevationEntity.id, { viewWidth: value }); }} />
          <PropertyField label="View height" value={selectedElevationEntity.viewHeight} suffix="m" onCommit={(value) => { if (Number.isFinite(value) && value > 0 && value <= 10) store.getState().updateElevation(selectedElevationEntity.id, { viewHeight: value }); }} />
        </div>}
        {selectedSlab && (() => {
          const outerArea = polygonArea(selectedSlab.vertices);
          const openingArea = selectedSlab.openings.reduce((total, opening) => total + polygonArea(opening), 0);
          const fieldProps = { unit: document.settings.displayUnit, disabled: !selectedEditable, onInvalid: setMessage };
          return <div className="property-grid"><strong>Slab</strong><small>Outer {formatArea(outerArea, document.settings.displayUnit)} · Net {formatArea(Math.max(0, outerArea - openingArea), document.settings.displayUnit)}</small>
            <StructuralLengthField {...fieldProps} constraint="positive" label="Thickness" value={selectedSlab.thickness} onCommit={(value) => updateSlabSafely(selectedSlab.id, { thickness: value })} />
            <StructuralLengthField {...fieldProps} label="Elevation" value={selectedSlab.elevation} onCommit={(value) => updateSlabSafely(selectedSlab.id, { elevation: value })} />
            <h3>Openings ({selectedSlab.openings.length})</h3>
            {selectedSlab.openings.map((opening, index) => <div className="region-opening-row" key={index}><span>Opening {index + 1} · {formatArea(polygonArea(opening), document.settings.displayUnit)}</span><button disabled={!selectedEditable} onClick={() => { try { store.getState().deleteSlabOpening(selectedSlab.id, index); } catch (error) { reportError(error); } }}>Remove</button></div>)}
            <CommandButton commandId="tool.slabOpening" className="button button--secondary">Add shaft opening</CommandButton>
          </div>;
        })()}
        {selectedZone && <div className="property-grid"><strong>Zone</strong><small>{selectedZone.geometry ? formatArea(polygonArea(selectedZone.geometry.vertices), document.settings.displayUnit) : 'Metadata only · no plan geometry'}</small>
          <label className="property-field"><span>Name</span><input key={selectedZone.name} disabled={!selectedEditable} defaultValue={selectedZone.name} maxLength={80} onBlur={(event) => { const name = event.currentTarget.value.trim(); if (!name || !updateZoneSafely(selectedZone.id, { name })) event.currentTarget.value = selectedZone.name; }} /></label>
          <label className="property-field"><span>Color</span><input type="color" disabled={!selectedEditable} value={selectedZone.color} onChange={(event) => updateZoneSafely(selectedZone.id, { color: event.currentTarget.value })} /></label>
        </div>}
        {selectedSitePad && <div className="property-grid"><strong>Site pad</strong><small>{validateSimpleNonzeroRing(selectedSitePad.vertices).valid ? formatArea(polygonArea(selectedSitePad.vertices), document.settings.displayUnit) : 'Invalid legacy geometry · outline only'}</small>
          <label className="property-field"><span>Name</span><input key={selectedSitePad.name} disabled={!selectedEditable} defaultValue={selectedSitePad.name} maxLength={80} onBlur={(event) => { const name = event.currentTarget.value.trim(); if (!name || !updateSitePadSafely(selectedSitePad.id, { name })) event.currentTarget.value = selectedSitePad.name; }} /></label>
          <StructuralLengthField label="Elevation" value={selectedSitePad.elevation} unit={document.settings.displayUnit} disabled={!selectedEditable} onInvalid={setMessage} onCommit={(value) => updateSitePadSafely(selectedSitePad.id, { elevation: value })} />
        </div>}
        {(() => {
          const col = document.columns.find((c) => c.id === selected);
          if (!col) return null;
          const fieldProps = { unit: document.settings.displayUnit, disabled: !selectedEditable, onInvalid: setMessage };
          if (col.shape === 'rectangular') {
            return <div className="property-grid"><strong>Rectangular column</strong><StructuralLengthField {...fieldProps} label="X" value={col.x} onCommit={(value) => updateColumnSafely(col.id, { x: value })} /><StructuralLengthField {...fieldProps} label="Y" value={col.y} onCommit={(value) => updateColumnSafely(col.id, { y: value })} /><StructuralLengthField {...fieldProps} constraint="positive" label="Width" value={col.width} onCommit={(value) => updateColumnSafely(col.id, { width: value })} /><StructuralLengthField {...fieldProps} constraint="positive" label="Depth" value={col.depth} onCommit={(value) => updateColumnSafely(col.id, { depth: value })} /><StructuralLengthField {...fieldProps} constraint="positive" label="Height" value={col.height} onCommit={(value) => updateColumnSafely(col.id, { height: value })} /><PropertyField disabled={!selectedEditable} label="Rotation" value={col.rotation * 180 / Math.PI} suffix="°" onCommit={(value) => { if (Number.isFinite(value)) updateColumnSafely(col.id, { rotation: value * Math.PI / 180 }); }} /></div>;
          }
          return <div className="property-grid"><strong>Circular column</strong><StructuralLengthField {...fieldProps} label="X" value={col.x} onCommit={(value) => updateColumnSafely(col.id, { x: value })} /><StructuralLengthField {...fieldProps} label="Y" value={col.y} onCommit={(value) => updateColumnSafely(col.id, { y: value })} /><StructuralLengthField {...fieldProps} constraint="positive" label="Radius" value={col.radius} onCommit={(value) => updateColumnSafely(col.id, { radius: value })} /><StructuralLengthField {...fieldProps} constraint="positive" label="Height" value={col.height} onCommit={(value) => updateColumnSafely(col.id, { height: value })} /></div>;
        })()}
        {(() => {
          const beam = document.beams.find((b) => b.id === selected);
          if (!beam) return null;
          const updateEndpoint = (changes: Partial<Pick<Beam, 'startX' | 'startY' | 'endX' | 'endY'>>) => {
            const next = { ...beam, ...changes };
            const error = structuralLineLengthError(Math.hypot(next.endX - next.startX, next.endY - next.startY));
            if (error) { setMessage(error); return false; }
            return updateBeamSafely(beam.id, changes);
          };
          const fieldProps = { unit: document.settings.displayUnit, disabled: !selectedEditable, onInvalid: setMessage };
          return <div className="property-grid"><strong>Beam</strong><StructuralLengthField {...fieldProps} label="Start X" value={beam.startX} onCommit={(value) => updateEndpoint({ startX: value })} /><StructuralLengthField {...fieldProps} label="Start Y" value={beam.startY} onCommit={(value) => updateEndpoint({ startY: value })} /><StructuralLengthField {...fieldProps} label="End X" value={beam.endX} onCommit={(value) => updateEndpoint({ endX: value })} /><StructuralLengthField {...fieldProps} label="End Y" value={beam.endY} onCommit={(value) => updateEndpoint({ endY: value })} /><StructuralLengthField {...fieldProps} constraint="positive" label="Width" value={beam.width} onCommit={(value) => updateBeamSafely(beam.id, { width: value })} /><StructuralLengthField {...fieldProps} constraint="positive" label="Depth" value={beam.depth} onCommit={(value) => updateBeamSafely(beam.id, { depth: value })} /><StructuralLengthField {...fieldProps} label="Elevation" value={beam.elevation} onCommit={(value) => updateBeamSafely(beam.id, { elevation: value })} /></div>;
        })()}
        {(() => {
          const railing = document.railings.find((entry) => entry.id === selected);
          if (!railing) return null;
          const updateEndpoint = (index: number, axis: 'x' | 'y', value: number) => {
            const vertices = railing.vertices.map((point) => ({ ...point }));
            vertices[index][axis] = value;
            const error = structuralLineLengthError(distance(vertices[0], vertices[vertices.length - 1]));
            if (error) { setMessage(error); return false; }
            return updateRailingSafely(railing.id, { vertices });
          };
          const lastIndex = railing.vertices.length - 1;
          const fieldProps = { unit: document.settings.displayUnit, disabled: !selectedEditable, onInvalid: setMessage };
          return <div className="property-grid"><strong>Railing</strong><StructuralLengthField {...fieldProps} constraint="positive" label="Height" value={railing.height} onCommit={(value) => updateRailingSafely(railing.id, { height: value })} /><StructuralLengthField {...fieldProps} constraint="nonnegative" label="Offset" value={railing.offset} onCommit={(value) => updateRailingSafely(railing.id, { offset: value })} /><h3>First point</h3><StructuralLengthField {...fieldProps} label="First X" value={railing.vertices[0].x} onCommit={(value) => updateEndpoint(0, 'x', value)} /><StructuralLengthField {...fieldProps} label="First Y" value={railing.vertices[0].y} onCommit={(value) => updateEndpoint(0, 'y', value)} /><h3>Last point</h3><StructuralLengthField {...fieldProps} label="Last X" value={railing.vertices[lastIndex].x} onCommit={(value) => updateEndpoint(lastIndex, 'x', value)} /><StructuralLengthField {...fieldProps} label="Last Y" value={railing.vertices[lastIndex].y} onCommit={(value) => updateEndpoint(lastIndex, 'y', value)} /><p className="property-note">Points: {railing.vertices.length}</p></div>;
        })()}
        {(() => {
          const polyline = document.wiringPolylines.find((p) => p.id === selected);
          if (!polyline) return null;
          return <div className="property-grid"><strong>Wiring polyline</strong><small>{polyline.points.length} points · {formatLength(polyline.points.slice(0, -1).reduce((sum, p, i) => sum + distance(p, polyline.points[i + 1]), 0), document.settings.displayUnit)}</small><label className="check-row"><input type="checkbox" checked={polyline.routed} onChange={(event) => store.getState().updateWiringPolyline(polyline.id, { routed: event.target.checked })} /> Routed</label><label className="property-field"><span>Counts</span><input type="number" min={1} value={polyline.counts} disabled={!selectedEditable} onChange={(event) => { const v = parseInt(event.target.value, 10); if (v >= 1) store.getState().updateWiringPolyline(polyline.id, { counts: v }); }} /></label></div>;
        })()}
        {selectedStair && (() => {
          const run = distance({ x: selectedStair.startX, y: selectedStair.startY }, { x: selectedStair.endX, y: selectedStair.endY });
          const riserMm = selectedStair.numRisers > 0 ? (selectedStair.totalRise / selectedStair.numRisers) * 1000 : 0;
          const treadMm = selectedStair.numRisers > 0 ? (run / selectedStair.numRisers) * 1000 : 0;
          const riserTreadCheck = selectedStair.numRisers > 0 && run > 0 ? checkStairRiserTread(riserMm, treadMm) : null;
          const stairLayer = document.layers.find((l) => l.id === selectedStair.layerId);
          const slabLayerElevations = new Map(document.layers.map((l) => [l.id, l.elevation]));
          const headroomCheck = stairLayer ? checkStairHeadroom(selectedStair, stairLayer.elevation, document.slabs, slabLayerElevations) : null;
          const fieldProps = { unit: document.settings.displayUnit, disabled: !selectedEditable, onInvalid: setMessage };
          return <div className="property-grid"><strong>Stair · {selectedStair.stairType}</strong>
            <label className="property-field"><span>Type</span><select disabled={!selectedEditable} value={selectedStair.stairType} onChange={(event) => updateStairSafely(selectedStair.id, { stairType: event.target.value as import('../domain/model').StairType })}><option value="straight">Straight</option><option value="l-shaped">L-shaped</option><option value="u-shaped">U-shaped</option><option value="winder">Winder</option><option value="spiral">Spiral</option></select></label>
            <StructuralLengthField {...fieldProps} constraint="positive" label="Width" value={selectedStair.width} onCommit={(value) => updateStairSafely(selectedStair.id, { width: value })} />
            <StructuralLengthField {...fieldProps} constraint="positive" label="Total rise" value={selectedStair.totalRise} onCommit={(value) => updateStairSafely(selectedStair.id, { totalRise: value })} />
            <label className="property-field"><span>Number of risers</span><input disabled={!selectedEditable} type="number" min={1} max={200} value={selectedStair.numRisers} onChange={(event) => { const v = parseInt(event.target.value, 10); if (v >= 1 && v <= 200) updateStairSafely(selectedStair.id, { numRisers: v }); else setMessage('Risers must be from 1 to 200.'); }} /></label>
            <label className="property-field"><span>Landing fraction</span><input disabled={!selectedEditable} type="number" min={0} max={1} step={0.1} value={selectedStair.landingFraction} onChange={(event) => { const v = Number(event.target.value); if (v >= 0 && v <= 1) updateStairSafely(selectedStair.id, { landingFraction: v }); else setMessage('Landing fraction must be between 0 and 1.'); }} /></label>
            <StructuralLengthField {...fieldProps} label="Start X" value={selectedStair.startX} onCommit={(value) => updateStairSafely(selectedStair.id, { startX: value })} />
            <StructuralLengthField {...fieldProps} label="Start Y" value={selectedStair.startY} onCommit={(value) => updateStairSafely(selectedStair.id, { startY: value })} />
            <StructuralLengthField {...fieldProps} label="End X" value={selectedStair.endX} onCommit={(value) => updateStairSafely(selectedStair.id, { endX: value })} />
            <StructuralLengthField {...fieldProps} label="End Y" value={selectedStair.endY} onCommit={(value) => updateStairSafely(selectedStair.id, { endY: value })} />
            <p className="property-note">Run: {formatLength(run, document.settings.displayUnit)}</p>
            {riserTreadCheck && <p className={`property-note ${riserTreadCheck.status === 'pass' ? '' : 'property-note--warn'}`}>{riserTreadCheck.message} · Advisory only — verify against local codes.</p>}
            {headroomCheck && <p className={`property-note ${headroomCheck.status === 'pass' ? '' : headroomCheck.status === 'warn' ? 'property-note--warn' : ''}`}>{headroomCheck.message} · Advisory only.</p>}
          </div>;
        })()}
        {selectedRoof && <div className="property-grid"><strong>Roof · {selectedRoof.roofType}</strong><small>{formatArea(polygonArea(selectedRoof.vertices), document.settings.displayUnit)} footprint</small>
          <label className="property-field"><span>Type</span><select disabled={!selectedEditable} value={selectedRoof.roofType} onChange={(event) => updateRoofSafely(selectedRoof.id, { roofType: event.target.value as import('../domain/model').RoofType })}><option value="flat">Flat</option><option value="shed">Shed</option><option value="gable">Gable</option><option value="hip">Hip</option></select></label>
          <PropertyField disabled={!selectedEditable} label="Pitch" value={selectedRoof.pitch} suffix="°" onCommit={(value) => { if (!Number.isFinite(value) || value < 0 || value > 89) { setMessage('Pitch must be from 0 to 89 degrees.'); return; } updateRoofSafely(selectedRoof.id, { pitch: value }); }} />
          <StructuralLengthField label="Overhang" value={selectedRoof.overhang} unit={document.settings.displayUnit} constraint="nonnegative" disabled={!selectedEditable} onInvalid={setMessage} onCommit={(value) => updateRoofSafely(selectedRoof.id, { overhang: value })} />
          <StructuralLengthField label="Thickness" value={selectedRoof.thickness} unit={document.settings.displayUnit} constraint="positive" disabled={!selectedEditable} onInvalid={setMessage} onCommit={(value) => updateRoofSafely(selectedRoof.id, { thickness: value })} />
          <StructuralLengthField label="Elevation (relative)" value={selectedRoof.elevation} unit={document.settings.displayUnit} disabled={!selectedEditable} onInvalid={setMessage} onCommit={(value) => updateRoofSafely(selectedRoof.id, { elevation: value })} />
          <StructuralLengthField label="Fascia depth" value={selectedRoof.fasciaDepth} unit={document.settings.displayUnit} constraint="nonnegative" disabled={!selectedEditable} onInvalid={setMessage} onCommit={(value) => updateRoofSafely(selectedRoof.id, { fasciaDepth: value })} />
          {selectedRoof.roofType !== 'flat' && <PropertyField disabled={!selectedEditable} label="Ridge dir." value={selectedRoof.ridgeDirection * 180 / Math.PI} suffix="°" onCommit={(value) => { if (Number.isFinite(value)) updateRoofSafely(selectedRoof.id, { ridgeDirection: value * Math.PI / 180 }); else setMessage('Ridge direction must be finite.'); }} />}
        </div>}
        {selected && <CommandButton commandId="selection.delete" className="danger-button" />}
      </section>
      <section className="entity-section"><span className="eyebrow">Accessible selection</span><h2>Entities</h2><div className="entity-list">{([
        ...activeRooms.map((entry) => ({ id: entry.id, label: entry.name })),
        ...activeWalls.map((entry, index) => ({ id: entry.id, label: `Wall ${index + 1}` })),
        ...document.openings.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `${entry.kind === 'door' ? 'Door' : 'Window'} ${index + 1}` })),
        ...document.items.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `${entry.category} ${index + 1}` })),
        ...document.labels.filter((entry) => entry.layerId === activeLayerId).map((entry) => ({ id: entry.id, label: `Label: ${entry.text}` })),
        ...document.dimensions.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Dimension ${index + 1}` })),
        ...document.leaders.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Leader ${index + 1}${entry.text ? `: ${entry.text.substring(0, 20)}` : ''}` })),
        ...document.markers.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Marker ${index + 1} (${entry.kind})` })),
        ...document.revisionClouds.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Rev cloud ${index + 1}${entry.revision ? ` (${entry.revision})` : ''}` })),
        ...document.backgrounds.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Background ${index + 1}${entry.calibrated ? '' : ' (uncalibrated)'}` })),
        ...document.guideLines.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Guide line ${index + 1}` })),
        ...document.guidePoints.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Guide point ${index + 1}` })),
        ...document.columns.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Column ${index + 1} (${entry.shape})` })),
        ...document.beams.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Beam ${index + 1}` })),
        ...document.wiringPolylines.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Wiring ${index + 1}` })),
        ...document.slabs.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Slab ${index + 1}` })),
        ...document.zones.filter((entry) => entry.geometry === null || entry.geometry.layerId === activeLayerId).map((entry) => ({ id: entry.id, label: `Zone: ${entry.name}${entry.geometry ? '' : ' (metadata only)'}` })),
        ...document.settings.site.flatPads.map((entry) => ({ id: sitePadSelectionKey(entry.id), label: `Site pad: ${entry.name}` })),
        ...document.stairs.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Stair ${index + 1}` })),
        ...document.railings.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Railing ${index + 1}` })),
        ...document.roofs.filter((entry) => entry.layerId === activeLayerId).map((entry, index) => ({ id: entry.id, label: `Roof ${index + 1} (${entry.roofType})` })),
        // Project-wide annotations (no layerId filter)
        ...document.sectionLines.map((entry) => ({ id: entry.id, label: `Section line: ${entry.name}` })),
        ...document.elevations.map((entry) => ({ id: entry.id, label: `Elevation: ${entry.name}` })),
      ]).map((entry) => <button key={entry.id} className={selectedIds.includes(entry.id) ? 'is-selected' : ''} aria-pressed={selectedIds.includes(entry.id)} onClick={(event) => select(event.shiftKey ? [...selectedIds.filter((id) => id !== entry.id), ...(selectedIds.includes(entry.id) ? [] : [entry.id])] : [entry.id])}>{entry.label}</button>)}</div></section>
      {effectiveProMode && <section className="snapshot-section"><span className="eyebrow">Versioning</span><h2>Snapshots</h2>
        <div className="snapshot-controls">
          <button onClick={() => {
            try {
              const doc = store.getState().document;
              const snapshot: Snapshot = {
                id: createId(),
                name: `Snapshot ${doc.snapshots.length + 1}`,
                createdAt: new Date().toISOString(),
                description: '',
                documentJson: JSON.stringify(doc),
              };
              store.getState().addSnapshot(snapshot);
            } catch (error) { reportError(error); }
          }}>+ Create snapshot</button>
        </div>
        <div className="snapshot-list">
          {document.snapshots.map((snapshot) => (
            <div key={snapshot.id} className="snapshot-item">
              <strong>{snapshot.name}</strong>
              <small>{new Date(snapshot.createdAt).toLocaleDateString()}</small>
              <div className="snapshot-actions">
                <button onClick={() => {
                  try { store.getState().restoreSnapshot(snapshot.id); } catch (error) { reportError(error); }
                }}>Restore</button>
                <button className="danger-link" onClick={() => {
                  try { store.getState().deleteSnapshot(snapshot.id); } catch (error) { reportError(error); }
                }}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      </section>}
      {effectiveProMode && <section className="design-options-section"><span className="eyebrow">Options</span><h2>Design Option Sets</h2>
        <div className="design-option-controls">
          <button onClick={() => {
            const name = window.prompt('Option set name:');
            if (!name || !name.trim()) return;
            try {
              store.getState().addDesignOptionSet({
                id: createId(),
                name: name.trim(),
                options: [{ id: createId(), name: 'Option 1', isActive: true }],
              });
            } catch (error) { reportError(error); }
          }}>+ Add option set</button>
        </div>
        <div className="design-option-sets-list">
          {document.designOptionSets.map((set) => (
            <div key={set.id} className="design-option-set">
              <strong>{set.name}</strong>
              <button onClick={() => {
                const name = window.prompt('Option set name:', set.name);
                if (name === null || !name.trim()) return;
                try { store.getState().updateDesignOptionSet(set.id, { name: name.trim() }); } catch (error) { reportError(error); }
              }}>Rename</button>
              <button className="danger-link" onClick={() => {
                try { store.getState().deleteDesignOptionSet(set.id); } catch (error) { reportError(error); }
              }}>Remove</button>
              <div className="design-options-list">
                {set.options.map((option) => (
                  <label key={option.id} className="check-row">
                    <input
                      type="radio"
                      name={`dos-${set.id}`}
                      checked={option.isActive}
                      onChange={() => {
                        try { store.getState().setActiveOption(set.id, option.id); } catch (error) { reportError(error); }
                      }}
                    />
                    {option.name}
                    <button className="option-rename" onClick={() => {
                      const name = window.prompt('Option name:', option.name);
                      if (name === null || !name.trim()) return;
                      try {
                        store.getState().updateDesignOptionSet(set.id, {
                          options: set.options.map((o) => o.id === option.id ? { ...o, name: name.trim() } : o),
                        });
                      } catch (error) { reportError(error); }
                    }}>Rename</button>
                    {set.options.length > 1 && <button className="danger-link option-remove" onClick={() => {
                      try {
                        const remaining = set.options.filter((o) => o.id !== option.id);
                        const wasActive = option.isActive;
                        store.getState().updateDesignOptionSet(set.id, {
                          options: wasActive ? remaining.map((o, i) => ({ ...o, isActive: i === 0 })) : remaining,
                        });
                        store.getState().removeDesignOptionEntity(option.id);
                      } catch (error) { reportError(error); }
                    }}>Remove</button>}
                  </label>
                ))}
              </div>
              <button onClick={() => {
                try {
                  store.getState().updateDesignOptionSet(set.id, {
                    options: [...set.options, { id: createId(), name: `Option ${set.options.length + 1}`, isActive: false }],
                  });
                } catch (error) { reportError(error); }
              }}>+ Add option</button>
              {selectedIds.length > 0 && <button onClick={() => {
                const activeOption = set.options.find((o) => o.isActive);
                if (!activeOption) return;
                try {
                  for (const entityId of selectedIds) {
                    store.getState().addDesignOptionEntity({ entityId, optionSetId: set.id, optionId: activeOption.id });
                  }
                } catch (error) { reportError(error); }
              }}>Assign selection to active option</button>}
            </div>
          ))}
        </div>
      </section>}
      {effectiveProMode && <section className="constraints-section"><span className="eyebrow">Pro</span><h2>Constraints</h2>
        {(() => {
          const validEntityIds = selectedIds.filter((id) =>
            document.walls.some((w) => w.id === id) || document.vertices.some((v) => v.id === id));
          const addConstraintAction = (kind: Constraint['kind'], value?: number | null) => {
            const entityIdA = validEntityIds[0];
            const entityIdB = validEntityIds.length > 1 ? validEntityIds[1] : null;
            if (!entityIdA) { setMessage('Select at least one wall or vertex.'); return; }
            const name = window.prompt(`Name for ${kind} constraint (optional):`) ?? '';
            const c: Constraint = {
              id: createId(),
              name: name.trim(),
              kind,
              entityIdA,
              entityIdB,
              entityIdC: null,
              value: value ?? null,
              layerId: null,
            };
            try { store.getState().addConstraint(c); } catch (error) { reportError(error); }
          };
          const unaryKinds: { kind: Constraint['kind']; label: string }[] = [
            { kind: 'horizontal', label: 'Make horizontal' },
            { kind: 'vertical', label: 'Make vertical' },
            { kind: 'fixedLength', label: 'Fix length' },
          ];
          const binaryKinds: { kind: Constraint['kind']; label: string }[] = [
            { kind: 'parallel', label: 'Make parallel to selected' },
          ];
          return <div className="constraint-controls">
            <div className="constraint-actions">
              {unaryKinds.map(({ kind, label }) => (
                <button key={kind} disabled={validEntityIds.length < 1}
                  onClick={() => {
                    if (kind === 'fixedLength') {
                      const wall = document.walls.find((w) => w.id === validEntityIds[0]);
                      if (wall) {
                        const start = document.vertices.find((v) => v.id === wall.startVertexId);
                        const end = document.vertices.find((v) => v.id === wall.endVertexId);
                        if (start && end) {
                          const currentLen = Math.hypot(end.x - start.x, end.y - start.y);
                          addConstraintAction(kind, currentLen);
                          return;
                        }
                      }
                    }
                    addConstraintAction(kind);
                  }}>
                  {label}
                </button>
              ))}
              {binaryKinds.map(({ kind, label }) => (
                <button key={kind} disabled={validEntityIds.length < 2}
                  onClick={() => addConstraintAction(kind)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="constraint-list">
              {document.constraints.length === 0 && <p className="panel-empty">No constraints defined.</p>}
              {document.constraints.map((c) => {
                const satisfied = checkConstraint(document, c);
                return <div key={c.id} className="constraint-item">
                  <span className={`constraint-status ${satisfied ? 'is-satisfied' : 'is-violated'}`}
                    title={satisfied ? 'Satisfied' : 'Violated'}>
                    {satisfied ? '\u25CF' : '\u25CB'}
                  </span>
                  <span className="constraint-kind">{c.kind}</span>
                  {c.name && <span className="constraint-name">{c.name}</span>}
                  <span className="constraint-entity">{c.entityIdA.substring(0, 8)}</span>
                  {c.entityIdB && <span className="constraint-entity-sep">&</span>}
                  {c.entityIdB && <span className="constraint-entity">{c.entityIdB.substring(0, 8)}</span>}
                  <div className="constraint-item-actions">
                    {c.kind === 'fixedLength' && <label className="constraint-value-edit">
                      <input type="number" step={0.01} defaultValue={c.value ?? 0}
                        onBlur={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isFinite(v) && v > 0) {
                            try { store.getState().updateConstraint(c.id, { value: v }); } catch (error) { reportError(error); }
                          }
                        }} />
                    </label>}
                    {c.kind === 'fixedAngle' && <label className="constraint-value-edit">
                      <input type="number" step={0.1} defaultValue={c.value != null ? c.value * 180 / Math.PI : 0}
                        onBlur={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            try { store.getState().updateConstraint(c.id, { value: v * Math.PI / 180 }); } catch (error) { reportError(error); }
                          }
                        }} />
                    </label>}
                    <button className="danger-link" onClick={() => {
                      try { store.getState().deleteConstraint(c.id); } catch (error) { reportError(error); }
                    }}>Remove</button>
                  </div>
                </div>;
              })}
            </div>
          </div>;
        })()}
      </section>}
      {useMemo(() => {
        if (document.vertices.length === 0 && document.walls.length === 0) return null;
        const result = auditModel(document);
        if (result.issues.length === 0) return null;
        return <section className="audit-section"><span className="eyebrow">Model audit</span><h2>Issues <small>({result.totalErrors}E {result.totalWarnings}W {result.totalInfos}I)</small></h2>
          <div className="audit-list">{result.issues.slice(0, 20).map((issue, index) =>
            <div key={index} className={`audit-item audit-${issue.severity}`}>
              <span className="audit-icon">{issue.severity === 'error' ? '\u2715' : issue.severity === 'warning' ? '\u26A0' : '\u2139'}</span>
              <span>{issue.message}</span>
              {issue.fix && <small>{issue.fix.description}</small>}
            </div>
          )}</div>
        </section>;
      }, [document])}
    </aside>
    {importOpen && <ImportDialog db={db} store={store} activeLayerId={activeLayerId} onCalibrate={(backgroundId, layerId) => { setActiveLayer(layerId); select([backgroundId]); setTool('calibrate'); setCalibrationPoints([]); setMessage('Click two points with a known real-world distance'); setImportOpen(false); }} onCopyScale={(sourceBackgroundId, targetBackgroundId) => { const source = store.getState().document.backgrounds.find((background) => background.id === sourceBackgroundId); if (source) { try { store.getState().updateBackground(targetBackgroundId, { metresPerPixel: source.metresPerPixel, calibrated: true }); setMessage(`Scale copied from page ${source.pageNumber ?? 1}.`); } catch (error) { reportError(error); } } }} onClose={() => setImportOpen(false)} />}
    {regionPlacement && !regionPlacement.session && regionPlacement.tool !== 'slab-opening' && <RegionPlacementDialog
      tool={regionPlacement.tool}
      displayUnit={document.settings.displayUnit}
      defaultName={regionPlacement.tool === 'zone'
        ? nextRegionName('Zone', document.zones.map((zone) => zone.name))
        : regionPlacement.tool === 'site-pad'
          ? nextRegionName('Pad', document.settings.site.flatPads.map((pad) => pad.name))
          : undefined}
      defaultColor={['#5f8f78', '#507da0', '#a06f50', '#826aa0'][document.zones.length % 4]}
      onSubmit={(parameters) => {
        const current = regionPlacementRef.current;
        if (!current || current.tool !== parameters.kind || !regionOwnerIsLive(current)) return;
        const next = { ...current, parameters, session: createPlacementSession({ mode: 'polygon', owner: current.owner, minPoints: 3, maxPoints: 200 }) };
        regionPlacementRef.current = next;
        setRegionPlacement(next);
        setMessage('Click snapped points to draw the region. Enter or click the first point closes it after three points.');
      }}
      onClose={cancelDrawing}
    />}
    {structuralDialog && structuralDialog !== 'stair' && <StructuralPlacementDialog tool={structuralDialog} displayUnit={document.settings.displayUnit} layerHeight={activeLayer.height} onSubmit={(parameters) => {
      const owner = { tool: parameters.kind, layerId: activeLayerId };
      const placement = parameters.kind === 'column'
        ? transitionPlacement(createPlacementSession<StructuralPlacementParameters>({ mode: 'parametric-dialog-placement', owner }), { type: 'set-parameters', parameters })
        : createPlacementSession<StructuralPlacementParameters>({ mode: 'two-point-line', owner });
      structuralPlacementRef.current = placement;
      setStructuralPlacement(placement);
      setStructuralParameters(parameters);
      setStructuralDialog(null);
      setTool(parameters.kind);
      setMessage(parameters.kind === 'column'
        ? `Move to preview the ${parameters.shape} column, then click or drag to place it.`
        : `Click the ${parameters.kind} start point, then click its end point.`);
    }} onClose={cancelDrawing} />}
    {structuralDialog === 'stair' && <StairPlacementDialog displayUnit={document.settings.displayUnit} layerHeight={activeLayer.height} onSubmit={(parameters) => {
      const owner = { tool: 'stair', layerId: activeLayerId };
      const placement = createPlacementSession<StructuralPlacementParameters>({ mode: 'two-point-line', owner });
      structuralPlacementRef.current = placement;
      setStructuralPlacement(placement);
      setStairParameters(parameters);
      setStructuralDialog(null);
      setTool('stair');
      setMessage('Click the stair start point, then click its end point.');
    }} onClose={cancelDrawing} />}
    {furnitureOpen && <FurnitureDialog displayUnit={document.settings.displayUnit} onChoose={(item: CatalogItem) => {
      const choice: FurnitureChoice = { category: item.category, catalogItemId: item.id, customItemId: null, width: item.width, depth: item.depth, height: item.height, customDefinition: null };
      const placement = createPlacementSession({ mode: 'point-rotation', owner: { tool: 'item', layerId: activeLayerId } });
      furniturePlacementRef.current = placement;
      setFurniturePlacement(placement);
      setFurnitureChoice(choice);
      setFurnitureOpen(false);
      setTool('item');
      setMessage(`Move over the plan to preview ${item.name}, then click or drag to place it.`);
    }} onCustom={(definition: Omit<CustomFurnitureDefinition, 'id'>) => {
      const fullDefinition: CustomFurnitureDefinition = { ...definition, id: createId() };
      const parameters = { definition: fullDefinition };
      const placement = transitionPlacement(
        createPlacementSession({ mode: 'parametric-dialog-placement', owner: { tool: 'item', layerId: activeLayerId } }),
        { type: 'set-parameters', parameters },
      );
      furniturePlacementRef.current = placement;
      setFurniturePlacement(placement);
      setFurnitureChoice({ category: definition.category, catalogItemId: null, customItemId: fullDefinition.id, width: definition.width, depth: definition.depth, height: definition.height, customDefinition: fullDefinition });
      setFurnitureOpen(false);
      setTool('item');
      setMessage(`Move over the plan to preview ${definition.name}, then click or drag to place it.`);
    }} onClose={() => {
      setFurnitureOpen(false);
      setFurnitureChoice(null);
      furniturePlacementRef.current = null;
      setFurniturePlacement(null);
      setTool('select');
    }} />}
    {labelPoint && <div className="dialog-backdrop"><form ref={labelDialogRef} className="editor-dialog editor-dialog--small" role="dialog" aria-modal="true" aria-labelledby="label-title" onSubmit={(event) => { event.preventDefault(); if (labelText.trim()) { try { store.getState().addAnnotation({ kind: 'label', value: { id: createId(), layerId: activeLayerId, text: labelText.trim(), position: labelPoint, rotation: 0, fontSize: 0.24 } }); setLabelPoint(null); setTool('select'); } catch (error) { reportError(error); } } }}><h2 id="label-title">Add label</h2><label>Label text<input autoFocus value={labelText} maxLength={500} onChange={(event) => setLabelText(event.target.value)} /></label><div className="dialog-actions"><button type="button" className="button button--secondary" onClick={() => setLabelPoint(null)}>Cancel</button><button className="button button--primary" disabled={!labelText.trim()}>Add label</button></div></form></div>}
    {calibrationPoints.length === 2 && selectedBackground && <div className="dialog-backdrop"><form ref={calibrationDialogRef} className="editor-dialog editor-dialog--small" role="dialog" aria-modal="true" aria-labelledby="calibration-title" onSubmit={(event) => { event.preventDefault(); if (!isEntityEditable(store.getState().document, selectedBackground.id)) { reportLockedLayer(); return; } const known = parseLength(`${calibrationDistance} ${calibrationUnit}`, calibrationUnit === 'm' ? 'metric' : 'imperial'); if (!known || known <= 0) { setMessage('Enter a positive known distance.'); return; } try { const result = calibrateBackground(selectedBackground, calibrationPoints[0], calibrationPoints[1], known); store.getState().updateBackground(selectedBackground.id, { ...result, calibrated: true }); setMessage(`Scale calibrated · line measures ${formatLength(known, document.settings.displayUnit)}.`); setCalibrationPoints([]); setTool('select'); } catch (error) { reportError(error); } }}><h2 id="calibration-title">Known distance</h2><p>The first point will remain fixed while the image scale is corrected.</p><label>Distance<div className="input-with-unit"><input autoFocus required inputMode="decimal" value={calibrationDistance} onChange={(event) => setCalibrationDistance(event.target.value)} /><select value={calibrationUnit} onChange={(event) => setCalibrationUnit(event.target.value)}><option value="m">metres</option><option value="cm">centimetres</option><option value="mm">millimetres</option><option value="ft">feet</option><option value="in">inches</option></select></div></label><div className="dialog-actions"><button type="button" className="button button--secondary" onClick={() => setCalibrationPoints([])}>Cancel</button><button className="button button--primary">Calibrate</button></div></form></div>}
  </div>;
}
