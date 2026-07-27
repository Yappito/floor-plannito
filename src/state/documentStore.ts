import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type {
  Background,
  Beam,
  Column,
  Constraint,
  DesignOptionEntity,
  DesignOptionSet,
  Dimension,
  DimensionStyle,
  Elevation,
  GuideLine,
  GuidePoint,
  Label,
  Layer,
  Level,
  Leader,
  Marker,
  Opening,
  PlanItem,
  ProjectDocument,
  Railing,
  RevisionCloud,
  Roof,
  SectionLine,
  Sheet,
  SitePad,
  Slab,
  Snapshot,
  Stair,
  Vertex,
  Wall,
  WiringPolyline,
  Zone,
} from '../domain/model';
import { MAX_PROJECT_ENTITIES, MAX_SLAB_OPENING_POINTS, PROJECT_COLLECTION_LIMITS, validateProjectDocument } from '../domain/model';
import { assertLockedLayerEntitiesUnchanged } from '../domain/entityEditability';
import { createId } from '../domain/defaults';
import { reconcileRooms } from '../domain/rooms';
import { deriveRectangleRoom } from '../geometry/rectangleRoom';
import { closestPointOnSegment, distance, type Vec2 } from '../geometry/vector';
import { closestPointOnArc, isCurvedWall } from '../geometry/arc';
import type { TopologyMutations } from '../editor2d/topologyEditing';
import { splitWallAt as splitWallComputation, mergeCollinearWalls as mergeWallsComputation, moveWholeWall, moveVertex as moveVertexComputation } from '../editor2d/topologyEditing';
import { pointAtWallOffset } from '../editor2d/wallGeometry';
import { offsetWall as offsetWallComputation, trimWall as trimWallComputation, extendWall as extendWallComputation, filletWalls as filletWallsComputation, chamferWalls as chamferWallsComputation, linearArrayWalls as linearArrayComputation, polarArrayWalls as polarArrayComputation } from '../editor2d/draftingVerbs';
import { validateSimpleNonzeroRing, validateSlabOpening } from '../geometry/regionGeometry';
import { computeDimensionGeometryEdit } from '../geometry/dimensionEdit';
import { solveConstraints } from '../geometry/constraintSolver';

enablePatches();

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

type SettingsChanges = {
  displayUnit?: ProjectDocument['settings']['displayUnit'];
  displayPrecision?: Partial<ProjectDocument['settings']['displayPrecision']>;
  grid?: Partial<ProjectDocument['settings']['grid']>;
  snap?: Partial<ProjectDocument['settings']['snap']>;
  proMode?: boolean;
  plotPreview?: boolean;
  phaseFilter?: 'all' | 'existing' | 'demolition' | 'new';
  lineWeights?: Partial<ProjectDocument['settings']['lineWeights']>;
  site?: Partial<ProjectDocument['settings']['site']>;
};

type EntityChanges<Entity> = Entity extends unknown ? Partial<Omit<Entity, 'id'>> : never;
type OpeningChanges = EntityChanges<Opening>;

interface HistoryItem {
  name: string;
  forward: Patch[];
  inverse: Patch[];
}

type Annotation = { kind: 'label'; value: Label } | { kind: 'dimension'; value: Dimension };

export interface DocumentState {
  document: ProjectDocument;
  undoStack: HistoryItem[];
  redoStack: HistoryItem[];
  saveStatus: SaveStatus;
  saveError: string | null;
  persistedRevision: number;
  execute: (name: string, recipe: (document: Draft<ProjectDocument>) => void) => void;
  undo: () => void;
  redo: () => void;
  markSaving: () => void;
  markSaved: (persistedRevision: number) => void;
  markSaveError: (error: unknown, conflict?: boolean) => void;
  addWall: (wall: Wall, vertices?: Vertex[]) => void;
  addRectangleRoom: (layerId: string, first: Vec2, opposite: Vec2) => [string, string, string, string];
  updateWall: (id: string, changes: Partial<Omit<Wall, 'id'>>) => void;
  deleteWall: (id: string) => void;
  addOpening: (opening: Opening) => void;
  updateOpening: (id: string, changes: OpeningChanges) => void;
  deleteOpening: (id: string) => void;
  addItem: (item: PlanItem) => void;
  updateItem: (id: string, changes: Partial<Omit<PlanItem, 'id'>>) => void;
  toggleItemLock: (id: string) => void;
  deleteItem: (id: string) => void;
  addAnnotation: (annotation: Annotation) => void;
  updateAnnotation: (kind: Annotation['kind'], id: string, changes: Partial<Omit<Label, 'id'>> | Partial<Omit<Dimension, 'id'>>) => void;
  deleteAnnotation: (kind: Annotation['kind'], id: string) => void;
  addBackground: (background: Background) => void;
  updateBackground: (id: string, changes: Partial<Omit<Background, 'id'>>) => void;
  deleteBackground: (id: string) => void;
  splitWall: (wallId: string, point: Vec2) => void;
  mergeWalls: (wallId1: string, wallId2: string) => void;
  moveWholeWall: (wallId: string, delta: Vec2) => void;
  moveVertex: (vertexId: string, newPosition: Vec2) => void;
  addLayer: (layer: Layer) => void;
  updateLayer: (id: string, changes: Partial<Omit<Layer, 'id'>>) => void;
  deleteLayer: (id: string) => void;
  updateSettings: (changes: SettingsChanges) => void;
  reconcileRooms: () => void;
  addGuideLine: (guideLine: GuideLine) => void;
  addGuidePoint: (guidePoint: GuidePoint) => void;
  updateGuideLine: (id: string, changes: Partial<Omit<GuideLine, 'id'>>) => void;
  updateGuidePoint: (id: string, changes: Partial<Omit<GuidePoint, 'id'>>) => void;
  deleteGuideLine: (id: string) => void;
  deleteGuidePoint: (id: string) => void;
  addColumn: (column: Column) => void;
  updateColumn: (id: string, changes: Record<string, unknown>) => void;
  deleteColumn: (id: string) => void;
  addBeam: (beam: Beam) => void;
  updateBeam: (id: string, changes: Partial<Omit<Beam, 'id'>>) => void;
  deleteBeam: (id: string) => void;
  addWiringPolyline: (polyline: WiringPolyline) => void;
  updateWiringPolyline: (id: string, changes: Partial<Omit<WiringPolyline, 'id'>>) => void;
  deleteWiringPolyline: (id: string) => void;
  addSlab: (slab: Slab) => void;
  updateSlab: (id: string, changes: Partial<Omit<Slab, 'id'>>) => void;
  deleteSlab: (id: string) => void;
  addSlabOpening: (slabId: string, vertices: Slab['openings'][number]) => void;
  deleteSlabOpening: (slabId: string, index: number) => void;
  addStair: (stair: Stair) => void;
  updateStair: (id: string, changes: Partial<Omit<Stair, 'id'>>) => void;
  deleteStair: (id: string) => void;
  addRailing: (railing: Railing) => void;
  updateRailing: (id: string, changes: Partial<Omit<Railing, 'id'>>) => void;
  deleteRailing: (id: string) => void;
  addRoof: (roof: Roof) => void;
  updateRoof: (id: string, changes: Partial<Omit<Roof, 'id'>>) => void;
  deleteRoof: (id: string) => void;
  addZone: (zone: Zone) => void;
  updateZone: (id: string, changes: Partial<Omit<Zone, 'id'>>) => void;
  deleteZone: (id: string) => void;
  addSitePad: (pad: SitePad) => void;
  updateSitePad: (id: string, changes: Partial<Omit<SitePad, 'id'>>) => void;
  deleteSitePad: (id: string) => void;
  addLevel: (level: Level) => void;
  updateLevel: (id: string, changes: Partial<Omit<Level, 'id'>>) => void;
  deleteLevel: (id: string) => void;
  copyEntitiesToLevel: (sourceLayerId: string, targetLevelId: string) => string;
  addSheet: (sheet: Sheet) => void;
  updateSheet: (id: string, changes: Partial<Omit<Sheet, 'id'>>) => void;
  deleteSheet: (id: string) => void;
  addSectionLine: (sectionLine: SectionLine) => void;
  updateSectionLine: (id: string, changes: Partial<Omit<SectionLine, 'id'>>) => void;
  deleteSectionLine: (id: string) => void;
  addElevation: (elevation: Elevation) => void;
  updateElevation: (id: string, changes: Partial<Omit<Elevation, 'id'>>) => void;
  deleteElevation: (id: string) => void;
  addDimensionStyle: (style: DimensionStyle) => void;
  updateDimensionStyle: (id: string, changes: Partial<Omit<DimensionStyle, 'id'>>) => void;
  deleteDimensionStyle: (id: string) => void;
  addLeader: (leader: Leader) => void;
  updateLeader: (id: string, changes: Partial<Omit<Leader, 'id'>>) => void;
  deleteLeader: (id: string) => void;
  addMarker: (marker: Marker) => void;
  updateMarker: (id: string, changes: Record<string, unknown>) => void;
  deleteMarker: (id: string) => void;
  addRevisionCloud: (cloud: RevisionCloud) => void;
  updateRevisionCloud: (id: string, changes: Partial<Omit<RevisionCloud, 'id'>>) => void;
  deleteRevisionCloud: (id: string) => void;
  offsetWall: (wallId: string, distance: number) => void;
  trimWall: (wallToTrimId: string, cuttingWallId: string, trimEnd: 'start' | 'end') => void;
  extendWall: (wallToExtendId: string, targetWallId: string, extendEnd: 'start' | 'end') => void;
  filletWalls: (wallId1: string, wallId2: string, radius: number) => void;
  chamferWalls: (wallId1: string, wallId2: string, distance1: number, distance2: number) => void;
  linearArrayWalls: (wallIds: string[], direction: Vec2, spacing: number, count: number) => void;
  polarArrayWalls: (wallIds: string[], center: Vec2, angleStepDeg: number, count: number) => void;
  addDesignOptionSet: (set: DesignOptionSet) => void;
  updateDesignOptionSet: (id: string, changes: Partial<Omit<DesignOptionSet, 'id'>>) => void;
  deleteDesignOptionSet: (id: string) => void;
  setActiveOption: (optionSetId: string, optionId: string) => void;
  addDesignOptionEntity: (entity: DesignOptionEntity) => void;
  removeDesignOptionEntity: (entityId: string) => void;
  addSnapshot: (snapshot: Snapshot) => void;
  deleteSnapshot: (id: string) => void;
  restoreSnapshot: (snapshotId: string) => void;
  addConstraint: (constraint: Constraint) => void;
  updateConstraint: (id: string, changes: Partial<Omit<Constraint, 'id'>>) => void;
  deleteConstraint: (id: string) => void;
  setDimensionLength: (dimensionId: string, targetLength: number) => void;
}

const MAX_HISTORY = 100;
const MAX_SNAPSHOTS = 20;
const MAX_SNAPSHOT_AGGREGATE_BYTES = 8 * 1024 * 1024; // 8 MiB aggregate
const MAX_SNAPSHOT_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MiB per snapshot

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to save the project';
}

function removeOrphanVertices(document: Draft<ProjectDocument>, candidates: readonly string[]): void {
  const used = new Set(document.walls.flatMap((wall) => [wall.startVertexId, wall.endVertexId]));
  const candidateSet = new Set(candidates);
  document.vertices = document.vertices.filter((vertex) => !candidateSet.has(vertex.id) || used.has(vertex.id));
}

function assertSimpleRegion(label: string, vertices: readonly Vec2[]): void {
  const validation = validateSimpleNonzeroRing(vertices);
  if (!validation.valid) throw new Error(`${label}: ${validation.reason}`);
}

function assertSlabGeometry(slab: Slab): void {
  if (slab.openings.length > 50) throw new Error('A slab cannot have more than 50 openings.');
  const openingPointCount = slab.openings.reduce((total, opening) => total + opening.length, 0);
  if (openingPointCount > MAX_SLAB_OPENING_POINTS) throw new Error(`Slab openings cannot exceed ${MAX_SLAB_OPENING_POINTS.toLocaleString('en-US')} total points.`);
  assertSimpleRegion('Slab boundary is invalid', slab.vertices);
  for (let index = 0; index < slab.openings.length; index += 1) {
    const validation = validateSlabOpening(slab.vertices, slab.openings.slice(0, index), slab.openings[index]);
    if (!validation.valid) throw new Error(`Slab opening ${index + 1} is invalid: ${validation.reason}`);
  }
}

function documentHasId(document: ProjectDocument, id: string): boolean {
  for (const key of Object.keys(PROJECT_COLLECTION_LIMITS) as (keyof typeof PROJECT_COLLECTION_LIMITS)[]) {
    const entries = document[key] as readonly { id?: string }[];
    if (entries.some((entry) => entry.id === id)) return true;
  }
  return document.settings.site.flatPads.some((pad) => pad.id === id);
}

function uniqueSitePad(document: ProjectDocument, id: string): SitePad {
  const matches = document.settings.site.flatPads.filter((pad) => pad.id === id);
  if (matches.length === 0) throw new Error(`Site pad not found: ${id}`);
  if (matches.length > 1) throw new Error(`Site pad ID is ambiguous: ${id}`);
  return matches[0];
}

/**
 * Run the constraint solver after entities have been moved.
 * Applies vertex position adjustments from the solver to the draft.
 */
function applyConstraintsAfterMove(draft: Draft<ProjectDocument>, movedEntityIds: ReadonlySet<string>): void {
  if (draft.constraints.length === 0) return;
  const mutations = solveConstraints(draft, movedEntityIds);
  for (const update of mutations.updateVertices) {
    const vertex = draft.vertices.find((v) => v.id === update.id);
    if (vertex) { vertex.x = update.x; vertex.y = update.y; }
  }
}

export function applyTopologyMutations(draft: Draft<ProjectDocument>, mutations: TopologyMutations): void {
  // Remove old entities
  if (mutations.removeWallIds.length > 0) {
    draft.walls = draft.walls.filter((w) => !mutations.removeWallIds.includes(w.id));
  }
  if (mutations.removeVertexIds.length > 0) {
    draft.vertices = draft.vertices.filter((v) => !mutations.removeVertexIds.includes(v.id));
  }

  // Add new entities
  draft.vertices.push(...mutations.addVertices);
  draft.walls.push(...mutations.addWalls);

  // Update vertex positions
  for (const update of mutations.updateVertices) {
    const vertex = draft.vertices.find((v) => v.id === update.id);
    if (vertex) { vertex.x = update.x; vertex.y = update.y; }
  }

  // Update opening wall references
  for (const update of mutations.updateOpenings) {
    const opening = draft.openings.find((o) => o.id === update.id);
    if (opening) {
      opening.wallId = update.wallId;
      if (update.offset !== undefined) opening.offset = update.offset;
      if (update.width !== undefined) opening.width = update.width;
      if (update.hingeSide !== undefined && 'hingeSide' in opening) (opening as Record<string, unknown>).hingeSide = update.hingeSide;
      if (update.swingSide !== undefined && 'swingSide' in opening) (opening as Record<string, unknown>).swingSide = update.swingSide;
    }
  }

  // Clean orphaned vertices (vertices no longer referenced by any wall)
  const usedVertices = new Set(draft.walls.flatMap((w) => [w.startVertexId, w.endVertexId]));
  draft.vertices = draft.vertices.filter((v) => usedVertices.has(v.id));

  // === Update dimension associations after topology changes ===

  // Build lookup maps from the updated document state
  const verticesById = new Map(draft.vertices.map((v) => [v.id, v]));
  const wallsById = new Map(draft.walls.map((w) => [w.id, w]));

  // Remap 1→1 wall ID replacements (curved wall move, etc.)
  if (mutations.removeWallIds.length === 1 && mutations.addWalls.length === 1) {
    const oldId = mutations.removeWallIds[0];
    const newId = mutations.addWalls[0].id;
    for (const dim of draft.dimensions) {
      if (dim.refStartKind === 'wall' && dim.refStartId === oldId) dim.refStartId = newId;
      if (dim.refEndKind === 'wall' && dim.refEndId === oldId) dim.refEndId = newId;
    }
  }

  // Update vertex-referencing dimension endpoints to follow moved vertices
  for (const dim of draft.dimensions) {
    if (dim.refStartKind === 'vertex' && dim.refStartId) {
      const v = verticesById.get(dim.refStartId);
      if (v) { dim.start.x = v.x; dim.start.y = v.y; }
    }
    if (dim.refEndKind === 'vertex' && dim.refEndId) {
      const v = verticesById.get(dim.refEndId);
      if (v) { dim.end.x = v.x; dim.end.y = v.y; }
    }
  }

  // Recompute wall-referencing dimension endpoints from current wall geometry
  for (const dim of draft.dimensions) {
    if (dim.refStartKind === 'wall' && dim.refStartId && dim.refStartParam !== null) {
      const wall = wallsById.get(dim.refStartId);
      if (wall) {
        const s = verticesById.get(wall.startVertexId);
        const e = verticesById.get(wall.endVertexId);
        if (s && e) {
          const wallLength = distance(s, e);
          const pos = pointAtWallOffset(s, e, dim.refStartParam * wallLength, wall);
          dim.start.x = pos.x; dim.start.y = pos.y;
        }
      }
    }
    if (dim.refEndKind === 'wall' && dim.refEndId && dim.refEndParam !== null) {
      const wall = wallsById.get(dim.refEndId);
      if (wall) {
        const s = verticesById.get(wall.startVertexId);
        const e = verticesById.get(wall.endVertexId);
        if (s && e) {
          const wallLength = distance(s, e);
          const pos = pointAtWallOffset(s, e, dim.refEndParam * wallLength, wall);
          dim.end.x = pos.x; dim.end.y = pos.y;
        }
      }
    }
  }
}

function assertRectangleRoomCapacity(document: ProjectDocument): void {
  if (document.vertices.length + 4 > PROJECT_COLLECTION_LIMITS.vertices) {
    throw new Error(`Project collection exceeds the ${PROJECT_COLLECTION_LIMITS.vertices.toLocaleString('en-US')} vertices limit.`);
  }
  if (document.walls.length + 4 > PROJECT_COLLECTION_LIMITS.walls) {
    throw new Error(`Project collection exceeds the ${PROJECT_COLLECTION_LIMITS.walls.toLocaleString('en-US')} walls limit.`);
  }
  const totalEntities = Object.keys(PROJECT_COLLECTION_LIMITS).reduce((total, key) => total + document[key as keyof typeof PROJECT_COLLECTION_LIMITS].length, 0);
  if (totalEntities + 8 > MAX_PROJECT_ENTITIES) {
    throw new Error(`Project exceeds the ${MAX_PROJECT_ENTITIES.toLocaleString('en-US')} total entity limit.`);
  }
}

export function createDocumentStore(document: ProjectDocument, persistedRevision = 0): StoreApi<DocumentState> {
  return createStore<DocumentState>((set, get) => {
    const executeCommand = (name: string, recipe: (document: Draft<ProjectDocument>) => void, allowLockedLayerDeletion = false) => {
      const current = get();
      const [nextDocument, forward, inverse] = produceWithPatches(current.document, (draft) => {
        recipe(draft);
        draft.metadata.updatedAt = new Date().toISOString();
      });
      if (forward.length === 0) return;
      if (!allowLockedLayerDeletion) assertLockedLayerEntitiesUnchanged(current.document, nextDocument);
      validateProjectDocument(nextDocument);
      set({
        document: nextDocument,
        undoStack: [...current.undoStack, { name, forward, inverse }].slice(-MAX_HISTORY),
        redoStack: [],
        saveStatus: 'dirty',
        saveError: null,
      });
    };

    return ({
    document,
    undoStack: [],
    redoStack: [],
    saveStatus: 'saved',
    saveError: null,
    persistedRevision,
    execute: (name, recipe) => executeCommand(name, recipe),
    undo: () => {
      const current = get();
      const item = current.undoStack.at(-1);
      if (!item) return;
      set({
        document: applyPatches(current.document, item.inverse),
        undoStack: current.undoStack.slice(0, -1),
        redoStack: [...current.redoStack, item],
        saveStatus: 'dirty',
        saveError: null,
      });
    },
    redo: () => {
      const current = get();
      const item = current.redoStack.at(-1);
      if (!item) return;
      set({
        document: applyPatches(current.document, item.forward),
        undoStack: [...current.undoStack, item].slice(-MAX_HISTORY),
        redoStack: current.redoStack.slice(0, -1),
        saveStatus: 'dirty',
        saveError: null,
      });
    },
    markSaving: () => set({ saveStatus: 'saving', saveError: null }),
    markSaved: (revision) => set({ saveStatus: 'saved', saveError: null, persistedRevision: revision }),
    markSaveError: (error, conflict = false) => set({ saveStatus: conflict ? 'conflict' : 'error', saveError: errorMessage(error) }),
    addWall: (wall, vertices = []) => get().execute('Add wall', (draft) => {
      draft.vertices.push(...vertices);
      draft.walls.push(wall);
      draft.rooms = reconcileRooms(draft.rooms, draft);
    }),
    addRectangleRoom: (layerId, first, opposite) => {
      const current = get();
      const layer = current.document.layers.find((entry) => entry.id === layerId);
      if (!layer) throw new Error(`Layer not found: ${layerId}`);
      if (layer.locked) throw new Error('Unlock the layer before editing its entities.');
      const geometry = deriveRectangleRoom(first, opposite);
      assertRectangleRoomCapacity(current.document);
      const vertices = geometry.corners.map((corner) => ({ id: createId(), layerId, ...corner })) as [Vertex, Vertex, Vertex, Vertex];
      const wallIds: [string, string, string, string] = [createId(), createId(), createId(), createId()];
      const walls = wallIds.map((id, index): Wall => ({
        id,
        layerId,
        startVertexId: vertices[index].id,
        endVertexId: vertices[(index + 1) % vertices.length].id,
        thickness: 0.2,
        height: layer.height,
      }));
      current.execute('Add rectangle room', (draft) => {
        draft.vertices.push(...vertices);
        draft.walls.push(...walls);
        draft.rooms = reconcileRooms(draft.rooms, draft);
      });
      return wallIds;
    },
    splitWall: (wallId, point) => {
      const current = get();
      const layer = current.document.layers.find((entry) => entry.id === current.document.walls.find((w) => w.id === wallId)?.layerId);
      if (layer?.locked) throw new Error('Unlock the layer before editing its entities.');
      const mutations = splitWallComputation(current.document, wallId, point);
      current.execute('Split wall', (draft) => {
        applyTopologyMutations(draft, mutations);

        // Remap dimensions referencing the old wall to the appropriate new segment
        const oldWall = current.document.walls.find((w) => w.id === wallId);
        const oldStart = oldWall ? current.document.vertices.find((v) => v.id === oldWall.startVertexId) : undefined;
        const oldEnd = oldWall ? current.document.vertices.find((v) => v.id === oldWall.endVertexId) : undefined;
        const newWall1 = mutations.addWalls[0];
        const newWall2 = mutations.addWalls[1];
        if (oldWall && oldStart && oldEnd && newWall1 && newWall2) {
          // Compute the normalized split parameter along the original wall
          let splitT: number;
          if (isCurvedWall(oldWall)) {
            const closest = closestPointOnArc(point, oldWall.curve, oldStart, oldEnd);
            splitT = closest.t;
          } else {
            const proj = closestPointOnSegment(point, oldStart, oldEnd);
            splitT = proj.t;
          }

          for (const dim of draft.dimensions) {
            // Remap start reference
            if (dim.refStartKind === 'wall' && dim.refStartId === wallId) {
              if (dim.refStartParam !== null) {
                if (dim.refStartParam <= splitT) {
                  dim.refStartId = newWall1.id;
                  dim.refStartParam = splitT > 0 ? dim.refStartParam / splitT : 0;
                } else {
                  dim.refStartId = newWall2.id;
                  dim.refStartParam = (1 - splitT) > 0 ? (dim.refStartParam - splitT) / (1 - splitT) : 0;
                }
              } else {
                // No param — default to first segment
                dim.refStartId = newWall1.id;
              }
            }
            // Remap end reference
            if (dim.refEndKind === 'wall' && dim.refEndId === wallId) {
              if (dim.refEndParam !== null) {
                if (dim.refEndParam <= splitT) {
                  dim.refEndId = newWall1.id;
                  dim.refEndParam = splitT > 0 ? dim.refEndParam / splitT : 0;
                } else {
                  dim.refEndId = newWall2.id;
                  dim.refEndParam = (1 - splitT) > 0 ? (dim.refEndParam - splitT) / (1 - splitT) : 0;
                }
              } else {
                dim.refEndId = newWall1.id;
              }
            }
          }
        }

        draft.rooms = reconcileRooms(draft.rooms, draft);

        // Run constraint solver for the newly created vertex
        if (mutations.addVertices.length > 0) {
          const affected = new Set<string>(mutations.addVertices.map((v) => v.id));
          applyConstraintsAfterMove(draft, affected);
        }
      });
    },
    mergeWalls: (wallId1, wallId2) => {
      const current = get();
      const wall1 = current.document.walls.find((w) => w.id === wallId1);
      const wall2 = current.document.walls.find((w) => w.id === wallId2);
      if (!wall1 || !wall2) throw new Error('Wall not found');
      const layer1 = current.document.layers.find((entry) => entry.id === wall1.layerId);
      const layer2 = current.document.layers.find((entry) => entry.id === wall2.layerId);
      if (layer1?.locked || layer2?.locked) throw new Error('Unlock the layer before editing its entities.');
      const mutations = mergeWallsComputation(current.document, wallId1, wallId2);
      current.execute('Merge walls', (draft) => {
        applyTopologyMutations(draft, mutations);
        draft.rooms = reconcileRooms(draft.rooms, draft);
        const affected = new Set<string>([...mutations.addWalls.map((w) => w.id), ...mutations.addVertices.map((v) => v.id), ...mutations.updateVertices.map((v) => v.id)]);
        applyConstraintsAfterMove(draft, affected);
      });
    },
    moveWholeWall: (wallId, delta) => {
      const current = get();
      const wall = current.document.walls.find((w) => w.id === wallId);
      if (!wall) throw new Error(`Wall not found: ${wallId}`);
      const layer = current.document.layers.find((entry) => entry.id === wall.layerId);
      if (layer?.locked) throw new Error('Unlock the layer before editing its entities.');
      const mutations = moveWholeWall(current.document, wallId, delta);
      current.execute('Move wall', (draft) => {
        applyTopologyMutations(draft, mutations);
        // Include wall and its vertex IDs for constraint solver
        const affected = new Set<string>([wallId, wall.startVertexId, wall.endVertexId]);
        applyConstraintsAfterMove(draft, affected);
      });
    },
    moveVertex: (vertexId, newPosition) => {
      const current = get();
      const vertex = current.document.vertices.find((v) => v.id === vertexId);
      if (!vertex) throw new Error(`Vertex not found: ${vertexId}`);
      const layer = current.document.layers.find((entry) => entry.id === vertex.layerId);
      if (layer?.locked) throw new Error('Unlock the layer before editing its entities.');
      const mutations = moveVertexComputation(current.document, vertexId, newPosition);
      current.execute('Move vertex', (draft) => {
        applyTopologyMutations(draft, mutations);
        // Include walls attached to this vertex so constraints on those walls are triggered
        const affectedWalls = draft.walls
          .filter((w) => w.startVertexId === vertexId || w.endVertexId === vertexId)
          .map((w) => w.id);
        applyConstraintsAfterMove(draft, new Set([vertexId, ...affectedWalls]));
      });
    },
    updateWall: (id, changes) => get().execute('Update wall', (draft) => {
      const wall = draft.walls.find((entry) => entry.id === id);
      if (!wall) throw new Error(`Wall not found: ${id}`);
      Object.assign(wall, changes);
    }),
    deleteWall: (id) => get().execute('Delete wall', (draft) => {
      const wall = draft.walls.find((entry) => entry.id === id);
      if (!wall) throw new Error(`Wall not found: ${id}`);
      draft.walls = draft.walls.filter((entry) => entry.id !== id);
      draft.openings = draft.openings.filter((opening) => opening.wallId !== id);
      removeOrphanVertices(draft, [wall.startVertexId, wall.endVertexId]);
      draft.rooms = reconcileRooms(draft.rooms, draft);
    }),
    addOpening: (opening) => get().execute('Add opening', (draft) => { draft.openings.push(opening); }),
    updateOpening: (id, changes) => get().execute('Update opening', (draft) => {
      const opening = draft.openings.find((entry) => entry.id === id);
      if (!opening) throw new Error(`Opening not found: ${id}`);
      Object.assign(opening, changes);
    }),
    deleteOpening: (id) => get().execute('Delete opening', (draft) => {
      if (!draft.openings.some((entry) => entry.id === id)) throw new Error(`Opening not found: ${id}`);
      draft.openings = draft.openings.filter((entry) => entry.id !== id);
    }),
    addItem: (item) => get().execute('Add item', (draft) => { draft.items.push(item); }),
    updateItem: (id, changes) => get().execute('Update item', (draft) => {
      const item = draft.items.find((entry) => entry.id === id);
      if (!item) throw new Error(`Item not found: ${id}`);
      Object.assign(item, changes);
    }),
    toggleItemLock: (id) => get().execute('Toggle item lock', (draft) => {
      const item = draft.items.find((entry) => entry.id === id);
      if (!item) throw new Error(`Item not found: ${id}`);
      item.locked = !item.locked;
    }),
    deleteItem: (id) => get().execute('Delete item', (draft) => {
      if (!draft.items.some((entry) => entry.id === id)) throw new Error(`Item not found: ${id}`);
      draft.items = draft.items.filter((entry) => entry.id !== id);
    }),
    addAnnotation: (annotation) => get().execute('Add annotation', (draft) => {
      if (annotation.kind === 'label') draft.labels.push(annotation.value);
      else draft.dimensions.push(annotation.value);
    }),
    updateAnnotation: (kind, id, changes) => get().execute('Update annotation', (draft) => {
      const entries = kind === 'label' ? draft.labels : draft.dimensions;
      const annotation = entries.find((entry) => entry.id === id);
      if (!annotation) throw new Error(`Annotation not found: ${id}`);
      Object.assign(annotation, changes);
    }),
    deleteAnnotation: (kind, id) => get().execute('Delete annotation', (draft) => {
      const exists = kind === 'label' ? draft.labels.some((entry) => entry.id === id) : draft.dimensions.some((entry) => entry.id === id);
      if (!exists) throw new Error(`Annotation not found: ${id}`);
      if (kind === 'label') draft.labels = draft.labels.filter((entry) => entry.id !== id);
      else draft.dimensions = draft.dimensions.filter((entry) => entry.id !== id);
    }),
    addBackground: (background) => get().execute('Add background', (draft) => { draft.backgrounds.push(background); }),
    updateBackground: (id, changes) => get().execute('Update background', (draft) => {
      const background = draft.backgrounds.find((entry) => entry.id === id);
      if (!background) throw new Error(`Background not found: ${id}`);
      Object.assign(background, changes);
    }),
    deleteBackground: (id) => get().execute('Delete background', (draft) => {
      if (!draft.backgrounds.some((entry) => entry.id === id)) throw new Error(`Background not found: ${id}`);
      draft.backgrounds = draft.backgrounds.filter((entry) => entry.id !== id);
    }),
    addLayer: (layer) => get().execute('Add layer', (draft) => { draft.layers.push(layer); }),
    updateLayer: (id, changes) => get().execute('Update layer', (draft) => {
      const layer = draft.layers.find((entry) => entry.id === id);
      if (!layer) throw new Error(`Layer not found: ${id}`);
      Object.assign(layer, changes);
    }),
    deleteLayer: (id) => executeCommand('Delete layer', (draft) => {
      if (draft.layers.length === 1) throw new Error('A project must keep at least one layer');
      if (!draft.layers.some((entry) => entry.id === id)) throw new Error(`Layer not found: ${id}`);
      const walls = new Set(draft.walls.filter((wall) => wall.layerId === id).map((wall) => wall.id));
      const zones = new Set(draft.zones.filter((zone) => zone.geometry?.layerId === id).map((zone) => zone.id));
      draft.layers = draft.layers.filter((entry) => entry.id !== id);
      draft.vertices = draft.vertices.filter((entry) => entry.layerId !== id);
      draft.walls = draft.walls.filter((entry) => entry.layerId !== id);
      draft.openings = draft.openings.filter((entry) => !walls.has(entry.wallId) && entry.layerId !== id);
      draft.items = draft.items.filter((entry) => entry.layerId !== id);
      draft.labels = draft.labels.filter((entry) => entry.layerId !== id);
      draft.dimensions = draft.dimensions.filter((entry) => entry.layerId !== id);
      draft.backgrounds = draft.backgrounds.filter((entry) => entry.layerId !== id);
      draft.columns = draft.columns.filter((entry) => entry.layerId !== id);
      draft.beams = draft.beams.filter((entry) => entry.layerId !== id);
      draft.wiringPolylines = draft.wiringPolylines.filter((entry) => entry.layerId !== id);
      draft.slabs = draft.slabs.filter((entry) => entry.layerId !== id);
      draft.stairs = draft.stairs.filter((entry) => entry.layerId !== id);
      draft.railings = draft.railings.filter((entry) => entry.layerId !== id);
      draft.roofs = draft.roofs.filter((entry) => entry.layerId !== id);
      draft.rooms = draft.rooms.filter((entry) => entry.layerId !== id);
      for (const room of draft.rooms) {
        if (room.zoneId && zones.has(room.zoneId)) room.zoneId = null;
      }
      draft.zones = draft.zones.filter((entry) => !zones.has(entry.id));
      draft.guideLines = draft.guideLines.filter((entry) => entry.layerId !== id);
      draft.guidePoints = draft.guidePoints.filter((entry) => entry.layerId !== id);
      draft.leaders = draft.leaders.filter((entry) => entry.layerId !== id);
      draft.markers = draft.markers.filter((entry) => entry.layerId !== id);
      draft.revisionClouds = draft.revisionClouds.filter((entry) => entry.layerId !== id);
    }, true),
    updateSettings: (changes) => get().execute('Update project settings', (draft) => {
      if (changes.displayUnit !== undefined) draft.settings.displayUnit = changes.displayUnit;
      if (changes.displayPrecision !== undefined) Object.assign(draft.settings.displayPrecision, changes.displayPrecision);
      if (changes.grid) Object.assign(draft.settings.grid, changes.grid);
      if (changes.snap) Object.assign(draft.settings.snap, changes.snap);
      if (changes.proMode !== undefined) draft.settings.proMode = changes.proMode;
      if (changes.plotPreview !== undefined) draft.settings.plotPreview = changes.plotPreview;
      if (changes.lineWeights) Object.assign(draft.settings.lineWeights, changes.lineWeights);
      if (changes.site) Object.assign(draft.settings.site, changes.site);
    }),
    addDimensionStyle: (style) => get().execute('Add dimension style', (draft) => { draft.dimensionStyles.push(style); }),
    updateDimensionStyle: (id, changes) => get().execute('Update dimension style', (draft) => {
      const entry = draft.dimensionStyles.find((s) => s.id === id);
      if (!entry) throw new Error(`Dimension style not found: ${id}`);
      Object.assign(entry, changes);
    }),
    deleteDimensionStyle: (id) => get().execute('Delete dimension style', (draft) => {
      if (!draft.dimensionStyles.some((s) => s.id === id)) throw new Error(`Dimension style not found: ${id}`);
      draft.dimensionStyles = draft.dimensionStyles.filter((s) => s.id !== id);
    }),
    addLeader: (leader) => get().execute('Add leader', (draft) => { draft.leaders.push(leader); }),
    updateLeader: (id, changes) => get().execute('Update leader', (draft) => {
      const entry = draft.leaders.find((l) => l.id === id);
      if (!entry) throw new Error(`Leader not found: ${id}`);
      Object.assign(entry, changes);
    }),
    deleteLeader: (id) => get().execute('Delete leader', (draft) => {
      if (!draft.leaders.some((l) => l.id === id)) throw new Error(`Leader not found: ${id}`);
      draft.leaders = draft.leaders.filter((l) => l.id !== id);
    }),
    addMarker: (marker) => get().execute('Add marker', (draft) => { draft.markers.push(marker); }),
    updateMarker: (id, changes) => get().execute('Update marker', (draft) => {
      const entry = draft.markers.find((m) => m.id === id);
      if (!entry) throw new Error(`Marker not found: ${id}`);
      Object.assign(entry, changes as Record<string, unknown>);
    }),
    deleteMarker: (id) => get().execute('Delete marker', (draft) => {
      if (!draft.markers.some((m) => m.id === id)) throw new Error(`Marker not found: ${id}`);
      draft.markers = draft.markers.filter((m) => m.id !== id);
    }),
    addRevisionCloud: (cloud) => get().execute('Add revision cloud', (draft) => { draft.revisionClouds.push(cloud); }),
    updateRevisionCloud: (id, changes) => get().execute('Update revision cloud', (draft) => {
      const entry = draft.revisionClouds.find((r) => r.id === id);
      if (!entry) throw new Error(`Revision cloud not found: ${id}`);
      Object.assign(entry, changes);
    }),
    deleteRevisionCloud: (id) => get().execute('Delete revision cloud', (draft) => {
      if (!draft.revisionClouds.some((r) => r.id === id)) throw new Error(`Revision cloud not found: ${id}`);
      draft.revisionClouds = draft.revisionClouds.filter((r) => r.id !== id);
    }),
    reconcileRooms: () => get().execute('Reconcile rooms', (draft) => {
      draft.rooms = reconcileRooms(draft.rooms, draft);
    }),
    addGuideLine: (guideLine) => get().execute('Add guide line', (draft) => { draft.guideLines.push(guideLine); }),
    addGuidePoint: (guidePoint) => get().execute('Add guide point', (draft) => { draft.guidePoints.push(guidePoint); }),
    updateGuideLine: (id, changes) => get().execute('Update guide line', (draft) => {
      const gl = draft.guideLines.find((entry) => entry.id === id);
      if (!gl) throw new Error(`Guide line not found: ${id}`);
      Object.assign(gl, changes);
    }),
    updateGuidePoint: (id, changes) => get().execute('Update guide point', (draft) => {
      const gp = draft.guidePoints.find((entry) => entry.id === id);
      if (!gp) throw new Error(`Guide point not found: ${id}`);
      Object.assign(gp, changes);
    }),
    deleteGuideLine: (id) => get().execute('Delete guide line', (draft) => {
      if (!draft.guideLines.some((entry) => entry.id === id)) throw new Error(`Guide line not found: ${id}`);
      draft.guideLines = draft.guideLines.filter((entry) => entry.id !== id);
    }),
    deleteGuidePoint: (id) => get().execute('Delete guide point', (draft) => {
      if (!draft.guidePoints.some((entry) => entry.id === id)) throw new Error(`Guide point not found: ${id}`);
      draft.guidePoints = draft.guidePoints.filter((entry) => entry.id !== id);
    }),
    addColumn: (column) => get().execute('Add column', (draft) => { draft.columns.push(column); }),
    updateColumn: (id, changes) => get().execute('Update column', (draft) => {
      const column = draft.columns.find((entry) => entry.id === id);
      if (!column) throw new Error(`Column not found: ${id}`);
      Object.assign(column, changes as Record<string, unknown>);
    }),
    deleteColumn: (id) => get().execute('Delete column', (draft) => {
      if (!draft.columns.some((entry) => entry.id === id)) throw new Error(`Column not found: ${id}`);
      draft.columns = draft.columns.filter((entry) => entry.id !== id);
    }),
    addBeam: (beam) => get().execute('Add beam', (draft) => { draft.beams.push(beam); }),
    updateBeam: (id, changes) => get().execute('Update beam', (draft) => {
      const beam = draft.beams.find((entry) => entry.id === id);
      if (!beam) throw new Error(`Beam not found: ${id}`);
      Object.assign(beam, changes);
    }),
    deleteBeam: (id) => get().execute('Delete beam', (draft) => {
      if (!draft.beams.some((entry) => entry.id === id)) throw new Error(`Beam not found: ${id}`);
      draft.beams = draft.beams.filter((entry) => entry.id !== id);
    }),
    addWiringPolyline: (polyline) => get().execute('Add wiring polyline', (draft) => { draft.wiringPolylines.push(polyline); }),
    updateWiringPolyline: (id, changes) => get().execute('Update wiring polyline', (draft) => {
      const polyline = draft.wiringPolylines.find((entry) => entry.id === id);
      if (!polyline) throw new Error(`Wiring polyline not found: ${id}`);
      Object.assign(polyline, changes);
    }),
    deleteWiringPolyline: (id) => get().execute('Delete wiring polyline', (draft) => {
      if (!draft.wiringPolylines.some((entry) => entry.id === id)) throw new Error(`Wiring polyline not found: ${id}`);
      draft.wiringPolylines = draft.wiringPolylines.filter((entry) => entry.id !== id);
    }),
    addSlab: (slab) => {
      assertSlabGeometry(slab);
      get().execute('Add slab', (draft) => { draft.slabs.push(slab); });
    },
    updateSlab: (id, changes) => {
      const slab = get().document.slabs.find((entry) => entry.id === id);
      if (!slab) throw new Error(`Slab not found: ${id}`);
      if ('vertices' in changes || 'openings' in changes) {
        assertSlabGeometry({ ...slab, ...changes });
      }
      get().execute('Update slab', (draft) => {
        const draftSlab = draft.slabs.find((entry) => entry.id === id);
        if (!draftSlab) throw new Error(`Slab not found: ${id}`);
        Object.assign(draftSlab, changes);
      });
    },
    deleteSlab: (id) => get().execute('Delete slab', (draft) => {
      if (!draft.slabs.some((entry) => entry.id === id)) throw new Error(`Slab not found: ${id}`);
      draft.slabs = draft.slabs.filter((entry) => entry.id !== id);
    }),
    addSlabOpening: (slabId, vertices) => {
      const slab = get().document.slabs.find((entry) => entry.id === slabId);
      if (!slab) throw new Error(`Slab not found: ${slabId}`);
      assertSlabGeometry({ ...slab, openings: [...slab.openings, vertices] });
      get().execute('Add slab opening', (draft) => {
        const draftSlab = draft.slabs.find((entry) => entry.id === slabId);
        if (!draftSlab) throw new Error(`Slab not found: ${slabId}`);
        draftSlab.openings.push(vertices.map((point) => ({ ...point })));
      });
    },
    deleteSlabOpening: (slabId, index) => get().execute('Delete slab opening', (draft) => {
      const slab = draft.slabs.find((entry) => entry.id === slabId);
      if (!slab) throw new Error(`Slab not found: ${slabId}`);
      if (!Number.isInteger(index) || index < 0 || index >= slab.openings.length) throw new Error(`Slab opening not found: ${index}`);
      slab.openings.splice(index, 1);
    }),
    addStair: (stair) => get().execute('Add stair', (draft) => { draft.stairs.push(stair); }),
    updateStair: (id, changes) => get().execute('Update stair', (draft) => {
      const stair = draft.stairs.find((entry) => entry.id === id);
      if (!stair) throw new Error(`Stair not found: ${id}`);
      Object.assign(stair, changes);
    }),
    deleteStair: (id) => get().execute('Delete stair', (draft) => {
      if (!draft.stairs.some((entry) => entry.id === id)) throw new Error(`Stair not found: ${id}`);
      draft.stairs = draft.stairs.filter((entry) => entry.id !== id);
    }),
    addRailing: (railing) => get().execute('Add railing', (draft) => { draft.railings.push(railing); }),
    updateRailing: (id, changes) => get().execute('Update railing', (draft) => {
      const railing = draft.railings.find((entry) => entry.id === id);
      if (!railing) throw new Error(`Railing not found: ${id}`);
      Object.assign(railing, changes);
    }),
    deleteRailing: (id) => get().execute('Delete railing', (draft) => {
      if (!draft.railings.some((entry) => entry.id === id)) throw new Error(`Railing not found: ${id}`);
      draft.railings = draft.railings.filter((entry) => entry.id !== id);
    }),
    addRoof: (roof) => {
      assertSimpleRegion('Roof boundary is invalid', roof.vertices);
      get().execute('Add roof', (draft) => { draft.roofs.push(roof); });
    },
    updateRoof: (id, changes) => {
      const roof = get().document.roofs.find((entry) => entry.id === id);
      if (!roof) throw new Error(`Roof not found: ${id}`);
      if ('vertices' in changes && changes.vertices) {
        assertSimpleRegion('Roof boundary is invalid', changes.vertices);
      }
      get().execute('Update roof', (draft) => {
        const draftRoof = draft.roofs.find((entry) => entry.id === id);
        if (!draftRoof) throw new Error(`Roof not found: ${id}`);
        Object.assign(draftRoof, changes);
      });
    },
    deleteRoof: (id) => get().execute('Delete roof', (draft) => {
      if (!draft.roofs.some((entry) => entry.id === id)) throw new Error(`Roof not found: ${id}`);
      draft.roofs = draft.roofs.filter((entry) => entry.id !== id);
    }),
    addZone: (zone) => {
      if (zone.geometry) assertSimpleRegion('Zone boundary is invalid', zone.geometry.vertices);
      get().execute('Add zone', (draft) => { draft.zones.push(zone); });
    },
    updateZone: (id, changes) => {
      const zone = get().document.zones.find((entry) => entry.id === id);
      if (!zone) throw new Error(`Zone not found: ${id}`);
      const geometry = changes.geometry === undefined ? zone.geometry : changes.geometry;
      if (geometry) assertSimpleRegion('Zone boundary is invalid', geometry.vertices);
      get().execute('Update zone', (draft) => {
        const draftZone = draft.zones.find((entry) => entry.id === id);
        if (!draftZone) throw new Error(`Zone not found: ${id}`);
        Object.assign(draftZone, changes);
      });
    },
    deleteZone: (id) => get().execute('Delete zone', (draft) => {
      if (!draft.zones.some((entry) => entry.id === id)) throw new Error(`Zone not found: ${id}`);
      draft.zones = draft.zones.filter((entry) => entry.id !== id);
      for (const room of draft.rooms) {
        if (room.zoneId === id) room.zoneId = null;
      }
    }),
    addSitePad: (pad) => {
      const current = get().document;
      if (documentHasId(current, pad.id)) throw new Error(`Project entity ID already exists: ${pad.id}`);
      assertSimpleRegion('Site pad boundary is invalid', pad.vertices);
      get().execute('Add site pad', (draft) => { draft.settings.site.flatPads.push(pad); });
    },
    updateSitePad: (id, changes) => {
      uniqueSitePad(get().document, id);
      if ('vertices' in changes && changes.vertices) {
        assertSimpleRegion('Site pad boundary is invalid', changes.vertices);
      }
      get().execute('Update site pad', (draft) => {
        const matches = draft.settings.site.flatPads.filter((entry) => entry.id === id);
        if (matches.length !== 1) throw new Error(matches.length === 0 ? `Site pad not found: ${id}` : `Site pad ID is ambiguous: ${id}`);
        Object.assign(matches[0], changes);
      });
    },
    deleteSitePad: (id) => {
      uniqueSitePad(get().document, id);
      get().execute('Delete site pad', (draft) => {
        const matches = draft.settings.site.flatPads.filter((entry) => entry.id === id);
        if (matches.length !== 1) throw new Error(matches.length === 0 ? `Site pad not found: ${id}` : `Site pad ID is ambiguous: ${id}`);
        draft.settings.site.flatPads.splice(draft.settings.site.flatPads.indexOf(matches[0]), 1);
      });
    },
    addLevel: (level) => get().execute('Add level', (draft) => { draft.levels.push(level); }),
    updateLevel: (id, changes) => get().execute('Update level', (draft) => {
      const level = draft.levels.find((entry) => entry.id === id);
      if (!level) throw new Error(`Level not found: ${id}`);
      Object.assign(level, changes);
    }),
    deleteLevel: (id) => get().execute('Delete level', (draft) => {
      if (!draft.levels.some((entry) => entry.id === id)) throw new Error(`Level not found: ${id}`);
      if (draft.layers.some((layer) => layer.levelId === id)) throw new Error('Cannot delete a level that has associated layers. Move or delete the layers first.');
      draft.levels = draft.levels.filter((entry) => entry.id !== id);
    }),
    copyEntitiesToLevel: (sourceLayerId, targetLevelId) => {
      const current = get();
      const sourceLayer = current.document.layers.find((l) => l.id === sourceLayerId);
      if (!sourceLayer) throw new Error(`Source layer not found: ${sourceLayerId}`);
      if (!current.document.levels.some((l) => l.id === targetLevelId)) throw new Error(`Target level not found: ${targetLevelId}`);
      if (current.document.layers.length >= PROJECT_COLLECTION_LIMITS.layers) throw new Error(`Project exceeds the ${PROJECT_COLLECTION_LIMITS.layers.toLocaleString('en-US')} layers limit.`);
      const newLayerId = createId();
      current.execute('Copy entities to level', (draft) => {
        const newLayer = {
          id: newLayerId, levelId: targetLevelId,
          name: `${sourceLayer.name} (copy)`, elevation: 0,
          height: sourceLayer.height, visible: true, locked: false,
        };
        draft.layers.push(newLayer);
        const vertexMap = new Map<string, string>();
        for (const v of draft.vertices.filter((entry) => entry.layerId === sourceLayerId)) {
          const newId = createId(); vertexMap.set(v.id, newId);
          draft.vertices.push({ ...v, id: newId, layerId: newLayerId });
        }
        const wallMap = new Map<string, string>();
        for (const w of draft.walls.filter((entry) => entry.layerId === sourceLayerId)) {
          const newId = createId(); wallMap.set(w.id, newId);
          draft.walls.push({ ...w, id: newId, layerId: newLayerId,
            startVertexId: vertexMap.get(w.startVertexId) ?? w.startVertexId,
            endVertexId: vertexMap.get(w.endVertexId) ?? w.endVertexId });
        }
        for (const o of draft.openings.filter((entry) => entry.layerId === sourceLayerId)) {
          draft.openings.push({ ...o, id: createId(), layerId: newLayerId,
            wallId: wallMap.get(o.wallId) ?? o.wallId });
        }
        for (const item of draft.items.filter((entry) => entry.layerId === sourceLayerId)) {
          draft.items.push({ ...item, id: createId(), layerId: newLayerId });
        }
        for (const slab of draft.slabs.filter((entry) => entry.layerId === sourceLayerId)) {
          draft.slabs.push({
            ...slab,
            id: createId(),
            layerId: newLayerId,
            vertices: slab.vertices.map((point) => ({ ...point })),
            openings: slab.openings.map((ring) => ring.map((point) => ({ ...point }))),
          });
        }
        for (const zone of draft.zones.filter((entry) => entry.geometry?.layerId === sourceLayerId)) {
          draft.zones.push({
            ...zone,
            id: createId(),
            geometry: {
              layerId: newLayerId,
              vertices: zone.geometry!.vertices.map((point) => ({ ...point })),
            },
          });
        }
      });
      return newLayerId;
    },
    offsetWall: (wallId, distance) => {
      const current = get();
      const wall = current.document.walls.find((w) => w.id === wallId);
      if (!wall) throw new Error(`Wall not found: ${wallId}`);
      const layer = current.document.layers.find((entry) => entry.id === wall.layerId);
      if (layer?.locked) throw new Error('Unlock the layer before editing its entities.');
      const mutations = offsetWallComputation(current.document, wallId, distance);
      current.execute('Offset wall', (draft) => {
        applyTopologyMutations(draft, mutations);
        draft.rooms = reconcileRooms(draft.rooms, draft);
        const affected = new Set<string>([wallId, wall.startVertexId, wall.endVertexId, ...mutations.updateVertices.map((v) => v.id)]);
        applyConstraintsAfterMove(draft, affected);
      });
    },
    trimWall: (wallToTrimId, cuttingWallId, trimEnd) => {
      const current = get();
      const wall = current.document.walls.find((w) => w.id === wallToTrimId);
      if (!wall) throw new Error(`Wall not found: ${wallToTrimId}`);
      const layer = current.document.layers.find((entry) => entry.id === wall.layerId);
      if (layer?.locked) throw new Error('Unlock the layer before editing its entities.');
      const mutations = trimWallComputation(current.document, wallToTrimId, cuttingWallId, trimEnd);
      current.execute('Trim wall', (draft) => {
        applyTopologyMutations(draft, mutations);
        draft.rooms = reconcileRooms(draft.rooms, draft);
        const affected = new Set<string>([wallToTrimId, cuttingWallId, ...mutations.updateVertices.map((v) => v.id), ...mutations.addVertices.map((v) => v.id)]);
        applyConstraintsAfterMove(draft, affected);
      });
    },
    extendWall: (wallToExtendId, targetWallId, extendEnd) => {
      const current = get();
      const wall = current.document.walls.find((w) => w.id === wallToExtendId);
      if (!wall) throw new Error(`Wall not found: ${wallToExtendId}`);
      const layer = current.document.layers.find((entry) => entry.id === wall.layerId);
      if (layer?.locked) throw new Error('Unlock the layer before editing its entities.');
      const mutations = extendWallComputation(current.document, wallToExtendId, targetWallId, extendEnd);
      current.execute('Extend wall', (draft) => {
        applyTopologyMutations(draft, mutations);
        draft.rooms = reconcileRooms(draft.rooms, draft);
        const affected = new Set<string>([wallToExtendId, targetWallId, ...mutations.updateVertices.map((v) => v.id)]);
        applyConstraintsAfterMove(draft, affected);
      });
    },
    filletWalls: (wallId1, wallId2, radius) => {
      const current = get();
      const wall1 = current.document.walls.find((w) => w.id === wallId1);
      const wall2 = current.document.walls.find((w) => w.id === wallId2);
      if (!wall1 || !wall2) throw new Error('Wall not found');
      const layer1 = current.document.layers.find((entry) => entry.id === wall1.layerId);
      const layer2 = current.document.layers.find((entry) => entry.id === wall2.layerId);
      if (layer1?.locked || layer2?.locked) throw new Error('Unlock the layer before editing its entities.');
      const mutations = filletWallsComputation(current.document, wallId1, wallId2, radius);
      current.execute('Fillet walls', (draft) => {
        applyTopologyMutations(draft, mutations);
        draft.rooms = reconcileRooms(draft.rooms, draft);
        const affected = new Set<string>([wallId1, wallId2, ...mutations.updateVertices.map((v) => v.id), ...mutations.addVertices.map((v) => v.id)]);
        applyConstraintsAfterMove(draft, affected);
      });
    },
    chamferWalls: (wallId1, wallId2, distance1, distance2) => {
      const current = get();
      const wall1 = current.document.walls.find((w) => w.id === wallId1);
      const wall2 = current.document.walls.find((w) => w.id === wallId2);
      if (!wall1 || !wall2) throw new Error('Wall not found');
      const layer1 = current.document.layers.find((entry) => entry.id === wall1.layerId);
      const layer2 = current.document.layers.find((entry) => entry.id === wall2.layerId);
      if (layer1?.locked || layer2?.locked) throw new Error('Unlock the layer before editing its entities.');
      const mutations = chamferWallsComputation(current.document, wallId1, wallId2, distance1, distance2);
      current.execute('Chamfer walls', (draft) => {
        applyTopologyMutations(draft, mutations);
        draft.rooms = reconcileRooms(draft.rooms, draft);
        const affected = new Set<string>([wallId1, wallId2, ...mutations.updateVertices.map((v) => v.id), ...mutations.addVertices.map((v) => v.id)]);
        applyConstraintsAfterMove(draft, affected);
      });
    },
    linearArrayWalls: (wallIds, direction, spacing, count) => {
      const current = get();
      for (const wid of wallIds) {
        const w = current.document.walls.find((wall) => wall.id === wid);
        if (!w) throw new Error(`Wall not found: ${wid}`);
        const layer = current.document.layers.find((entry) => entry.id === w.layerId);
        if (layer?.locked) throw new Error('Unlock the layer before editing its entities.');
      }
      const mutations = linearArrayComputation(current.document, wallIds, direction, spacing, count);
      current.execute('Linear array', (draft) => {
        applyTopologyMutations(draft, mutations);
        draft.rooms = reconcileRooms(draft.rooms, draft);
        const affected = new Set<string>([...wallIds, ...mutations.addWalls.map((w) => w.id), ...mutations.addVertices.map((v) => v.id)]);
        applyConstraintsAfterMove(draft, affected);
      });
    },
    polarArrayWalls: (wallIds, center, angleStepDeg, count) => {
      const current = get();
      for (const wid of wallIds) {
        const w = current.document.walls.find((wall) => wall.id === wid);
        if (!w) throw new Error(`Wall not found: ${wid}`);
        const layer = current.document.layers.find((entry) => entry.id === w.layerId);
        if (layer?.locked) throw new Error('Unlock the layer before editing its entities.');
      }
      const mutations = polarArrayComputation(current.document, wallIds, center, angleStepDeg, count);
      current.execute('Polar array', (draft) => {
        applyTopologyMutations(draft, mutations);
        draft.rooms = reconcileRooms(draft.rooms, draft);
        const affected = new Set<string>([...wallIds, ...mutations.addWalls.map((w) => w.id), ...mutations.addVertices.map((v) => v.id)]);
        applyConstraintsAfterMove(draft, affected);
      });
    },
    addSheet: (sheet) => get().execute('Add sheet', (draft) => { draft.sheets.push(sheet); }),
    updateSheet: (id, changes) => get().execute('Update sheet', (draft) => {
      const sheet = draft.sheets.find((entry) => entry.id === id);
      if (!sheet) throw new Error(`Sheet not found: ${id}`);
      Object.assign(sheet, changes);
    }),
    deleteSheet: (id) => get().execute('Delete sheet', (draft) => {
      if (!draft.sheets.some((entry) => entry.id === id)) throw new Error(`Sheet not found: ${id}`);
      draft.sheets = draft.sheets.filter((entry) => entry.id !== id);
    }),
    addSectionLine: (sectionLine) => get().execute('Add section line', (draft) => { draft.sectionLines.push(sectionLine); }),
    updateSectionLine: (id, changes) => get().execute('Update section line', (draft) => {
      const entry = draft.sectionLines.find((s) => s.id === id);
      if (!entry) throw new Error(`Section line not found: ${id}`);
      Object.assign(entry, changes);
    }),
    deleteSectionLine: (id) => get().execute('Delete section line', (draft) => {
      if (!draft.sectionLines.some((s) => s.id === id)) throw new Error(`Section line not found: ${id}`);
      draft.sectionLines = draft.sectionLines.filter((s) => s.id !== id);
    }),
    addElevation: (elevation) => get().execute('Add elevation', (draft) => { draft.elevations.push(elevation); }),
    updateElevation: (id, changes) => get().execute('Update elevation', (draft) => {
      const entry = draft.elevations.find((e) => e.id === id);
      if (!entry) throw new Error(`Elevation not found: ${id}`);
      Object.assign(entry, changes);
    }),
    deleteElevation: (id) => get().execute('Delete elevation', (draft) => {
      if (!draft.elevations.some((e) => e.id === id)) throw new Error(`Elevation not found: ${id}`);
      draft.elevations = draft.elevations.filter((e) => e.id !== id);
    }),
    addDesignOptionSet: (set) => get().execute('Add design option set', (draft) => {
      draft.designOptionSets.push(set);
    }),
    updateDesignOptionSet: (id, changes) => get().execute('Update design option set', (draft) => {
      const entry = draft.designOptionSets.find((s) => s.id === id);
      if (!entry) throw new Error(`Design option set not found: ${id}`);
      Object.assign(entry, changes);
    }),
    deleteDesignOptionSet: (id) => get().execute('Delete design option set', (draft) => {
      if (!draft.designOptionSets.some((s) => s.id === id)) throw new Error(`Design option set not found: ${id}`);
      draft.designOptionSets = draft.designOptionSets.filter((s) => s.id !== id);
      draft.designOptionEntities = draft.designOptionEntities.filter((e) => e.optionSetId !== id);
    }),
    setActiveOption: (optionSetId, optionId) => get().execute('Set active option', (draft) => {
      const set = draft.designOptionSets.find((s) => s.id === optionSetId);
      if (!set) throw new Error(`Design option set not found: ${optionSetId}`);
      if (!set.options.some((o) => o.id === optionId)) throw new Error(`Option not found: ${optionId}`);
      for (const option of set.options) {
        option.isActive = option.id === optionId;
      }
    }),
    addDesignOptionEntity: (entity) => get().execute('Assign entity to option', (draft) => {
      draft.designOptionEntities.push(entity);
    }),
    removeDesignOptionEntity: (entityId) => get().execute('Unassign entity from option', (draft) => {
      if (!draft.designOptionEntities.some((e) => e.entityId === entityId)) throw new Error(`Entity assignment not found: ${entityId}`);
      draft.designOptionEntities = draft.designOptionEntities.filter((e) => e.entityId !== entityId);
    }),
    addSnapshot: (snapshot) => get().execute('Add snapshot', (draft) => {
      if (draft.snapshots.length >= MAX_SNAPSHOTS) {
        throw new Error(`Cannot exceed ${MAX_SNAPSHOTS} snapshots.`);
      }
      const newBytes = new TextEncoder().encode(snapshot.documentJson).length;
      if (newBytes > MAX_SNAPSHOT_PAYLOAD_BYTES) {
        throw new Error(`Snapshot payload (${newBytes} bytes) exceeds the ${MAX_SNAPSHOT_PAYLOAD_BYTES} byte limit.`);
      }
      const aggregateBytes = draft.snapshots.reduce((sum, s) => sum + new TextEncoder().encode(s.documentJson).length, 0);
      if (aggregateBytes + newBytes > MAX_SNAPSHOT_AGGREGATE_BYTES) {
        throw new Error(`Aggregate snapshot payload exceeds the ${MAX_SNAPSHOT_AGGREGATE_BYTES} byte limit.`);
      }
      draft.snapshots.push(snapshot);
    }),
    deleteSnapshot: (id) => get().execute('Delete snapshot', (draft) => {
      if (!draft.snapshots.some((s) => s.id === id)) throw new Error(`Snapshot not found: ${id}`);
      draft.snapshots = draft.snapshots.filter((s) => s.id !== id);
    }),
    restoreSnapshot: (snapshotId) => {
      const current = get();
      const snapshot = current.document.snapshots.find((s) => s.id === snapshotId);
      if (!snapshot) throw new Error(`Snapshot not found: ${snapshotId}`);
      current.execute(`Restore snapshot: ${snapshot.name}`, (draft) => {
        // Normalize legacy recursively nested snapshot payloads
        const raw = JSON.parse(snapshot.documentJson);
        const { snapshots: _snapshots, ...noSnapshots } = raw as Record<string, unknown>;
    void _snapshots;
        const restored = validateProjectDocument(noSnapshots);
        const before = {
          id: draft.id,
          snapshots: draft.snapshots,
          metadata: {
            ...draft.metadata,
            updatedAt: new Date().toISOString(),
          },
        };
        Object.assign(draft, restored);
        // Preserve destination identity and snapshot history
        draft.id = before.id;
        draft.snapshots = before.snapshots;
        draft.metadata = before.metadata;
      });
    },
    addConstraint: (constraint) => get().execute('Add constraint', (draft) => {
      // Validate that referenced entities exist
      const entityExists = (id: string): boolean =>
        draft.vertices.some((v) => v.id === id) || draft.walls.some((w) => w.id === id);
      if (!entityExists(constraint.entityIdA)) {
        throw new Error(`Constraint references nonexistent entity: ${constraint.entityIdA}`);
      }
      if (constraint.entityIdB !== null && !entityExists(constraint.entityIdB)) {
        throw new Error(`Constraint references nonexistent entity: ${constraint.entityIdB}`);
      }
      if (constraint.entityIdC !== null && !entityExists(constraint.entityIdC)) {
        throw new Error(`Constraint references nonexistent entity: ${constraint.entityIdC}`);
      }
      draft.constraints.push(constraint);
    }),
    updateConstraint: (id, changes) => get().execute('Update constraint', (draft) => {
      const entry = draft.constraints.find((c) => c.id === id);
      if (!entry) throw new Error(`Constraint not found: ${id}`);
      Object.assign(entry, changes);
    }),
    deleteConstraint: (id) => get().execute('Delete constraint', (draft) => {
      if (!draft.constraints.some((c) => c.id === id)) throw new Error(`Constraint not found: ${id}`);
      draft.constraints = draft.constraints.filter((c) => c.id !== id);
    }),
    setDimensionLength: (dimensionId, targetLength) => {
      const current = get();
      const dimension = current.document.dimensions.find((d) => d.id === dimensionId);
      if (!dimension) throw new Error(`Dimension not found: ${dimensionId}`);
      const moves = computeDimensionGeometryEdit(current.document, dimension, targetLength);
      if (!moves) throw new Error('This dimension has no geometry references to edit.');
      current.execute('Set dimension length', (draft) => {
        const moveMap = new Map(moves.map((m) => [m.id, m]));
        for (const vertex of draft.vertices) {
          const move = moveMap.get(vertex.id);
          if (move) { vertex.x = move.x; vertex.y = move.y; }
        }
        // Update the dimension's end point to match the new geometry.
        const updatedDimension = draft.dimensions.find((d) => d.id === dimensionId);
        if (updatedDimension) {
          if (updatedDimension.refEndKind === 'vertex' && updatedDimension.refEndId) {
            const v = draft.vertices.find((vertex) => vertex.id === updatedDimension.refEndId);
            if (v) { updatedDimension.end.x = v.x; updatedDimension.end.y = v.y; }
          } else if (updatedDimension.refEndKind === 'wall' && updatedDimension.refEndId && updatedDimension.refEndParam !== null) {
            const wall = draft.walls.find((w) => w.id === updatedDimension.refEndId);
            if (wall) {
              const s = draft.vertices.find((vertex) => vertex.id === wall.startVertexId);
              const e = draft.vertices.find((vertex) => vertex.id === wall.endVertexId);
              if (s && e) {
                const wallLength = distance(s, e);
                const pos = pointAtWallOffset(s, e, updatedDimension.refEndParam * wallLength, wall);
                updatedDimension.end.x = pos.x; updatedDimension.end.y = pos.y;
              }
            }
          }
        }
        draft.rooms = reconcileRooms(draft.rooms, draft);
        // Re-solve constraints after the geometry move.
        const affected = new Set<string>(moves.map((m) => m.id));
        applyConstraintsAfterMove(draft, affected);
      });
    },
    });
  });
}
