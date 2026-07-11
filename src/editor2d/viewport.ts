import type { Vec2 } from '../geometry/vector';

export interface ViewportCamera {
  x: number;
  y: number;
  zoom: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type SvgViewBox = readonly [minX: number, minY: number, width: number, height: number];

export const MIN_ZOOM = 4;
export const MAX_ZOOM = 800;

export function worldToClient(point: Vec2, camera: ViewportCamera, origin: Vec2 = { x: 0, y: 0 }): Vec2 {
  return { x: origin.x + camera.x + point.x * camera.zoom, y: origin.y + camera.y + point.y * camera.zoom };
}

export function clientToWorld(point: Vec2, camera: ViewportCamera, origin: Vec2 = { x: 0, y: 0 }): Vec2 {
  return { x: (point.x - origin.x - camera.x) / camera.zoom, y: (point.y - origin.y - camera.y) / camera.zoom };
}

export function zoomAroundClient(camera: ViewportCamera, client: Vec2, factor: number, origin: Vec2 = { x: 0, y: 0 }): ViewportCamera {
  const world = clientToWorld(client, camera, origin);
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, camera.zoom * factor));
  return {
    zoom,
    x: client.x - origin.x - world.x * zoom,
    y: client.y - origin.y - world.y * zoom,
  };
}

/**
 * Maps the pixel-based camera to SVG world coordinates. Keeping zoom on the
 * root viewBox avoids stale low-resolution compositor tiles that some
 * browser/GPU combinations retain for raster images under a scaled <g>.
 */
export function cameraViewBox(camera: ViewportCamera, viewport: ViewportSize): SvgViewBox {
  return [
    -camera.x / camera.zoom,
    -camera.y / camera.zoom,
    Math.max(1, viewport.width) / camera.zoom,
    Math.max(1, viewport.height) / camera.zoom,
  ];
}

export function fitCamera(bounds: WorldBounds, viewport: ViewportSize, padding = 48): ViewportCamera {
  const width = Math.max(0.1, bounds.maxX - bounds.minX);
  const height = Math.max(0.1, bounds.maxY - bounds.minY);
  const usableWidth = Math.max(1, viewport.width - padding * 2);
  const usableHeight = Math.max(1, viewport.height - padding * 2);
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.min(usableWidth / width, usableHeight / height)));
  return {
    zoom,
    x: viewport.width / 2 - ((bounds.minX + bounds.maxX) / 2) * zoom,
    y: viewport.height / 2 - ((bounds.minY + bounds.maxY) / 2) * zoom,
  };
}
