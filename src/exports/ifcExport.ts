/**
 * Bounded IFC2x3 subset exporter.
 * Generates IFC-SPF (STEP physical file) for walls, slabs, doors, windows,
 * columns, beams, stairs, roofs, and spaces.
 *
 * Written as a bounded same-origin exporter — no WASM, no dependencies,
 * no runtime fetches. CSP-safe under script-src 'self' and worker-src 'self'.
 */
import type { ProjectDocument } from '../domain/model';
import { distance } from '../geometry/vector';
import { validateSimpleNonzeroRing } from '../geometry/regionGeometry';

// ── ID allocation ──────────────────────────────────────────────
// Store IDs as integers internally; format #N in a single function.
let ifcIdCounter = 1;

function nextId(): number {
  return ifcIdCounter++;
}

function resetIdCounter(): void {
  ifcIdCounter = 1;
}

/** Format an integer ID as the IFC #N reference string. */
function fmtId(id: number): string {
  return `#${id}`;
}

// ── Number formatting ──────────────────────────────────────────

function fin(value: number): string {
  return value.toFixed(6);
}

// ── STEP string escaping ───────────────────────────────────────

/** Escape a string for IFC-SPF: double apostrophes, reject controls. */
function ifcString(value: string): string {
  return `'${escapeStepString(value)}'`;
}

/**
 * Escape a value for STEP string literals.
 * Prohibited: NUL (U+0000) and control characters (U+0001–U+001F) except
 * tab (U+0009).  Apostrophes are doubled per STEP encoding.
 */
function escapeStepString(raw: string): string {
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code === 0) {
      throw new Error('IFC string contains NUL byte');
    }
    if (code < 0x20 && code !== 0x09) {
      throw new Error(
        `IFC string contains control character U+${code.toString(16).padStart(4, '0')}`,
      );
    }
  }
  return raw.replace(/'/g, "''");
}

// ── Data interfaces (IDs are plain numbers) ────────────────────

interface IfcEntity {
  id: number;
}

interface IfcProject extends IfcEntity {
  name: string;
  ownerHistory: number;
  representationContext: number;
  units: number;
}

interface IfcSite extends IfcEntity {
  name: string;
  refLatitude: number;
  refLongitude: number;
  refElevation: number;
  compositionType: string;
}

interface IfcBuilding extends IfcEntity {
  name: string;
  compositionType: string;
  elevationOfRefHeight: number;
}

interface IfcBuildingStorey extends IfcEntity {
  name: string;
  elevation: number;
}

interface IfcWall extends IfcEntity {
  name: string;
  startX: number; startY: number;
  endX: number; endY: number;
  height: number;
  thickness: number;
  elevation: number;
}

interface IfcSlab extends IfcEntity {
  name: string;
  vertices: { x: number; y: number }[];
  openings: { x: number; y: number }[][];
  thickness: number;
  elevation: number;
}

interface IfcDoor extends IfcEntity {
  name: string;
  x: number; y: number;
  width: number; height: number;
  wallId?: string;
}

interface IfcWindow extends IfcEntity {
  name: string;
  x: number; y: number;
  width: number; height: number;
  wallId?: string;
}

interface IfcColumn extends IfcEntity {
  name: string;
  x: number; y: number;
  width: number; depth: number;
  height: number;
}

interface IfcBeam extends IfcEntity {
  name: string;
  startX: number; startY: number;
  endX: number; endY: number;
  width: number; depth: number;
}

interface IfcStair extends IfcEntity {
  name: string;
  startX: number; startY: number;
  endX: number; endY: number;
  width: number;
}

interface IfcRoof extends IfcEntity {
  name: string;
  vertices: { x: number; y: number }[];
  roofType: string;
  elevation: number;
  pitch: number;
}

interface IfcSpace extends IfcEntity {
  name: string;
  longName: string;
  vertices: { x: number; y: number }[];
  elevation: number;
}

// ── Main export ────────────────────────────────────────────────

/**
 * Export a ProjectDocument to IFC2x3 SPF format.
 * Returns the IFC file content as a string.
 */
export function exportToIfc(document: ProjectDocument): string {
  resetIdCounter();
  const lines: string[] = [];
  const p = (line: string) => lines.push(line);

  // ISO-10303-21 header
  p('ISO-10303-21;');
  p('HEADER;');
  p(`FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');`);
  p(`FILE_NAME('${document.metadata.name.replace(/'/g, "''")}.ifc','${document.metadata.updatedAt}',('Floor Plannito'),('Floor Plannito'),'IFC2x3 Platform','Floor Plannito','');`);
  p(`FILE_SCHEMA(('IFC2X3'));`);
  p('ENDSEC;');
  p('DATA;');

  // Collect entities
  const project: IfcProject = {
    id: nextId(),
    name: document.metadata.name,
    ownerHistory: 0,
    representationContext: 0,
    units: 0,
  };

  const defaultSite: IfcSite = {
    id: nextId(),
    name: 'Default Site',
    refLatitude: 0,
    refLongitude: 0,
    refElevation: 0,
    compositionType: 'ELEMENT',
  };

  const defaultBuilding: IfcBuilding = {
    id: nextId(),
    name: document.metadata.name,
    compositionType: 'ELEMENT',
    elevationOfRefHeight: 0,
  };

  // Collect storeys from levels
  const storeys: IfcBuildingStorey[] = [];
  for (const level of document.levels) {
    storeys.push({
      id: nextId(),
      name: level.name,
      elevation: level.datumElevation,
    });
  }

  // If no levels, create a default storey
  if (storeys.length === 0) {
    storeys.push({
      id: nextId(),
      name: 'Ground Floor',
      elevation: 0,
    });
  }

  // Get the first layer's elevation for default positioning
  const defaultLayerElevation = document.layers.length > 0 ? document.layers[0].elevation : 0;

  // Resolve the elevation of the layer that owns each entity. Falls back to
  // defaultLayerElevation when the layer is missing (matches wall behaviour).
  const layerElevationById = new Map<string, number>();
  for (const layer of document.layers) layerElevationById.set(layer.id, layer.elevation);
  const owningLayerElevation = (layerId: string): number => layerElevationById.get(layerId) ?? defaultLayerElevation;

  // Collect walls
  const walls: IfcWall[] = [];
  for (const wall of document.walls) {
    const startV = document.vertices.find((v) => v.id === wall.startVertexId);
    const endV = document.vertices.find((v) => v.id === wall.endVertexId);
    if (!startV || !endV) continue;
    walls.push({
      id: nextId(),
      name: `Wall ${walls.length + 1}`,
      startX: startV.x, startY: startV.y,
      endX: endV.x, endY: endV.y,
      height: wall.height,
      thickness: wall.thickness,
      elevation: defaultLayerElevation,
    });
  }

  // Collect slabs
  const slabs: IfcSlab[] = [];
  for (const slab of document.slabs) {
    slabs.push({
      id: nextId(),
      name: `Slab ${slabs.length + 1}`,
      vertices: slab.vertices,
      openings: slab.openings,
      thickness: slab.thickness,
      elevation: owningLayerElevation(slab.layerId) + slab.elevation,
    });
  }

  // Collect doors
  const doors: IfcDoor[] = [];
  for (const opening of document.openings) {
    if (opening.kind !== 'door') continue;
    const wall = document.walls.find((w) => w.id === opening.wallId);
    if (!wall) continue;
    const startV = document.vertices.find((v) => v.id === wall.startVertexId);
    const endV = document.vertices.find((v) => v.id === wall.endVertexId);
    if (!startV || !endV) continue;
    const wallLen = distance(startV, endV);
    const t = wallLen > 0 ? opening.offset / wallLen : 0;
    doors.push({
      id: nextId(),
      name: `Door ${doors.length + 1}`,
      x: startV.x + (endV.x - startV.x) * t,
      y: startV.y + (endV.y - startV.y) * t,
      width: opening.width,
      height: opening.height,
      wallId: wall.id,
    });
  }

  // Collect windows
  const windows: IfcWindow[] = [];
  for (const opening of document.openings) {
    if (opening.kind !== 'window') continue;
    const wall = document.walls.find((w) => w.id === opening.wallId);
    if (!wall) continue;
    const startV = document.vertices.find((v) => v.id === wall.startVertexId);
    const endV = document.vertices.find((v) => v.id === wall.endVertexId);
    if (!startV || !endV) continue;
    const wallLen = distance(startV, endV);
    const t = wallLen > 0 ? opening.offset / wallLen : 0;
    windows.push({
      id: nextId(),
      name: `Window ${windows.length + 1}`,
      x: startV.x + (endV.x - startV.x) * t,
      y: startV.y + (endV.y - startV.y) * t,
      width: opening.width,
      height: opening.height,
      wallId: wall.id,
    });
  }

  // Collect columns
  const columns: IfcColumn[] = [];
  for (const column of document.columns) {
    columns.push({
      id: nextId(),
      name: `Column ${columns.length + 1}`,
      x: column.shape === 'rectangular' ? column.x : column.x,
      y: column.shape === 'rectangular' ? column.y : column.y,
      width: column.shape === 'rectangular' ? column.width : column.radius * 2,
      depth: column.shape === 'rectangular' ? column.depth : column.radius * 2,
      height: column.shape === 'rectangular' ? column.height : column.height,
    });
  }

  // Collect beams
  const beams: IfcBeam[] = [];
  for (const beam of document.beams) {
    beams.push({
      id: nextId(),
      name: `Beam ${beams.length + 1}`,
      startX: beam.startX, startY: beam.startY,
      endX: beam.endX, endY: beam.endY,
      width: beam.width,
      depth: beam.depth,
    });
  }

  // Collect stairs
  const stairs: IfcStair[] = [];
  for (const stair of document.stairs) {
    stairs.push({
      id: nextId(),
      name: `Stair ${stairs.length + 1}`,
      startX: stair.startX, startY: stair.startY,
      endX: stair.endX, endY: stair.endY,
      width: stair.width,
    });
  }

  // Collect roofs
  const roofs: IfcRoof[] = [];
  for (const roof of document.roofs) {
    roofs.push({
      id: nextId(),
      name: `Roof ${roofs.length + 1}`,
      vertices: roof.vertices,
      roofType: roof.roofType,
      elevation: owningLayerElevation(roof.layerId) + roof.elevation,
      pitch: roof.pitch,
    });
  }

  // Collect spaces from rooms
  const spaces: IfcSpace[] = [];
  for (const room of document.rooms) {
    const roomVerts: { x: number; y: number }[] = [];
    for (const wallId of room.wallIds) {
      const wall = document.walls.find((w) => w.id === wallId);
      if (!wall) continue;
      const v = document.vertices.find((vert) => vert.id === wall.startVertexId);
      if (v) roomVerts.push({ x: v.x, y: v.y });
    }
    if (roomVerts.length < 3) continue;
    spaces.push({
      id: nextId(),
      name: room.name,
      longName: room.name,
      vertices: roomVerts,
      elevation: defaultLayerElevation,
    });
  }

  // ── Write IFC entities ──────────────────────────────────────

  // Units  (metres, no prefix)
  const siUnitId = nextId();
  const unitAssignId = nextId();

  p(`${fmtId(siUnitId)}=IFCSIUNIT(*,.LENGTHUNIT.,.METRE.);`);
  p(`${fmtId(unitAssignId)}=IFCUNITASSIGNMENT(${fmtId(siUnitId)});`);

  // Geometric representation context
  const contextId = nextId();
  const axisId = nextId();
  const dir3Id = nextId();
  const originId = nextId();
  const placement3dId = nextId();
  p(`${fmtId(dir3Id)}=IFCDIRECTION((1.,0.,0.));`);
  p(`${fmtId(axisId)}=IFCDIRECTION((0.,0.,1.));`);
  p(`${fmtId(originId)}=IFCCARTESIANPOINT((0.,0.,0.));`);
  p(`${fmtId(placement3dId)}=IFCAXIS2PLACEMENT3D(${fmtId(originId)},${fmtId(axisId)},${fmtId(dir3Id)});`);
  p(`${fmtId(contextId)}=IFCGEOMETRICREPRESENTATIONCONTEXT(${ifcString('Plan')},'Model',3,1.0E-05,${fmtId(placement3dId)},${fmtId(dir3Id)});`);

  // Owner history
  const ownerHistoryId = nextId();
  const personId = nextId();
  const orgId = nextId();
  p(`${fmtId(personId)}=IFCPERSON(${ifcString('')},${ifcString('Floor Plannito')},${ifcString('')},(${ifcString('')}),(${ifcString('')}),(${ifcString('')}));`);
  p(`${fmtId(orgId)}=IFCORGANIZATION(${ifcString('')},${ifcString('Floor Plannito')},${ifcString('')},(${ifcString('')}),(${ifcString('')}));`);
  const timestamp = document.metadata.updatedAt ? Math.floor(new Date(document.metadata.updatedAt).getTime() / 1000) : 0;
  p(`${fmtId(ownerHistoryId)}=IFCOWNERHISTORY(${fmtId(personId)},${fmtId(orgId)},$,.NOCHANGE.,$,$,${timestamp},${ifcString('')},${ifcString('')});`);

  // Project: IfcProject(GlobalId, OwnerHistory, Name, Description, ObjectType,
  //                     ObjectPlacement, Representation, LongName, Phase,
  //                     RepresentationContexts, UnitsInContext)
  p(`${fmtId(project.id)}=IFCPROJECT(${ifcString(project.name)},${fmtId(ownerHistoryId)},${ifcString(project.name)},$,.NOTDEFINED.,$,.NOTDEFINED.,$.,(${fmtId(contextId)}),${fmtId(unitAssignId)});`);

  // Site: IfcSite(GlobalId, OwnerHistory, Name, Description, ObjectType,
  //               ObjectPlacement, Representation, LongName, CompositionType,
  //               RefLatitude, RefLongitude, RefElevation, LandTitleNumber, SiteAddress)
  p(`${fmtId(defaultSite.id)}=IFCSITE(${ifcString(defaultSite.name)},${fmtId(ownerHistoryId)},${ifcString(defaultSite.name)},$,.NOTDEFINED.,$,.NOTDEFINED.,.,.ELEMENT.,$,$,.0.,$,$);`);

  // Building: IfcBuilding(GlobalId, OwnerHistory, Name, Description, ObjectType,
  //                       ObjectPlacement, Representation, LongName, CompositionType,
  //                       ElevationOfRefHeight, ElevationOfTerrain, BuildingAddress)
  p(`${fmtId(defaultBuilding.id)}=IFCBUILDING(${ifcString(defaultBuilding.name)},${fmtId(ownerHistoryId)},${ifcString(defaultBuilding.name)},$,.NOTDEFINED.,$,.NOTDEFINED.,.,.ELEMENT.,${fin(0)},$,.);`);

  // Aggregate: Project → Site → Building  (each relationship gets its own ID)
  const aggrSiteId = nextId();
  p(`${fmtId(aggrSiteId)}=IFCRELAGGREGATES(${ifcString('ProjectSite')},${fmtId(ownerHistoryId)},$,.,${fmtId(project.id)},(${fmtId(defaultSite.id)}));`);
  const aggrBuildingId = nextId();
  p(`${fmtId(aggrBuildingId)}=IFCRELAGGREGATES(${ifcString('SiteBuilding')},${fmtId(ownerHistoryId)},$,.,${fmtId(defaultSite.id)},(${fmtId(defaultBuilding.id)}));`);

  // Storeys
  const storeyRefs: string[] = [];
  for (let si = 0; si < storeys.length; si++) {
    const storey = storeys[si];
    const storeyPlacement = nextId();
    const storeyPoint = nextId();
    p(`${fmtId(storeyPoint)}=IFCCARTESIANPOINT((${fin(0)},${fin(0)},${fin(storey.elevation)}));`);
    const parentPlacement = si > 0 ? storeyRefs[si - 1] : fmtId(defaultBuilding.id);
    p(`${fmtId(storeyPlacement)}=IFCLOCALPLACEMENT(${parentPlacement},${fmtId(storeyPoint)});`);
    // IfcBuildingStorey(GlobalId, OwnerHistory, Name, Description, ObjectType,
    //                    ObjectPlacement, Representation, LongName, CompositionType, Elevation)
    p(`${fmtId(storey.id)}=IFCBUILDINGSTOREY(${ifcString(storey.name)},${fmtId(ownerHistoryId)},${ifcString(storey.name)},$,.NOTDEFINED.,${fmtId(storeyPlacement)},$,.NOTDEFINED.,.,${fin(storey.elevation)});`);
    storeyRefs.push(fmtId(storey.id));
  }

  // Aggregate: Building → Storeys
  if (storeyRefs.length > 0) {
    const aggrStoreyId = nextId();
    p(`${fmtId(aggrStoreyId)}=IFCRELAGGREGATES(${ifcString('BuildingStoreys')},${fmtId(ownerHistoryId)},$,.,${fmtId(defaultBuilding.id)},(${storeyRefs.join(',')}));`);
  }

  // ── Helper: create a polyline representation for a polygon ──
  function createPolylineRep(points: { x: number; y: number }[], elevation: number): string {
    const pointIds: string[] = [];
    for (const pt of points) {
      const pid = nextId();
      p(`${fmtId(pid)}=IFCCARTESIANPOINT((${fin(pt.x)},${fin(pt.y)},${fin(elevation)}));`);
      pointIds.push(fmtId(pid));
    }
    // Close the polyline
    if (points.length > 0) {
      pointIds.push(pointIds[0]);
    }
    const polylineId = nextId();
    p(`${fmtId(polylineId)}=IFCPOLYLINE((${pointIds.join(',')}));`);
    return fmtId(polylineId);
  }

  function createArbitraryClosedProfileDef(outerCurveId: string): string {
    const profId = nextId();
    p(`${fmtId(profId)}=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${outerCurveId});`);
    return fmtId(profId);
  }

  function createArbitraryProfileDefWithVoids(outerCurveId: string, innerCurveIds: string[]): string {
    if (innerCurveIds.length === 0) return createArbitraryClosedProfileDef(outerCurveId);
    const profId = nextId();
    p(`${fmtId(profId)}=IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,${outerCurveId},(${innerCurveIds.join(',')}));`);
    return fmtId(profId);
  }

  function createLocalPlacement(x: number, y: number, z: number, parent?: string): string {
    const pointId = nextId();
    const placementId = nextId();
    p(`${fmtId(pointId)}=IFCCARTESIANPOINT((${fin(x)},${fin(y)},${fin(z)}));`);
    if (parent) {
      p(`${fmtId(placementId)}=IFCLOCALPLACEMENT(${parent},${fmtId(pointId)});`);
    } else {
      p(`${fmtId(placementId)}=IFCLOCALPLACEMENT($,${fmtId(pointId)});`);
    }
    return fmtId(placementId);
  }

  /**
   * Create an IFCAXIS2PLACEMENT3D at (x,y,z) with optional axis/ref directions.
   * Used as the Position argument of IFCEXTRUDEDAREASOLID, which requires an
   * IfcAxis2Placement3D — not an IfcLocalPlacement (which is a product
   * ObjectPlacement, not a geometric placement).
   */
  function createAxis2Placement3D(x: number, y: number, z: number, axisId?: string, refDirId?: string): string {
    const pointId = nextId();
    const placementId = nextId();
    p(`${fmtId(pointId)}=IFCCARTESIANPOINT((${fin(x)},${fin(y)},${fin(z)}));`);
    const axis = axisId ?? '$';
    const ref = refDirId ?? '$';
    p(`${fmtId(placementId)}=IFCAXIS2PLACEMENT3D(${fmtId(pointId)},${axis},${ref});`);
    return fmtId(placementId);
  }

  /** Map internal roof types to IFC2x3 IfcRoofEnum enumeration values. */
  function ifcRoofEnum(roofType: string): string {
    switch (roofType) {
      case 'flat': return '.FLAT_ROOF.';
      case 'shed': return '.SHED_ROOF.';
      case 'gable': return '.GABLE_ROOF.';
      case 'hip': return '.HIP_ROOF.';
      default: return '.FREEFORM_ROOF.';
    }
  }

  // Walls
  const wallProductIds: string[] = [];
  for (const wall of walls) {
    const wallLen = distance({ x: wall.startX, y: wall.startY }, { x: wall.endX, y: wall.endY });
    if (wallLen < 0.001) continue;

    // Axis representation
    const startPt = nextId();
    const endPt = nextId();
    p(`${fmtId(startPt)}=IFCCARTESIANPOINT((${fin(wall.startX)},${fin(wall.startY)},${fin(0)}));`);
    p(`${fmtId(endPt)}=IFCCARTESIANPOINT((${fin(wall.endX)},${fin(wall.endY)},${fin(0)}));`);

    const axisId = nextId();
    p(`${fmtId(axisId)}=IFCPOLYLINE((${fmtId(startPt)},${fmtId(endPt)}));`);

    // Extrusion: sweep solid from axis
    const dirId = nextId();
    p(`${fmtId(dirId)}=IFCDIRECTION((0.,1.,0.));`);

    const axis2Placement = nextId();
    const axis2Loc = nextId();
    p(`${fmtId(axis2Loc)}=IFCCARTESIANPOINT((${fin(wall.startX)},${fin(wall.startY)},${fin(0)}));`);
    p(`${fmtId(axis2Placement)}=IFCAXIS2PLACEMENT3D(${fmtId(axis2Loc)},${fmtId(dirId)},$);`);

    // Use extruded area solid: a rectangle cross-section swept along the wall axis
    const polylineId = createPolylineRep([
      { x: -wall.thickness / 2, y: 0 },
      { x: wall.thickness / 2, y: 0 },
      { x: wall.thickness / 2, y: wall.height },
      { x: -wall.thickness / 2, y: wall.height },
    ], 0);
    const profId = createArbitraryClosedProfileDef(polylineId);

    // Extrusion direction (along wall)
    const extDir = nextId();
    const dx = wall.endX - wall.startX;
    const dy = wall.endY - wall.startY;
    const len = Math.hypot(dx, dy);
    const ux = len > 0 ? dx / len : 1;
    const uy = len > 0 ? dy / len : 0;
    p(`${fmtId(extDir)}=IFCDIRECTION((${fin(ux)},${fin(uy)},0.));`);

    const repId = nextId();
    p(`${fmtId(repId)}=IFCEXTRUDEDAREASOLID(${profId},${fmtId(axis2Placement)},${fmtId(extDir)},${fin(wallLen)});`);

    // Shape representation
    const shapeRepId = nextId();
    p(`${fmtId(shapeRepId)}=IFCSHAPEREPRESENTATION(${fmtId(contextId)},${ifcString('Body')},${ifcString('SweptSolid')},(${fmtId(repId)}));`);

    // Product definition shape
    const prodShapeId = nextId();
    p(`${fmtId(prodShapeId)}=IFCPRODUCTDEFINITIONSHAPE($,$,(${fmtId(shapeRepId)}));`);

    // Local placement at midpoint
    const midX = (wall.startX + wall.endX) / 2;
    const midY = (wall.startY + wall.endY) / 2;
    const wallPlacement = createLocalPlacement(midX, midY, wall.elevation);

    // IfcWallStandardCase
    const wallId = nextId();
    p(`${fmtId(wallId)}=IFCWALLSTANDARDCASE(${ifcString(wall.name)},${fmtId(ownerHistoryId)},${ifcString(wall.name)},$,.NOTDEFINED.,${wallPlacement},${prodShapeId},$);`);
    wallProductIds.push(fmtId(wallId));

    // Contain in storey
    const relId = nextId();
    const storeyRef = storeyRefs.length > 0 ? storeyRefs[0] : '';
    if (storeyRef) {
      p(`${fmtId(relId)}=IFCRELCONTAINEDINSPATIALSTRUCTURE(${ifcString('')},${fmtId(ownerHistoryId)},$,.,(${fmtId(wallId)}),${storeyRef});`);
    }
  }

  // Doors
  for (const door of doors) {
    const doorPlacement = createLocalPlacement(door.x, door.y, defaultLayerElevation);
    const doorId = nextId();
    const pt1 = nextId();
    const pt2 = nextId();
    const pt3 = nextId();
    const pt4 = nextId();
    p(`${fmtId(pt1)}=IFCCARTESIANPOINT((${fin(0)},${fin(0)},0.));`);
    p(`${fmtId(pt2)}=IFCCARTESIANPOINT((${fin(door.width)},${fin(0)},0.));`);
    p(`${fmtId(pt3)}=IFCCARTESIANPOINT((${fin(door.width)},${fin(0)},${fin(door.height)}));`);
    p(`${fmtId(pt4)}=IFCCARTESIANPOINT((${fin(0)},${fin(0)},${fin(door.height)}));`);
    const polylineId = nextId();
    p(`${fmtId(polylineId)}=IFCPOLYLINE((${fmtId(pt1)},${fmtId(pt2)},${fmtId(pt3)},${fmtId(pt4)},${fmtId(pt1)}));`);
    const faceId = nextId();
    p(`${fmtId(faceId)}=IFCFACE(${fmtId(polylineId)});`);
    const shapeRepId = nextId();
    p(`${fmtId(shapeRepId)}=IFCSHAPEREPRESENTATION(${fmtId(contextId)},${ifcString('Body')},${ifcString('Brep')},(${fmtId(faceId)}));`);
    const prodShapeId = nextId();
    p(`${fmtId(prodShapeId)}=IFCPRODUCTDEFINITIONSHAPE($,$,(${fmtId(shapeRepId)}));`);

    // IfcDoor(GlobalId, OwnerHistory, Name, Description, ObjectType,
    //         ObjectPlacement, Representation, OverallWidth, OverallHeight)
    p(`${fmtId(doorId)}=IFCDOOR(${ifcString(door.name)},${fmtId(ownerHistoryId)},${ifcString(door.name)},$,.NOTDEFINED.,${doorPlacement},${prodShapeId},${fin(door.width)},${fin(door.height)});`);
  }

  // Windows
  for (const win of windows) {
    const winPlacement = createLocalPlacement(win.x, win.y, defaultLayerElevation);
    const winId = nextId();
    const pt1 = nextId();
    const pt2 = nextId();
    const pt3 = nextId();
    const pt4 = nextId();
    p(`${fmtId(pt1)}=IFCCARTESIANPOINT((${fin(0)},${fin(0)},0.));`);
    p(`${fmtId(pt2)}=IFCCARTESIANPOINT((${fin(win.width)},${fin(0)},0.));`);
    p(`${fmtId(pt3)}=IFCCARTESIANPOINT((${fin(win.width)},${fin(0)},${fin(win.height)}));`);
    p(`${fmtId(pt4)}=IFCCARTESIANPOINT((${fin(0)},${fin(0)},${fin(win.height)}));`);
    const polylineId = nextId();
    p(`${fmtId(polylineId)}=IFCPOLYLINE((${fmtId(pt1)},${fmtId(pt2)},${fmtId(pt3)},${fmtId(pt4)},${fmtId(pt1)}));`);
    const faceId = nextId();
    p(`${fmtId(faceId)}=IFCFACE(${fmtId(polylineId)});`);
    const shapeRepId = nextId();
    p(`${fmtId(shapeRepId)}=IFCSHAPEREPRESENTATION(${fmtId(contextId)},${ifcString('Body')},${ifcString('Brep')},(${fmtId(faceId)}));`);
    const prodShapeId = nextId();
    p(`${fmtId(prodShapeId)}=IFCPRODUCTDEFINITIONSHAPE($,$,(${fmtId(shapeRepId)}));`);
    // IfcWindow(GlobalId, OwnerHistory, Name, Description, ObjectType,
    //           ObjectPlacement, Representation, OverallHeight, OverallWidth)
    p(`${fmtId(winId)}=IFCWINDOW(${ifcString(win.name)},${fmtId(ownerHistoryId)},${ifcString(win.name)},$,.NOTDEFINED.,${winPlacement},${prodShapeId},${fin(win.height)},${fin(win.width)});`);
  }

  // Slabs
  for (const slab of slabs) {
    if (slab.vertices.length < 3) continue;
    if (validateSimpleNonzeroRing(slab.vertices).valid === false) continue;
    const polylineId = createPolylineRep(slab.vertices, 0);
    const openingPolylineIds = slab.openings.map((opening) => createPolylineRep(opening, 0));
    const profId = createArbitraryProfileDefWithVoids(polylineId, openingPolylineIds);
    const extDir = nextId();
    p(`${fmtId(extDir)}=IFCDIRECTION((0.,0.,1.));`);
    // The extruded solid's Position requires an IFCAXIS2PLACEMENT3D at origin.
    // Elevation is applied once via the product's IFCLOCALPLACEMENT below.
    const solidPlacementId = createAxis2Placement3D(0, 0, 0);
    const repId = nextId();
    p(`${fmtId(repId)}=IFCEXTRUDEDAREASOLID(${profId},${solidPlacementId},${fmtId(extDir)},${fin(slab.thickness)});`);
    const shapeRepId = nextId();
    p(`${fmtId(shapeRepId)}=IFCSHAPEREPRESENTATION(${fmtId(contextId)},${ifcString('Body')},${ifcString('SweptSolid')},(${fmtId(repId)}));`);
    const prodShapeId = nextId();
    p(`${fmtId(prodShapeId)}=IFCPRODUCTDEFINITIONSHAPE($,$,(${fmtId(shapeRepId)}));`);

    const slabElevation = slab.elevation;
    const slabProductPlacement = createLocalPlacement(0, 0, slabElevation);

    const slabId = nextId();
    p(`${fmtId(slabId)}=IFCSLAB(${ifcString(slab.name)},${fmtId(ownerHistoryId)},${ifcString(slab.name)},$,.NOTDEFINED.,${slabProductPlacement},${prodShapeId},.FLOOR.);`);
  }

  // Columns
  for (const column of columns) {
    const colPlacement = createLocalPlacement(column.x, column.y, defaultLayerElevation);
    const colId = nextId();
    p(`${fmtId(colId)}=IFCCOLUMN(${ifcString(column.name)},${fmtId(ownerHistoryId)},${ifcString(column.name)},$,.NOTDEFINED.,${colPlacement},$,.COLUMN.);`);
  }

  // Beams
  for (const beam of beams) {
    const beamPlacement = createLocalPlacement(beam.startX, beam.startY, defaultLayerElevation + 2.5);
    const beamId = nextId();
    p(`${fmtId(beamId)}=IFCBEAM(${ifcString(beam.name)},${fmtId(ownerHistoryId)},${ifcString(beam.name)},$,.NOTDEFINED.,${beamPlacement},$,.BEAM.);`);
  }

  // Stairs
  for (const stair of stairs) {
    const stairPlacement = createLocalPlacement(stair.startX, stair.startY, defaultLayerElevation);
    const stairId = nextId();
    p(`${fmtId(stairId)}=IFCSTAIR(${ifcString(stair.name)},${fmtId(ownerHistoryId)},${ifcString(stair.name)},$,.NOTDEFINED.,${stairPlacement},$,.STAIR.);`);
  }

  // Roofs
  for (const roof of roofs) {
    if (roof.vertices.length < 3) continue;
    if (validateSimpleNonzeroRing(roof.vertices).valid === false) continue;
    const polylineId = createPolylineRep(roof.vertices, 0);
    const profId = createArbitraryClosedProfileDef(polylineId);
    const extDir = nextId();
    p(`${fmtId(extDir)}=IFCDIRECTION((0.,0.,1.));`);
    // The extruded solid's Position requires an IFCAXIS2PLACEMENT3D at origin.
    // Elevation is applied once via the product's IFCLOCALPLACEMENT below.
    const solidPlacementId = createAxis2Placement3D(0, 0, 0);
    const repId = nextId();
    p(`${fmtId(repId)}=IFCEXTRUDEDAREASOLID(${profId},${solidPlacementId},${fmtId(extDir)},${fin(0.2)});`);
    const shapeRepId = nextId();
    p(`${fmtId(shapeRepId)}=IFCSHAPEREPRESENTATION(${fmtId(contextId)},${ifcString('Body')},${ifcString('SweptSolid')},(${fmtId(repId)}));`);
    const prodShapeId = nextId();
    p(`${fmtId(prodShapeId)}=IFCPRODUCTDEFINITIONSHAPE($,$,(${fmtId(shapeRepId)}));`);
    const roofElevation = roof.elevation;
    const roofProductPlacement = createLocalPlacement(0, 0, roofElevation);
    const roofId = nextId();
    p(`${fmtId(roofId)}=IFCROOF(${ifcString(roof.name)},${fmtId(ownerHistoryId)},${ifcString(roof.name)},$,.NOTDEFINED.,${roofProductPlacement},${prodShapeId},${ifcRoofEnum(roof.roofType)});`);
  }

  // Spaces from rooms
  for (const space of spaces) {
    if (space.vertices.length < 3) continue;
    const polylineId = createPolylineRep(space.vertices, 0);
    const profId = createArbitraryClosedProfileDef(polylineId);
    const extDir = nextId();
    p(`${fmtId(extDir)}=IFCDIRECTION((0.,0.,1.));`);
    const spacePlacementId = createLocalPlacement(0, 0, space.elevation);
    const repId = nextId();
    p(`${fmtId(repId)}=IFCEXTRUDEDAREASOLID(${profId},${spacePlacementId},${fmtId(extDir)},${fin(2.7)});`);
    const shapeRepId = nextId();
    p(`${fmtId(shapeRepId)}=IFCSHAPEREPRESENTATION(${fmtId(contextId)},${ifcString('Body')},${ifcString('SweptSolid')},(${fmtId(repId)}));`);
    const prodShapeId = nextId();
    p(`${fmtId(prodShapeId)}=IFCPRODUCTDEFINITIONSHAPE($,$,(${fmtId(shapeRepId)}));`);
    const spacePlacement2 = createLocalPlacement(0, 0, space.elevation);
    const spaceId = nextId();
    p(`${fmtId(spaceId)}=IFCSPACE(${ifcString(space.name)},${fmtId(ownerHistoryId)},${ifcString(space.longName)},$,.NOTDEFINED.,${spacePlacement2},${prodShapeId},.SPACE.);`);
  }

  p('ENDSEC;');
  p('END-ISO-10303-21;');

  return lines.join('\n');
}
