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

// Global unique ID counter for IFC entities
let ifcIdCounter = 1;
function nextId(prefix = '3s'): string {
  return `#${ifcIdCounter++}`;
}

function resetIdCounter(): void {
  ifcIdCounter = 1;
}

function fin(value: number): string {
  return value.toFixed(6);
}

/** Escape a string for IFC (replace quotes) */
function ifcString(value: string): string {
  return `'${value.replace(/'/g, "\\'")}'`;
}

interface IfcProject {
  id: string;
  name: string;
  ownerHistory: string;
  representationContext: string;
  units: string;
}

interface IfcSite {
  id: string;
  name: string;
  refLatitude: number;
  refLongitude: number;
  refElevation: number;
  compositionType: string;
}

interface IfcBuilding {
  id: string;
  name: string;
  compositionType: string;
  elevationOfRefHeight: number;
}

interface IfcBuildingStorey {
  id: string;
  name: string;
  elevation: number;
}

interface IfcWall {
  id: string;
  name: string;
  startX: number; startY: number;
  endX: number; endY: number;
  height: number;
  thickness: number;
  elevation: number;
}

interface IfcSlab {
  id: string;
  name: string;
  vertices: { x: number; y: number }[];
  thickness: number;
  elevation: number;
}

interface IfcDoor {
  id: string;
  name: string;
  x: number; y: number;
  width: number; height: number;
  wallId?: string;
}

interface IfcWindow {
  id: string;
  name: string;
  x: number; y: number;
  width: number; height: number;
  wallId?: string;
}

interface IfcColumn {
  id: string;
  name: string;
  x: number; y: number;
  width: number; depth: number;
  height: number;
}

interface IfcBeam {
  id: string;
  name: string;
  startX: number; startY: number;
  endX: number; endY: number;
  width: number; depth: number;
}

interface IfcStair {
  id: string;
  name: string;
  startX: number; startY: number;
  endX: number; endY: number;
  width: number;
}

interface IfcRoof {
  id: string;
  name: string;
  vertices: { x: number; y: number }[];
  roofType: string;
  elevation: number;
  pitch: number;
}

interface IfcSpace {
  id: string;
  name: string;
  longName: string;
  vertices: { x: number; y: number }[];
  elevation: number;
}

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
  p(`FILE_NAME('${document.metadata.name.replace(/'/g, "\\'")}.ifc','${document.metadata.updatedAt}',('${'Floor Plannito'}'),('${'Floor Plannito'}'),'${'IFC2x3 Platform'}','${'Floor Plannito'}','');`);
  p(`FILE_SCHEMA(('IFC2X3'));`);
  p('ENDSEC;');
  p('DATA;');

  // Collect entities
  const project: IfcProject = {
    id: nextId(),
    name: document.metadata.name,
    ownerHistory: '',
    representationContext: '',
    units: '',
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
      thickness: slab.thickness,
      elevation: defaultLayerElevation + slab.elevation,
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
      elevation: defaultLayerElevation + roof.elevation,
      pitch: roof.pitch,
    });
  }

  // Collect spaces from rooms
  const spaces: IfcSpace[] = [];
  for (const room of document.rooms) {
    // Get room polygon from wall vertices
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

  // Write IFC entities
  // Units
  const lengthUnitId = nextId();
  const areaUnitId = nextId();
  const siUnitId = nextId();
  const conversionId = nextId();

  // IfcSIUnit for metre
  p(`#${siUnitId}=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);`);
  p(`#${conversionId}=IFCUNITASSIGNMENT(${siUnitId});`);

  // Geometric representation context
  const contextId = nextId();
  const axisId = nextId();
  const dirId = nextId();
  const originId = nextId();
  const placementId = nextId();
  p(`#${dirId}=IFCDIRECTION((1.,0.,0.));`);
  p(`#${axisId}=IFCDIRECTION((0.,0.,1.));`);
  p(`#${originId}=IFCCARTESIANPOINT((0.,0.,0.));`);
  p(`#${placementId}=IFCAXIS2PLACEMENT3D(${originId},${axisId},${dirId});`);
  p(`#${contextId}=IFCGEOMETRICREPRESENTATIONCONTEXT(${ifcString('Plan')},'Model',3,1.0E-05,${placementId},#${dirId});`);

  // Project
  const ownerHistoryId = nextId();
  const personId = nextId();
  const orgId = nextId();
  p(`#${personId}=IFCPERSON(${ifcString('')},${ifcString('Floor Plannito')},${ifcString('')},(${ifcString('')}),(${ifcString('')}),(${ifcString('')}));`);
  p(`#${orgId}=IFCORGANIZATION(${ifcString('')},${ifcString('Floor Plannito')},${ifcString('')},(${ifcString('')}),(${ifcString('')}));`);
  const timestamp = document.metadata.updatedAt ? new Date(document.metadata.updatedAt).getTime() : 0;
  p(`#${ownerHistoryId}=IFCOWNERHISTORY(${personId},${orgId},$,.NOCHANGE.,$,$,${timestamp},${ifcString('')},${ifcString('')});`);
  p(`#${project.id}=IFCPROJECT(${ifcString(project.name)},${ifcString(project.name)},$,${ownerHistoryId},$,(${contextId}),$);`);

  // Site
  p(`#${defaultSite.id}=IFCSITE(${ifcString(defaultSite.name)},${ifcString(defaultSite.name)},$,${ownerHistoryId},$,$,${ifcString('.')},$,.,.,.,${fin(0)},${fin(0)},${fin(0)},${ifcString(defaultSite.compositionType)});`);

  // Building
  p(`#${defaultBuilding.id}=IFCBUILDING(${ifcString(defaultBuilding.name)},${ifcString(defaultBuilding.name)},$,${ownerHistoryId},$,$,${ifcString('.')},$,.,.,${fin(0)},$,${ifcString(defaultBuilding.compositionType)});`);

  // Aggregate: Project → Site → Building
  p(`#${project.id}=IFCRELAGGREGATES(${ifcString('ProjectSite')},$,$,${project.id},(${defaultSite.id}));`);
  p(`#${project.id}=IFCRELAGGREGATES(${ifcString('SiteBuilding')},$,$,${defaultSite.id},(${defaultBuilding.id}));`);

  // Storeys
  const storeyRefs: string[] = [];
  for (const storey of storeys) {
    const storeyPlacement = nextId();
    const storeyPoint = nextId();
    p(`#${storeyPoint}=IFCCARTESIANPOINT((${fin(0)},${fin(0)},${fin(storey.elevation)}));`);
    p(`#${storeyPlacement}=IFCLOCALPLACEMENT(${storeyRefs.length > 0 ? storeyRefs[storeyRefs.length - 1] : defaultBuilding.id},${storeyPoint});`);
    p(`#${storey.id}=IFCBUILDINGSTOREY(${ifcString(storey.name)},${ifcString(storey.name)},$,${ownerHistoryId},${storeyPlacement},$,$,${ifcString('.')},.,${fin(storey.elevation)},${fin(0)});`);
    storeyRefs.push(storey.id);
  }

  // Aggregate: Building → Storeys
  if (storeyRefs.length > 0) {
    p(`#${nextId()}=IFCRELAGGREGATES(${ifcString('BuildingStoreys')},$,$,${defaultBuilding.id},(${storeyRefs.join(',')}));`);
  }

  // Helper: create a polyline representation for a polygon
  function createPolylineRep(points: { x: number; y: number }[], elevation: number): string {
    const pointIds: string[] = [];
    for (const pt of points) {
      const pid = nextId();
      p(`#${pid}=IFCCARTESIANPOINT((${fin(pt.x)},${fin(pt.y)},${fin(elevation)}));`);
      pointIds.push(pid);
    }
    // Close the polyline
    if (points.length > 0) {
      const firstPid = pointIds[0];
      pointIds.push(firstPid);
    }
    const polylineId = nextId();
    p(`#${polylineId}=IFCPOLYLINE((${pointIds.join(',')}));`);
    return polylineId;
  }

  function createArbitraryClosedProfileDef(outerCurveId: string): string {
    const profId = nextId();
    p(`#${profId}=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${outerCurveId});`);
    return profId;
  }

  function createLocalPlacement(x: number, y: number, z: number, parent?: string): string {
    const pointId = nextId();
    const placementId = nextId();
    p(`#${pointId}=IFCCARTESIANPOINT((${fin(x)},${fin(y)},${fin(z)}));`);
    if (parent) {
      p(`#${placementId}=IFCLOCALPLACEMENT(${parent},#${pointId});`);
    } else {
      p(`#${placementId}=IFCLOCALPLACEMENT($,$#${pointId});`);
    }
    return placementId;
  }

  // Walls
  const wallProductIds: string[] = [];
  for (const wall of walls) {
    const wallLen = distance({ x: wall.startX, y: wall.startY }, { x: wall.endX, y: wall.endY });
    if (wallLen < 0.001) continue;

    // Axis representation
    const startPt = nextId();
    const endPt = nextId();
    p(`#${startPt}=IFCCARTESIANPOINT((${fin(wall.startX)},${fin(wall.startY)},${fin(0)}));`);
    p(`#${endPt}=IFCCARTESIANPOINT((${fin(wall.endX)},${fin(wall.endY)},${fin(0)}));`);

    const axisId = nextId();
    p(`#${axisId}=IFCPOLYLINE((${startPt},${endPt}));`);

    // Extrusion: sweep solid from axis
    const dirId = nextId();
    p(`#${dirId}=IFCDIRECTION((0.,1.,0.));`);

    const axis2Placement = nextId();
    const axis2Loc = nextId();
    p(`#${axis2Loc}=IFCCARTESIANPOINT((${fin(wall.startX)},${fin(wall.startY)},${fin(0)}));`);
    p(`#${axis2Placement}=IFCAXIS2PLACEMENT3D(#${axis2Loc},#${dirId},$);`);

    // Use extruded area solid: a rectangle cross-section swept along the wall axis
    // Simplified: rectangular profile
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
    p(`#${extDir}=IFCDIRECTION((${fin(ux)},${fin(uy)},0.));`);

    const repId = nextId();
    p(`#${repId}=IFCEXTRIUDEDAREASOLID(${profId},#${axis2Placement},#${extDir},${fin(wallLen)});`);

    // Shape representation
    const shapeRepId = nextId();
    p(`#${shapeRepId}=IFCSHAPEREPRESENTATION(${contextId},${ifcString('Body')},${ifcString('SweptSolid')},(${repId}));`);

    // Product definition shape
    const prodShapeId = nextId();
    p(`#${prodShapeId}=IFCPRODUCTDEFINITIONSHAPE($,$,(${shapeRepId}));`);

    // Local placement at midpoint
    const midX = (wall.startX + wall.endX) / 2;
    const midY = (wall.startY + wall.endY) / 2;
    const wallPlacement = createLocalPlacement(midX, midY, wall.elevation);

    // IfcWallStandardCase
    const wallId = nextId();
    p(`#${wallId}=IFCWALLSTANDARDCASE(${ifcString(wall.name)},${ifcString(wall.name)},$,${ownerHistoryId},#${wallPlacement},${prodShapeId},$);`);
    wallProductIds.push(wallId);

    // Contain in storey
    const relId = nextId();
    const storeyRef = storeyRefs[0] || '';
    if (storeyRef) {
      p(`#${relId}=IFCRELCONTAINEDINSPATIALSTRUCTURE(${ifcString('')},$,$,(${wallId}),${storeyRef});`);
    }
  }

  // Doors
  for (const door of doors) {
    const doorPlacement = createLocalPlacement(door.x, door.y, defaultLayerElevation);
    const doorId = nextId();
    // Simplified representation
    const repId = nextId();
    const pt1 = nextId();
    const pt2 = nextId();
    const pt3 = nextId();
    const pt4 = nextId();
    p(`#${pt1}=IFCCARTESIANPOINT((${fin(0)},${fin(0)},0.));`);
    p(`#${pt2}=IFCCARTESIANPOINT((${fin(door.width)},${fin(0)},0.));`);
    p(`#${pt3}=IFCCARTESIANPOINT((${fin(door.width)},${fin(0)},${fin(door.height)}));`);
    p(`#${pt4}=IFCCARTESIANPOINT((${fin(0)},${fin(0)},${fin(door.height)}));`);
    const polylineId = nextId();
    p(`#${polylineId}=IFCPOLYLINE((${pt1},${pt2},${pt3},${pt4},${pt1}));`);
    const faceId = nextId();
    p(`#${faceId}=IFCFACE(${polylineId});`);
    const shapeRepId = nextId();
    p(`#${shapeRepId}=IFCSHAPEREPRESENTATION(${contextId},${ifcString('Body')},${ifcString('Brep')},(${faceId}));`);
    const prodShapeId = nextId();
    p(`#${prodShapeId}=IFCPRODUCTDEFINITIONSHAPE($,$,(${shapeRepId}));`);

    p(`#${doorId}=IFCDOOR(${ifcString(door.name)},${ifcString(door.name)},$,${ownerHistoryId},#${doorPlacement},${prodShapeId},$,${ifcString('')},${fin(door.width)},${fin(door.height)});`);
  }

  // Windows
  for (const win of windows) {
    const winPlacement = createLocalPlacement(win.x, win.y, defaultLayerElevation);
    const winId = nextId();
    // Simplified window representation
    const pt1 = nextId();
    const pt2 = nextId();
    const pt3 = nextId();
    const pt4 = nextId();
    p(`#${pt1}=IFCCARTESIANPOINT((${fin(0)},${fin(0)},0.));`);
    p(`#${pt2}=IFCCARTESIANPOINT((${fin(win.width)},${fin(0)},0.));`);
    p(`#${pt3}=IFCCARTESIANPOINT((${fin(win.width)},${fin(0)},${fin(win.height)}));`);
    p(`#${pt4}=IFCCARTESIANPOINT((${fin(0)},${fin(0)},${fin(win.height)}));`);
    const polylineId = nextId();
    p(`#${polylineId}=IFCPOLYLINE((${pt1},${pt2},${pt3},${pt4},${pt1}));`);
    const faceId = nextId();
    p(`#${faceId}=IFCFACE(${polylineId});`);
    const shapeRepId = nextId();
    p(`#${shapeRepId}=IFCSHAPEREPRESENTATION(${contextId},${ifcString('Body')},${ifcString('Brep')},(${faceId}));`);
    const prodShapeId = nextId();
    p(`#${prodShapeId}=IFCPRODUCTDEFINITIONSHAPE($,$,(${shapeRepId}));`);
    p(`#${winId}=IFCWINDOW(${ifcString(win.name)},${ifcString(win.name)},$,${ownerHistoryId},#${winPlacement},${prodShapeId},$,${fin(win.width)},${fin(win.height)});`);
  }

  // Slabs
  for (const slab of slabs) {
    if (slab.vertices.length < 3) continue;
    const polylineId = createPolylineRep(slab.vertices, 0);
    const profId = createArbitraryClosedProfileDef(polylineId);
    const extDir = nextId();
    p(`#${extDir}=IFCDIRECTION((0.,0.,1.));`);
    const slabPlacementId = createLocalPlacement(0, 0, slab.elevation);
    const repId = nextId();
    p(`#${repId}=IFCEXTRIUDEDAREASOLID(${profId},#${slabPlacementId},#${extDir},${fin(slab.thickness)});`);
    const shapeRepId = nextId();
    p(`#${shapeRepId}=IFCSHAPEREPRESENTATION(${contextId},${ifcString('Body')},${ifcString('SweptSolid')},(${repId}));`);
    const prodShapeId = nextId();
    p(`#${prodShapeId}=IFCPRODUCTDEFINITIONSHAPE($,$,(${shapeRepId}));`);

    // Use a proper local placement at 0,0,slab.elevation
    const slabPlacement2 = createLocalPlacement(0, 0, slab.elevation);

    const slabId = nextId();
    p(`#${slabId}=IFCSLAB(${ifcString(slab.name)},${ifcString(slab.name)},$,${ownerHistoryId},#${slabPlacement2},${prodShapeId},$,${ifcString('FLOOR')});`);
  }

  // Columns
  for (const column of columns) {
    const colPlacement = createLocalPlacement(column.x, column.y, defaultLayerElevation);
    const colId = nextId();
    p(`#${colId}=IFCCOLUMN(${ifcString(column.name)},${ifcString(column.name)},$,${ownerHistoryId},#${colPlacement},$,$,${ifcString('COLUMN')});`);
  }

  // Beams
  for (const beam of beams) {
    const beamPlacement = createLocalPlacement(beam.startX, beam.startY, defaultLayerElevation + 2.5);
    const beamId = nextId();
    p(`#${beamId}=IFCBEAM(${ifcString(beam.name)},${ifcString(beam.name)},$,${ownerHistoryId},#${beamPlacement},$,$,${ifcString('BEAM')});`);
  }

  // Stairs
  for (const stair of stairs) {
    const stairPlacement = createLocalPlacement(stair.startX, stair.startY, defaultLayerElevation);
    const stairId = nextId();
    p(`#${stairId}=IFCSTAIR(${ifcString(stair.name)},${ifcString(stair.name)},$,${ownerHistoryId},#${stairPlacement},$,$,${ifcString('STAIR')});`);
  }

  // Roofs
  for (const roof of roofs) {
    if (roof.vertices.length < 3) continue;
    const polylineId = createPolylineRep(roof.vertices, 0);
    const profId = createArbitraryClosedProfileDef(polylineId);
    const extDir = nextId();
    p(`#${extDir}=IFCDIRECTION((0.,0.,1.));`);
    const roofElevation = roof.elevation;
    const roofPlacementId = createLocalPlacement(0, 0, roofElevation);
    const repId = nextId();
    p(`#${repId}=IFCEXTRIUDEDAREASOLID(${profId},#${roofPlacementId},#${extDir},${fin(0.2)});`);
    const shapeRepId = nextId();
    p(`#${shapeRepId}=IFCSHAPEREPRESENTATION(${contextId},${ifcString('Body')},${ifcString('SweptSolid')},(${repId}));`);
    const prodShapeId = nextId();
    p(`#${prodShapeId}=IFCPRODUCTDEFINITIONSHAPE($,$,(${shapeRepId}));`);
    const roofPlacement2 = createLocalPlacement(0, 0, roofElevation);
    const roofId = nextId();
    p(`#${roofId}=IFCROOF(${ifcString(roof.name)},${ifcString(roof.name)},$,${ownerHistoryId},#${roofPlacement2},${prodShapeId},$,${ifcString(roof.roofType.toUpperCase())});`);
  }

  // Spaces from rooms
  for (const space of spaces) {
    if (space.vertices.length < 3) continue;
    const polylineId = createPolylineRep(space.vertices, 0);
    const profId = createArbitraryClosedProfileDef(polylineId);
    const extDir = nextId();
    p(`#${extDir}=IFCDIRECTION((0.,0.,1.));`);
    const spacePlacementId = createLocalPlacement(0, 0, space.elevation);
    const repId = nextId();
    p(`#${repId}=IFCEXTRIUDEDAREASOLID(${profId},#${spacePlacementId},#${extDir},${fin(2.7)});`);
    const shapeRepId = nextId();
    p(`#${shapeRepId}=IFCSHAPEREPRESENTATION(${contextId},${ifcString('Body')},${ifcString('SweptSolid')},(${repId}));`);
    const prodShapeId = nextId();
    p(`#${prodShapeId}=IFCPRODUCTDEFINITIONSHAPE($,$,(${shapeRepId}));`);
    const spacePlacement2 = createLocalPlacement(0, 0, space.elevation);
    const spaceId = nextId();
    p(`#${spaceId}=IFCSPACE(${ifcString(space.name)},${ifcString(space.longName)},$,${ownerHistoryId},#${spacePlacement2},${prodShapeId},$,${ifcString('SPACE')});`);
  }

  p('ENDSEC;');
  p('END-ISO-10303-21;');

  return lines.join('\n');
}
