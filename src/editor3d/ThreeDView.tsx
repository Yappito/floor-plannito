import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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
      const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape), material('#d8d0bf')); floor.rotation.x = -Math.PI / 2; floor.position.y = layer.elevation + .008; floor.receiveShadow = true; scene.add(floor); floors.push(floor);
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
  const resetCameraRef = useRef<(() => void) | null>(null);
  const workerClientRef = useRef<GeometryWorkerClient | null>(null);

  useCommandRegistrations([
    ['view.3d.activeLevel', { handler: () => setLevelMode('active'), active: levelMode === 'active' }],
    ['view.3d.visibleLevels', { handler: () => setLevelMode('all'), active: levelMode === 'all' }],
    ['view.3d.autoCutaway', { handler: () => setCutaway(true), active: cutaway }],
    ['view.3d.showAll', { handler: () => setCutaway(false), active: !cutaway }],
    ['view.3d.resetCamera', { handler: () => resetCameraRef.current?.(), disabledReason: error }],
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
    setError(null); renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.setClearColor('#e9ece7'); mount.append(renderer.domElement);
    const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#e9ece7', 24, 70);
    scene.add(new THREE.HemisphereLight('#fff8e5', '#8b9b91', 2.2)); const sun = new THREE.DirectionalLight('#fff5df', 2.4); sun.position.set(-8, 14, 7); sun.castShadow = true; scene.add(sun);
    const grid = new THREE.GridHelper(60, 60, '#9eaaa3', '#cbd1cc'); grid.position.y = -.01; scene.add(grid);
    const camera = new THREE.PerspectiveCamera(42, 1, .05, 150); const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = false; controls.maxPolarAngle = Math.PI * .49; controls.minDistance = 2; controls.maxDistance = 80;
    const layerIds = new Set(document.layers.filter((layer) => layer.visible && (levelMode === 'all' || layer.id === activeLayerId)).map((layer) => layer.id));
    const wallGroups = addDocumentScene(scene, document, layerIds, selectedIds);
    const floors: THREE.Mesh[] = [];
    const points = document.vertices.filter((vertex) => layerIds.has(vertex.layerId)); const minX = points.length ? Math.min(...points.map((point) => point.x)) : -3; const maxX = points.length ? Math.max(...points.map((point) => point.x)) : 3; const minY = points.length ? Math.min(...points.map((point) => point.y)) : -3; const maxY = points.length ? Math.max(...points.map((point) => point.y)) : 3; const span = Math.max(6, maxX - minX, maxY - minY);
    const resetCamera = () => { controls.target.set((minX + maxX) / 2, document.layers.find((layer) => layer.id === activeLayerId)?.elevation ?? 0, -(minY + maxY) / 2); camera.position.set(controls.target.x + span, controls.target.y + span * .85, controls.target.z + span); controls.update(); };
    resetCameraRef.current = resetCamera;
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
      for (const floor of addFloors(scene, document, layerIds, roomsByLayer)) floors.push(floor);
      updateCutaway();
    });
    return () => { cancelled = true; if (resetCameraRef.current === resetCamera) resetCameraRef.current = null; controls.removeEventListener('change', updateCutaway); observer.disconnect(); controls.dispose(); for (const floor of floors) { floor.geometry.dispose(); (floor.material as THREE.Material).dispose(); scene.remove(floor); } disposeScene(scene); renderer.dispose(); renderer.domElement.remove(); };
  }, [activeLayerId, cutaway, document, levelMode, selectedIds]);

  return <section className="three-view" aria-label="Interactive 3D floor plan preview"><div className="three-toolbar" aria-label="3D view controls"><span>Preview mode—return to 2D to edit.</span><div className="segmented"><CommandButton commandId="view.3d.activeLevel" className={levelMode === 'active' ? 'is-active' : ''} aria-pressed={levelMode === 'active'}>Active level</CommandButton><CommandButton commandId="view.3d.visibleLevels" className={levelMode === 'all' ? 'is-active' : ''} aria-pressed={levelMode === 'all'}>All visible</CommandButton></div><div className="segmented" aria-label="Wall visibility"><CommandButton commandId="view.3d.autoCutaway" className={cutaway ? 'is-active' : ''} aria-pressed={cutaway}>Auto cutaway</CommandButton><CommandButton commandId="view.3d.showAll" className={!cutaway ? 'is-active' : ''} aria-pressed={!cutaway}>Show all</CommandButton></div><CommandButton commandId="view.3d.resetCamera" /></div><div ref={mountRef} className="three-canvas">{error && <div className="three-error" role="alert"><p>{error}</p></div>}</div><div className="three-status" role="status">{cutaway ? `Auto cutaway · ${hiddenCount} wall${hiddenCount === 1 ? '' : 's'} hidden` : 'All walls shown'}</div></section>;
}
