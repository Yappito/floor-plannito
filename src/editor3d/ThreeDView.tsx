import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { XRButton } from 'three/addons/webxr/XRButton.js';
import type { DoorSubtype, PlanItem, ProjectDocument } from '../domain/model';
import { indexProjectDocument } from '../domain/documentIndexes';
import { doorLocalGeometry } from '../geometry/doors';
import type { DerivedRoom } from '../geometry/rooms';
import { deriveWallSolidBlocks } from '../geometry/walls';
import { isCurvedWall, signedArcLength, arcTangentAtT, pointAtArcT } from '../geometry/arc';
import { createGeometryWorkerClient, type GeometryWorkerClient } from '../geometry/geometryWorkerClient';
import type { DocumentState } from '../state/documentStore';
import { useWorkspaceStore } from '../state/workspaceStore';
import { CommandButton, useCommandRegistrations } from '../commands/CommandProvider';
import { downloadBlob } from '../exports/download';


interface ThreeDViewProps { store: StoreApi<DocumentState> }

function material(color: THREE.ColorRepresentation, selected = false): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: selected ? '#d66a48' : color, roughness: .72, metalness: .03 });
}

function addBox(group: THREE.Group, size: [number, number, number], position: [number, number, number], color: THREE.ColorRepresentation, selected = false): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material(color, selected));
  mesh.position.set(...position); mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); return mesh;
}

function addCylinder(group: THREE.Group, radius: number, height: number, position: [number, number, number], color: THREE.ColorRepresentation, selected = false, segments = 12): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, segments), material(color, selected));
  mesh.position.set(...position); mesh.castShadow = true; group.add(mesh); return mesh;
}

function furnitureObject(item: PlanItem, document: ProjectDocument, selected: boolean): THREE.Group {
  const group = new THREE.Group();
  const { width: w, depth: d, height: h } = item;
  const definition = document.customFurnitureDefinitions.find((entry) => entry.id === item.customItemId);
  const color = definition?.color ?? '#9a765a';
  const leg = Math.min(w, d) * .07;
  if (item.category === 'plant') {
    addCylinder(group, Math.min(w, d) * .32, h * .24, [0, h * .12, 0], '#8a6546', selected);
    const foliage = new THREE.Mesh(new THREE.SphereGeometry(Math.min(w, d) * .48, 10, 7), material('#4f825d', selected)); foliage.scale.y = Math.max(1, h * .7 / Math.min(w, d)); foliage.position.y = h * .58; group.add(foliage);
  } else if (item.category === 'stairs') {
    const steps = 10;
    for (let index = 0; index < steps; index += 1) addBox(group, [w, h * (index + 1) / steps, d / steps], [0, h * (index + 1) / steps / 2, -d / 2 + d * (index + .5) / steps], color, selected);
  } else if (item.category === 'table' || item.category === 'desk') {
    addBox(group, [w, h * .1, d], [0, h * .95, 0], color, selected);
    for (const x of [-w * .42, w * .42]) for (const z of [-d * .38, d * .38]) addBox(group, [leg, h * .9, leg], [x, h * .45, z], color, selected);
  } else if (item.category === 'chair') {
    addBox(group, [w * .82, h * .1, d * .72], [0, h * .48, d * .06], color, selected);
    addBox(group, [w * .82, h * .48, d * .1], [0, h * .74, -d * .36], color, selected);
    for (const x of [-w * .35, w * .35]) for (const z of [-d * .25, d * .25]) addBox(group, [leg, h * .45, leg], [x, h * .225, z], color, selected);
  } else if (item.category === 'bed') {
    addBox(group, [w, h * .45, d], [0, h * .225, 0], color, selected); addBox(group, [w, h * .55, d * .08], [0, h * .55, -d * .46], color, selected);
    addBox(group, [w * .38, h * .13, d * .2], [-w * .24, h * .52, -d * .28], '#eee5d3', selected); addBox(group, [w * .38, h * .13, d * .2], [w * .24, h * .52, -d * .28], '#eee5d3', selected);
  } else if (item.category === 'sofa') {
    addBox(group, [w, h * .35, d], [0, h * .175, 0], color, selected); addBox(group, [w, h * .62, d * .18], [0, h * .62, -d * .4], color, selected);
    addBox(group, [w * .12, h * .55, d], [-w * .44, h * .42, 0], color, selected); addBox(group, [w * .12, h * .55, d], [w * .44, h * .42, 0], color, selected);
    for (const x of [-w * .28, 0, w * .28]) addBox(group, [w * .25, h * .12, d * .63], [x, h * .41, d * .06], '#aa896f', selected);
  } else if (item.category === 'bath' && item.catalogItemId === 'bath-toilet') {
    addBox(group, [w, h * .58, d * .42], [0, h * .29, -d * .27], '#e8e8e2', selected); addCylinder(group, w * .42, h * .35, [0, h * .34, d * .12], '#f2f2ed', selected);
  } else if (item.category === 'shelf') {
    for (let index = 0; index < 5; index += 1) addBox(group, [w, h * .035, d], [0, h * index / 4, 0], color, selected);
    addBox(group, [w * .06, h, d], [-w * .47, h / 2, 0], color, selected); addBox(group, [w * .06, h, d], [w * .47, h / 2, 0], color, selected);
  } else {
    addBox(group, [w, h, d], [0, h / 2, 0], item.category === 'appliance' || item.category === 'bath' ? '#dddeda' : color, selected);
    if (item.category === 'storage' || item.category === 'appliance') addBox(group, [w * .015, h * .06, d * .03], [w * .34, h * .55, d * .515], '#505752', selected);
  }
  group.position.set(item.transform.x, document.layers.find((layer) => layer.id === item.layerId)!.elevation + item.transform.elevation, -item.transform.y);
  group.rotation.y = item.transform.rotation;
  return group;
}

// eslint-disable-next-line react-refresh/only-export-components -- Exported for scene-only tests without WebGL.
export function addDocumentScene(scene: THREE.Scene, document: ProjectDocument, layerIds: Set<string>, selectedIds: readonly string[]): Map<string, THREE.Group> {
  const wallGroups = new Map<string, THREE.Group>();
  const selected = new Set(selectedIds);
  const indexes = indexProjectDocument(document);
  for (const layer of document.layers.filter((entry) => layerIds.has(entry.id))) {
    for (const wall of document.walls.filter((entry) => entry.layerId === layer.id)) {
      const start = indexes.verticesById.get(wall.startVertexId); const end = indexes.verticesById.get(wall.endVertexId); if (!start || !end) continue;
      const openings = indexes.openingsByWallId.get(wall.id) ?? [];
      if (isCurvedWall(wall)) {
        // For curved walls, tessellate into segments and place blocks along the arc.
        const arcLen = signedArcLength(wall.curve!, start, end);
        const group = new THREE.Group(); group.name = `wall:${wall.id}`;
        const segments = 16;
        const arcSegLen = arcLen / segments;
        let segOffset = 0;
        for (let segIdx = 0; segIdx < segments; segIdx += 1) {
          const t0 = segIdx / segments;
          const t1 = (segIdx + 1) / segments;
          const p0 = pointAtArcT(wall.curve!, start, end, t0);
          const p1 = pointAtArcT(wall.curve!, start, end, t1);
          const segLength = Math.hypot(p1.x - p0.x, p1.y - p0.y);
          // Build solid blocks for this segment, using the arc segment offset.
          const segOpenings = openings.filter((o) => {
            const oEnd = o.offset + o.width;
            return oEnd > segOffset && o.offset < segOffset + arcSegLen;
          }).map((o) => ({
            ...o,
            offset: Math.max(0, o.offset - segOffset),
            width: Math.min(o.width, arcSegLen - Math.max(0, o.offset - segOffset)),
          }));
          if (segOpenings.length > 0 || segIdx === 0 || segIdx === segments - 1) {
            // Only add visible blocks if there are openings or it's an endpoint segment.
            for (const block of deriveWallSolidBlocks(wall, segLength, segOpenings)) {
              addBox(group, [block.width, block.height, block.depth], [block.x - segLength / 2 + block.width / 2, block.z + block.height / 2, 0], '#d9d2c5', selected.has(wall.id));
            }
          }
          // Add window glass (uses the original opening data, not the offset version).
          for (const opening of openings) {
            if (opening.kind === 'window') {
              const oMid = opening.offset + opening.width / 2;
              if (oMid >= segOffset && oMid < segOffset + arcSegLen) {
                addBox(group, [opening.width * .94, opening.height * .94, .025], [oMid - segOffset - segLength / 2 + opening.width / 2, opening.sillHeight + opening.height / 2, 0], '#9bc8cf', selected.has(opening.id));
              }
            }
          }
          segOffset += arcSegLen;
        }
        // Add door geometry (uses wall-local coordinates, positioned at the door offset).
        for (const opening of openings) {
          if (opening.kind === 'door') {
            const doorTOffset = opening.offset + opening.width / 2;
            const t = arcLen > 0 ? Math.max(0, Math.min(1, doorTOffset / arcLen)) : 0;
            const doorPos = pointAtArcT(wall.curve!, start, end, t);
            const doorTangent = arcTangentAtT(wall.curve!, start, end, t);
            const subtype = (opening as { subtype?: DoorSubtype }).subtype ?? 'hinged';
            if (subtype === 'hinged' || subtype === 'double') {
              const geometry = doorLocalGeometry(opening);
              const doorGroup = new THREE.Group();
              const closedDirection = Math.sign(geometry.closedLeafEnd.x - geometry.hinge.x);
              if (subtype === 'double') {
                // Double doors: two leaves.
                const halfWidth = opening.width / 2;
                addBox(doorGroup, [halfWidth * .92, opening.height, .035], [halfWidth * .46, opening.height / 2, -geometry.normalSign * wall.thickness * .55], '#987151', selected.has(opening.id));
                addBox(doorGroup, [halfWidth * .92, opening.height, .035], [opening.width - halfWidth * .46, opening.height / 2, -geometry.normalSign * wall.thickness * .55], '#987151', selected.has(opening.id));
              } else {
                const door = addBox(doorGroup, [opening.width * .92, opening.height, .035], [geometry.hinge.x + closedDirection * opening.width * .46, opening.height / 2, -geometry.normalSign * wall.thickness * .55], '#987151', selected.has(opening.id));
                door.name = `door:${opening.id}`;
              }
              doorGroup.position.set(doorPos.x, layer.elevation, -doorPos.y);
              doorGroup.rotation.y = Math.atan2(doorTangent.y, doorTangent.x);
              scene.add(doorGroup);
            }
            // sliding/pocket/folding/cased: no 3D leaf representation in P1.6.
          }
        }
        group.position.set(start.x, layer.elevation, -start.y);
        group.rotation.y = Math.atan2(end.y - start.y, end.x - start.x);
        scene.add(group);
        wallGroups.set(wall.id, group);
      } else {
        const length = Math.hypot(end.x - start.x, end.y - start.y); const group = new THREE.Group(); group.name = `wall:${wall.id}`;
        for (const block of deriveWallSolidBlocks(wall, length, openings)) addBox(group, [block.width, block.height, block.depth], [block.x + block.width / 2, block.z + block.height / 2, 0], '#d9d2c5', selected.has(wall.id));
        for (const opening of openings) {
          if (opening.kind === 'window') {
            addBox(group, [opening.width * .94, opening.height * .94, .025], [opening.offset + opening.width / 2, opening.sillHeight + opening.height / 2, 0], '#9bc8cf', selected.has(opening.id));
          } else {
            const subtype = (opening as { subtype?: DoorSubtype }).subtype ?? 'hinged';
            if (subtype === 'hinged' || subtype === 'double') {
              const geometry = doorLocalGeometry(opening);
              const closedDirection = Math.sign(geometry.closedLeafEnd.x - geometry.hinge.x);
              if (subtype === 'double') {
                const halfWidth = opening.width / 2;
                addBox(group, [halfWidth * .92, opening.height, .035], [halfWidth * .46, opening.height / 2, -geometry.normalSign * wall.thickness * .55], '#987151', selected.has(opening.id));
                addBox(group, [halfWidth * .92, opening.height, .035], [opening.width - halfWidth * .46, opening.height / 2, -geometry.normalSign * wall.thickness * .55], '#987151', selected.has(opening.id));
              } else {
                const door = addBox(group, [opening.width * .92, opening.height, .035], [geometry.hinge.x + closedDirection * opening.width * .46, opening.height / 2, -geometry.normalSign * wall.thickness * .55], '#987151', selected.has(opening.id));
                door.name = `door:${opening.id}`;
              }
            }
            // sliding/pocket/folding/cased: no 3D leaf representation in P1.6.
          }
        }
        group.position.set(start.x, layer.elevation, -start.y); group.rotation.y = Math.atan2(end.y - start.y, end.x - start.x); scene.add(group); wallGroups.set(wall.id, group);
      }
    }
    document.items.filter((item) => item.layerId === layer.id).forEach((item) => scene.add(furnitureObject(item, document, selected.has(item.id))));
    // Columns
    for (const column of document.columns.filter((c) => c.layerId === layer.id)) {
      const material = new THREE.MeshStandardMaterial({
        color: selectedIds.includes(column.id) ? '#c15e3e' : '#b8c4bc',
        roughness: 0.7,
      });
      let mesh: THREE.Mesh;
      if (column.shape === 'rectangular') {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(column.width, column.height, column.depth), material);
        mesh.position.set(column.x, layer.elevation + column.height / 2, -column.y);
        mesh.rotation.y = column.rotation;
      } else {
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(column.radius, column.radius, column.height, 24), material);
        mesh.position.set(column.x, layer.elevation + column.height / 2, -column.y);
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
    // Beams
    for (const beam of document.beams.filter((b) => b.layerId === layer.id)) {
      const dx = beam.endX - beam.startX;
      const dy = beam.endY - beam.startY;
      const length = Math.hypot(dx, dy);
      if (length < 0.001) continue;
      const angle = Math.atan2(dy, dx);
      const material = new THREE.MeshStandardMaterial({
        color: selectedIds.includes(beam.id) ? '#c15e3e' : '#8a9a90',
        roughness: 0.6,
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, beam.depth, beam.width), material);
      mesh.position.set((beam.startX + beam.endX) / 2, layer.elevation + beam.elevation + beam.depth / 2, -(beam.startY + beam.endY) / 2);
      mesh.rotation.y = -angle;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
    // Slabs
    for (const slab of document.slabs.filter((s) => s.layerId === layer.id)) {
      if (slab.vertices.length < 3) continue;
      const shape = new THREE.Shape();
      shape.moveTo(slab.vertices[0].x, -slab.vertices[0].y);
      for (let i = 1; i < slab.vertices.length; i++) {
        shape.lineTo(slab.vertices[i].x, -slab.vertices[i].y);
      }
      shape.closePath();
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: slab.thickness, bevelEnabled: false });
      const material = new THREE.MeshStandardMaterial({
        color: selectedIds.includes(slab.id) ? '#c15e3e' : '#c8c8c8',
        roughness: 0.7,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(0, layer.elevation + slab.elevation, 0);
      mesh.rotation.x = 0;
      scene.add(mesh);
    }
    // Roofs
    for (const roof of document.roofs.filter((r) => r.layerId === layer.id)) {
      if (roof.vertices.length < 3) continue;
      const baseZ = layer.elevation + roof.elevation;
      const roofColor = selectedIds.includes(roof.id) ? '#c15e3e' : '#a09080';
      const material = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.8, side: THREE.DoubleSide });
      if (roof.roofType === 'flat') {
        // Flat roof: extruded polygon
        const shape = new THREE.Shape();
        shape.moveTo(roof.vertices[0].x, -roof.vertices[0].y);
        for (let i = 1; i < roof.vertices.length; i++) {
          shape.lineTo(roof.vertices[i].x, -roof.vertices[i].y);
        }
        shape.closePath();
        const geo = new THREE.ExtrudeGeometry(shape, { depth: roof.thickness, bevelEnabled: false });
        const mesh = new THREE.Mesh(geo, material);
        mesh.position.set(0, baseZ, 0);
        scene.add(mesh);
      } else {
        // Pitched roof: compute ridge line and build faces
        const n = roof.vertices.length;
        const cx = roof.vertices.reduce((s, p) => s + p.x, 0) / n;
        const cy = roof.vertices.reduce((s, p) => s + p.y, 0) / n;
        const rd = roof.ridgeDirection;
        const rdx = Math.cos(rd);
        const rdy = Math.sin(rd);
        // Project each vertex onto the ridge axis to find the span
        let minProj = Infinity, maxProj = -Infinity;
        for (const p of roof.vertices) {
          const proj = (p.x - cx) * rdx + (p.y - cy) * rdy;
          if (proj < minProj) minProj = proj;
          if (proj > maxProj) maxProj = proj;
        }
        const span = Math.max(maxProj - minProj, 0.01);
        const pitchRad = roof.pitch * Math.PI / 180;
        const ridgeHeight = span / 2 * Math.tan(pitchRad);
        // Build 3D vertices: footprint at base, ridge vertices at peak
        const verts3D: number[] = [];
        const ridgeX = cx + ((maxProj + minProj) / 2) * rdx;
        const ridgeY = cy + ((maxProj + minProj) / 2) * rdy;
        const ridgeTopZ = baseZ + roof.thickness + ridgeHeight;
        const baseZTop = baseZ + roof.thickness;
        // For each edge of the footprint, create a triangular face sloping to the ridge
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const p0 = roof.vertices[i];
          const p1 = roof.vertices[j];
          // Face: two triangles forming a quad from edge to ridge
          // Triangle 1: p0-base, p1-base, ridge-top
          verts3D.push(p0.x, -p0.y, baseZTop, p1.x, -p1.y, baseZTop, ridgeX, -ridgeY, ridgeTopZ);
          // Triangle 2: p0-base, ridge-top, p1-base (separate for hip-style or gable)
          // For gable/hip, create the underside
          verts3D.push(p0.x, -p0.y, baseZ, p1.x, -p1.y, baseZ, p0.x, -p0.y, baseZTop);
          verts3D.push(p1.x, -p1.y, baseZ, p1.x, -p1.y, baseZTop, p0.x, -p0.y, baseZTop);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(verts3D, 3));
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, material);
        scene.add(mesh);
      }
    }
    // Stairs (simplified box representation)
    for (const stair of document.stairs.filter((s) => s.layerId === layer.id)) {
      const dx = stair.endX - stair.startX;
      const dy = stair.endY - stair.startY;
      const length = Math.hypot(dx, dy);
      if (length < 0.001) continue;
      const angle = Math.atan2(dy, dx);
      const material = new THREE.MeshStandardMaterial({
        color: selectedIds.includes(stair.id) ? '#c15e3e' : '#e8e0d0',
        roughness: 0.6,
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, Math.min(stair.totalRise, 3), stair.width), material);
      mesh.position.set(
        (stair.startX + stair.endX) / 2,
        layer.elevation + Math.min(stair.totalRise, 3) / 2,
        -(stair.startY + stair.endY) / 2
      );
      mesh.rotation.y = -angle;
      scene.add(mesh);
    }
  }
  return wallGroups;
}

/**
 * Add floor meshes for pre-derived rooms. Rooms are derived off the main
 * thread (geometry worker) when available; this function applies the result
 * to the scene so the main thread is not blocked by room derivation.
 */
// eslint-disable-next-line react-refresh/only-export-components -- Exported for scene-only tests without WebGL.
export function addFloors(scene: THREE.Scene, document: ProjectDocument, layerIds: Set<string>, roomsByLayer: Map<string, DerivedRoom[]>): THREE.Mesh[] {
  const floors: THREE.Mesh[] = [];
  for (const layer of document.layers.filter((entry) => layerIds.has(entry.id))) {
    const rooms = roomsByLayer.get(layer.id) ?? [];
    for (const room of rooms) {
      const shape = new THREE.Shape(); room.points.forEach((point, index) => index ? shape.lineTo(point.x, point.y) : shape.moveTo(point.x, point.y)); shape.closePath();
      const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape), material('#d8d0bf')); floor.rotation.x = -Math.PI / 2; floor.position.y = layer.elevation + .008; floor.receiveShadow = true; floor.userData.roomId = room.roomId ?? null; scene.add(floor); floors.push(floor);
    }
  }
  return floors;
}

function disposeScene(scene: THREE.Scene): void {
  scene.traverse((object) => {
    const renderable = object as THREE.Object3D & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
    renderable.geometry?.dispose();
    if (renderable.material) {
      const materials = Array.isArray(renderable.material) ? renderable.material : [renderable.material]; materials.forEach((entry) => entry.dispose());
    }
  });
}

export default function ThreeDView({ store }: ThreeDViewProps) {
  const document = useStore(store, (state) => state.document);
  const activeLayerId = useWorkspaceStore((state) => state.activeLayerId) ?? document.layers[0].id;
  const selectedIds = useWorkspaceStore((state) => state.selectedIds);
  const mountRef = useRef<HTMLDivElement>(null);
  const [levelMode, setLevelMode] = useState<'active' | 'all'>('active');
  const [cutaway, setCutaway] = useState(true);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [clipHeight, setClipHeight] = useState(3); // metres above floor
  const [measure3dActive, setMeasure3dActive] = useState(false);
  const [measure3dPoints, setMeasure3dPoints] = useState<THREE.Vector3[]>([]);
  const [sunAzimuth, setSunAzimuth] = useState(135); // degrees (0 = north)
  const [sunElevation, setSunElevation] = useState(45); // degrees above horizon
  const [walkMode, setWalkMode] = useState(false);
  const [xrSupported, setXrSupported] = useState(false);
  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.xr) {
      navigator.xr.isSessionSupported('immersive-vr').then((supported) => setXrSupported(supported));
    }
  }, []);
  const resetCameraRef = useRef<(() => void) | null>(null);
  const presetCameraRef = useRef<((preset: 'top' | 'front' | 'isometric') => void) | null>(null);
  const screenshotRef = useRef<(() => void) | null>(null);
  const directionalLightRef = useRef<THREE.DirectionalLight | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const measureLabelsRef = useRef<THREE.Sprite[]>([]);
  const workerClientRef = useRef<GeometryWorkerClient | null>(null);
  const walkKeysRef = useRef<Set<string>>(new Set());

  const takeScreenshot = useCallback(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!scene || !camera) return;
    renderer.render(scene, camera);
    const domDoc = window.document;
    const link = domDoc.createElement('a');
    link.download = `floor-plan-3d-${Date.now()}.png`;
    link.href = renderer.domElement.toDataURL('image/png');
    link.click();
  }, []);

  const handleExportGltf = useCallback(async () => {
    const scene = sceneRef.current;
    if (!scene) return;
    try {
      const exporter = new GLTFExporter();
      const glb = await exporter.parseAsync(scene, { binary: true });
      const blob = new Blob([glb as ArrayBuffer], { type: 'model/gltf-binary' });
      downloadBlob(blob, `floor-plan-3d-${Date.now()}.glb`);
    } catch (err) {
      console.error('glTF export failed', err);
    }
  }, []);

  const setPresetCamera = useCallback((preset: 'top' | 'front' | 'isometric') => {
    const controls = controlsRef.current;
    const camera = cameraRef.current;
    if (!controls || !camera) return;
    const target = controls.target;
    const dist = camera.position.distanceTo(target);
    if (preset === 'top') {
      camera.position.set(target.x, target.y + dist, target.z);
    } else if (preset === 'front') {
      camera.position.set(target.x, target.y, target.z + dist);
    } else if (preset === 'isometric') {
      const d = dist * 0.707;
      camera.position.set(target.x + d, target.y + d, target.z + d);
    }
    controls.update();
  }, []);

  const enterXR = useCallback(async () => {
    const renderer = rendererRef.current;
    if (!renderer || !renderer.xr.enabled) return;
    try {
      const session = await navigator.xr?.requestSession('immersive-vr');
      if (session) {
        renderer.xr.setSession(session);
        // Disable OrbitControls during XR
        const controls = controlsRef.current;
        if (controls) controls.enabled = false;
      }
    } catch { /* WebXR session request declined */ }
  }, []);

  const clearMeasure3d = useCallback(() => {
    setMeasure3dPoints([]);
    const scene = sceneRef.current;
    if (scene) {
      for (const label of measureLabelsRef.current) { scene.remove(label); }
      measureLabelsRef.current = [];
    }
  }, []);

  useCommandRegistrations([
    ['view.3d.activeLevel', { handler: () => setLevelMode('active'), active: levelMode === 'active' }],
    ['view.3d.visibleLevels', { handler: () => setLevelMode('all'), active: levelMode === 'all' }],
    ['view.3d.autoCutaway', { handler: () => setCutaway(true), active: cutaway }],
    ['view.3d.showAll', { handler: () => setCutaway(false), active: !cutaway }],
    ['view.3d.resetCamera', { handler: () => resetCameraRef.current?.(), disabledReason: error }],
    ['view.3d.presetTop', { handler: () => setPresetCamera('top') }],
    ['view.3d.presetFront', { handler: () => setPresetCamera('front') }],
    ['view.3d.presetIsometric', { handler: () => setPresetCamera('isometric') }],
    ['view.3d.screenshot', { handler: () => takeScreenshot(), disabledReason: error }],
    ['view.3d.exportGltf', { handler: () => { handleExportGltf(); }, disabledReason: error }],
    ['view.3d.clearMeasure', { handler: () => clearMeasure3d(), disabledReason: measure3dPoints.length === 0 ? 'No 3D measure points to clear' : null }],
  ]);

  useEffect(() => {
    workerClientRef.current = createGeometryWorkerClient();
    return () => { workerClientRef.current?.terminate(); workerClientRef.current = null; };
  }, []);

  useEffect(() => {
    const mount = mountRef.current; if (!mount) return;
    const client = workerClientRef.current;
    if (!client) return;
    let cancelled = false;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false }); }
    catch { setError('3D preview is unavailable because WebGL could not start. Your plan is safe—return to 2D to continue editing.'); return; }
    setError(null); renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.setClearColor('#e9ece7');
    try { renderer.xr.enabled = true; } catch { /* WebXR not available */ }
    mount.append(renderer.domElement);
    rendererRef.current = renderer;
    const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#e9ece7', 24, 70);
    sceneRef.current = scene;
    scene.add(new THREE.HemisphereLight('#fff8e5', '#8b9b91', 2.2));
    const sun = new THREE.DirectionalLight('#fff5df', 2.4);
    sun.position.set(-8, 14, 7); sun.castShadow = true;
    sun.shadow.mapSize.width = 2048; sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 0.5; sun.shadow.camera.far = 60;
    sun.shadow.camera.left = -30; sun.shadow.camera.right = 30;
    sun.shadow.camera.top = 30; sun.shadow.camera.bottom = -30;
    sun.shadow.bias = -0.0005;
    directionalLightRef.current = sun;
    scene.add(sun);
    const grid = new THREE.GridHelper(60, 60, '#9eaaa3', '#cbd1cc'); grid.position.y = -.01; scene.add(grid);
    const camera = new THREE.PerspectiveCamera(42, 1, .05, 150); cameraRef.current = camera;
    const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = false; controls.maxPolarAngle = Math.PI * .49; controls.minDistance = 2; controls.maxDistance = 80; controlsRef.current = controls;
    // Apply clip height to wall blocks.
    const layerIds = new Set(document.layers.filter((layer) => layer.visible && (levelMode === 'all' || layer.id === activeLayerId)).map((layer) => layer.id));
    const wallGroups = addDocumentScene(scene, document, layerIds, selectedIds);
    // Apply clip height to all wall groups.
    if (clipHeight < 10) {
      wallGroups.forEach((group) => {
        group.children.forEach((child) => {
          if (child instanceof THREE.Mesh && child.geometry instanceof THREE.BoxGeometry) {
            const params = child.geometry.parameters;
            if (params.height !== undefined && child.position.y + params.height / 2 > clipHeight + 0.1) {
              child.visible = false;
            }
          }
        });
      });
    }
    const floors: THREE.Mesh[] = [];
    // Measure 3D labels container.
    const measureLabels: THREE.Sprite[] = [];
    const points = document.vertices.filter((vertex) => layerIds.has(vertex.layerId)); const minX = points.length ? Math.min(...points.map((point) => point.x)) : -3; const maxX = points.length ? Math.max(...points.map((point) => point.x)) : 3; const minY = points.length ? Math.min(...points.map((point) => point.y)) : -3; const maxY = points.length ? Math.max(...points.map((point) => point.y)) : 3; const span = Math.max(6, maxX - minX, maxY - minY);
    const resetCamera = () => { controls.target.set((minX + maxX) / 2, document.layers.find((layer) => layer.id === activeLayerId)?.elevation ?? 0, -(minY + maxY) / 2); camera.position.set(controls.target.x + span, controls.target.y + span * .85, controls.target.z + span); controls.update(); };
    resetCameraRef.current = resetCamera;
    presetCameraRef.current = setPresetCamera;
    screenshotRef.current = takeScreenshot;
    const render = () => renderer.render(scene, camera);
    const updateCutaway = () => {
      if (!cutaway) {
        wallGroups.forEach((group) => { group.visible = true; });
        setHiddenCount(0); render();
        return;
      }
      const cameraPoint = { x: camera.position.x, y: -camera.position.z };
      const targetPoint = { x: controls.target.x, y: -controls.target.z };
      client.cameraSideHiddenWallIds(cameraPoint, targetPoint).then((hidden) => {
        if (cancelled) return;
        const hiddenIds = new Set(hidden); wallGroups.forEach((group, id) => { group.visible = !hiddenIds.has(id); }); setHiddenCount(hidden.length); render();
      });
    };
    const resize = () => { const width = mount.clientWidth; const height = mount.clientHeight; if (!width || !height) return; renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix(); render(); };
    const observer = new ResizeObserver(resize); observer.observe(mount); controls.addEventListener('change', updateCutaway);
    resetCamera(); resize();
    // Derive rooms off the main thread (geometry worker when available, sync fallback otherwise),
    // then add floors and apply the initial cutaway. Stale results are dropped by the worker client.
    client.setDocument(document, [...layerIds]).then((roomsByLayer) => {
      if (cancelled) return;
      for (const floor of addFloors(scene, document, layerIds, roomsByLayer)) {
        floors.push(floor);
      }
      updateCutaway();
    });
    // Handle pointer events for 3D measure.
    const measureClick = (event: MouseEvent) => {
      if (!measure3dActive || cancelled) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(mouse, camera);
      const intersects = raycaster.intersectObjects(scene.children, true);
      if (intersects.length > 0) {
        const point = intersects[0].point;
        setMeasure3dPoints((prev) => {
          const next = [...prev, point];
          if (next.length >= 2) {
            // Draw a line and label.
            const points2 = next.slice(-2);
            const mid = new THREE.Vector3().addVectors(points2[0], points2[1]).multiplyScalar(0.5);
            const dist = points2[0].distanceTo(points2[1]);
            // Create a sprite label.
            const canvas = window.document.createElement('canvas');
            canvas.width = 256; canvas.height = 64;
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = 'rgba(30,30,30,0.8)'; ctx.fillRect(0, 0, 256, 64);
            ctx.fillStyle = '#fff'; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center';
            ctx.fillText(`${dist.toFixed(2)} m`, 128, 40);
            const texture = new THREE.CanvasTexture(canvas);
            const material2 = new THREE.SpriteMaterial({ map: texture, depthTest: false });
            const sprite = new THREE.Sprite(material2);
            sprite.position.copy(mid); sprite.scale.set(2, 0.5, 1);
            scene.add(sprite); measureLabels.push(sprite);
            measureLabelsRef.current = measureLabels;
            // Draw a line.
            const lineGeo = new THREE.BufferGeometry().setFromPoints([points2[0], points2[1]]);
            const lineMat = new THREE.LineBasicMaterial({ color: '#c15e3e', linewidth: 2 });
            const line = new THREE.Line(lineGeo, lineMat);
            scene.add(line);
            render();
          }
          return next.length > 100 ? [] : next;
        });
      }
    };
    if (measure3dActive) {
      renderer.domElement.addEventListener('click', measureClick);
    }
    return () => {
      cancelled = true;
      if (resetCameraRef.current === resetCamera) resetCameraRef.current = null;
      if (presetCameraRef.current === setPresetCamera) presetCameraRef.current = null;
      if (screenshotRef.current === takeScreenshot) screenshotRef.current = null;
      controls.removeEventListener('change', updateCutaway);
      observer.disconnect();
      controls.dispose();
      for (const floor of floors) { floor.geometry.dispose(); (floor.material as THREE.Material).dispose(); scene.remove(floor); }
      for (const label of measureLabels) { scene.remove(label); label.material.map?.dispose(); label.material.dispose(); }
      renderer.domElement.removeEventListener('click', measureClick);
      disposeScene(scene);
      renderer.dispose();
      renderer.domElement.remove();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      directionalLightRef.current = null;
    };
  }, [activeLayerId, clipHeight, cutaway, document, levelMode, measure3dActive, selectedIds, setPresetCamera, takeScreenshot]);

  // Update directional light position when sun azimuth/elevation changes
  useEffect(() => {
    const sun = directionalLightRef.current;
    if (!sun) return;
    const azRad = sunAzimuth * Math.PI / 180;
    const elRad = sunElevation * Math.PI / 180;
    const dist = 20;
    sun.position.set(
      Math.cos(azRad) * Math.cos(elRad) * dist,
      Math.sin(elRad) * dist,
      Math.sin(azRad) * Math.cos(elRad) * dist,
    );
    // Update target to scene center
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    if (renderer && scene && cameraRef.current) {
      renderer.render(scene, cameraRef.current);
    }
  }, [sunAzimuth, sunElevation]);

  // Walk mode keyboard handler
  useEffect(() => {
    if (!walkMode) { walkKeysRef.current.clear(); return; }
    const keys = walkKeysRef.current;
    const handleKeyDown = (event: KeyboardEvent) => {
      keys.add(event.key.toLowerCase());
      if (['w', 'a', 's', 'd', ' '].includes(event.key.toLowerCase())) event.preventDefault();
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      keys.delete(event.key.toLowerCase());
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    const speed = 0.08;
    let animFrame = 0;
    const tick = () => {
      animFrame = requestAnimationFrame(tick);
      const controls = controlsRef.current;
      const camera = cameraRef.current;
      const scene = sceneRef.current;
      const renderer = rendererRef.current;
      if (!controls || !camera || !scene || !renderer) return;
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      forward.y = 0; forward.normalize();
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
      right.y = 0; right.normalize();
      let moved = false;
      if (keys.has('w') || keys.has('arrowup')) { controls.target.add(forward.clone().multiplyScalar(speed)); moved = true; }
      if (keys.has('s') || keys.has('arrowdown')) { controls.target.add(forward.clone().multiplyScalar(-speed)); moved = true; }
      if (keys.has('a') || keys.has('arrowleft')) { controls.target.add(right.clone().multiplyScalar(-speed)); moved = true; }
      if (keys.has('d') || keys.has('arrowright')) { controls.target.add(right.clone().multiplyScalar(speed)); moved = true; }
      // Move camera to match target
      if (moved) {
        const offset = camera.position.clone().sub(controls.target);
        const dist = offset.length();
        // Keep camera looking at target from same distance
        camera.position.copy(controls.target).add(forward.clone().multiplyScalar(dist));
        camera.position.y += 1.6; // eye height
        controls.update();
        renderer.render(scene, camera);
      }
    };
    animFrame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(animFrame);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      keys.clear();
    };
  }, [walkMode]);

  return <section className="three-view" aria-label="Interactive 3D floor plan preview">
    <div className="three-toolbar" aria-label="3D view controls">
      <span>Preview mode—return to 2D to edit.</span>
      <div className="segmented">
        <CommandButton commandId="view.3d.activeLevel" className={levelMode === 'active' ? 'is-active' : ''} aria-pressed={levelMode === 'active'}>Active</CommandButton>
        <CommandButton commandId="view.3d.visibleLevels" className={levelMode === 'all' ? 'is-active' : ''} aria-pressed={levelMode === 'all'}>All</CommandButton>
      </div>
      <div className="segmented" aria-label="Wall visibility">
        <CommandButton commandId="view.3d.autoCutaway" className={cutaway ? 'is-active' : ''} aria-pressed={cutaway}>Auto cut</CommandButton>
        <CommandButton commandId="view.3d.showAll" className={!cutaway ? 'is-active' : ''} aria-pressed={!cutaway}>Show all</CommandButton>
      </div>
      <div className="segmented" aria-label="Camera presets">
        <button type="button" className="toolbar-button" onClick={() => setPresetCamera('top')} aria-label="Top view">⊡ Top</button>
        <button type="button" className="toolbar-button" onClick={() => setPresetCamera('front')} aria-label="Front view">⊟ Front</button>
        <button type="button" className="toolbar-button" onClick={() => setPresetCamera('isometric')} aria-label="Isometric view">◇ Iso</button>
      </div>
      <CommandButton commandId="view.3d.resetCamera" />
      <button type="button" className="toolbar-button" onClick={takeScreenshot} aria-label="Take 3D screenshot">📷 Screenshot</button>
      <button type="button" className="toolbar-button" onClick={handleExportGltf} aria-label="Export 3D as glTF">⬇ glTF</button>
      <label className="clip-height-label">
        Clip: {clipHeight}m
        <input type="range" min="0.5" max="10" step="0.5" value={clipHeight} onChange={(e) => setClipHeight(Number(e.target.value))} aria-label="Clip wall height" />
      </label>
      <label className="sun-label">
        ☀ {sunAzimuth}°<input type="range" min="0" max="360" step="5" value={sunAzimuth} onChange={(e) => setSunAzimuth(Number(e.target.value))} aria-label="Sun azimuth" title="Sun azimuth (direction)" />
      </label>
      <label className="sun-label">
        ↑ {sunElevation}°<input type="range" min="5" max="80" step="5" value={sunElevation} onChange={(e) => setSunElevation(Number(e.target.value))} aria-label="Sun elevation" title="Sun elevation (angle above horizon)" />
      </label>
      <button type="button" className={`toolbar-button ${walkMode ? 'is-active' : ''}`} onClick={() => setWalkMode((v) => !v)} aria-label="Toggle first-person walk mode" title={walkMode ? 'Exit walk mode (WASD to move)' : 'Walk mode — WASD to move'}>
        {walkMode ? '🚶 Exit walk' : '🚶 Walk'}
      </button>
      {xrSupported && <button type="button" className="toolbar-button" onClick={enterXR} aria-label="Enter VR walkthrough (experimental)">🥽 VR</button>}
      <button type="button" className={`toolbar-button ${measure3dActive ? 'is-active' : ''}`} onClick={() => { setMeasure3dActive((v) => !v); if (measure3dActive) clearMeasure3d(); }} aria-label="Toggle 3D measure">
        {measure3dActive ? '⏹ Stop measure' : '📏 Measure'}
      </button>
      {measure3dPoints.length > 0 && <CommandButton commandId="view.3d.clearMeasure" />}
    </div>
    <div ref={mountRef} className="three-canvas">{error && <div className="three-error" role="alert"><p>{error}</p></div>}</div>
    <div className="three-status" role="status">
      {cutaway ? `Auto cutaway · ${hiddenCount} wall${hiddenCount === 1 ? '' : 's'} hidden` : 'All walls shown'}
      {measure3dActive && ` · Measure: ${measure3dPoints.length} point${measure3dPoints.length === 1 ? '' : 's'} placed`}
    </div>
  </section>;
}
