import { useEffect, useRef } from 'react';
import type { ProjectDocument } from '../domain/model';
import { indexProjectDocument } from '../domain/documentIndexes';
import { cameraViewBox, type ViewportCamera } from './viewport';
import { boundsForDocument } from './documentBounds';

interface MinimapProps {
  document: ProjectDocument;
  camera: ViewportCamera;
  viewport: { width: number; height: number };
  selectedIds: string[];
  className?: string;
}

export function Minimap({ document, camera, viewport, selectedIds, className }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const bounds = boundsForDocument(document);
    const margin = 2;
    const bw = bounds.maxX - bounds.minX || 1;
    const bh = bounds.maxY - bounds.minY || 1;
    const scale = Math.min((w - margin * 2) / bw, (h - margin * 2) / bh);
    const ox = (w - bw * scale) / 2;
    const oy = (h - bh * scale) / 2;

    const sx = (x: number) => ox + (x - bounds.minX) * scale;
    const sy = (y: number) => oy + (y - bounds.minY) * scale;
    const sw = (v: number) => v * scale;

    const indexes = indexProjectDocument(document);

    ctx.clearRect(0, 0, w, h);

    // Background
    ctx.fillStyle = '#f0efe8';
    ctx.fillRect(0, 0, w, h);

    // Room fills
    for (const room of document.rooms) {
      const pts: { x: number; y: number }[] = [];
      const vmap = new Map(document.vertices.map((v) => [v.id, v]));
      for (const wid of room.wallIds) {
        const wall = document.walls.find((w) => w.id === wid);
        if (!wall) continue;
        const start = vmap.get(wall.startVertexId);
        if (!start) continue;
        pts.push({ x: start.x, y: start.y });
      }
      if (pts.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(sx(pts[0].x), sy(pts[0].y));
      for (let i = 1; i < pts.length; i++) ctx.lineTo(sx(pts[i].x), sy(pts[i].y));
      ctx.closePath();
      ctx.fillStyle = room.fill ?? 'rgba(100,140,120,0.15)';
      ctx.fill();
    }

    // Walls
    ctx.strokeStyle = '#4a6b5a';
    ctx.lineWidth = Math.max(1, sw((document.layers[0]?.height ?? 2.7) * 0.05));
    for (const wall of document.walls) {
      const start = indexes.verticesById.get(wall.startVertexId);
      const end = indexes.verticesById.get(wall.endVertexId);
      if (!start || !end) continue;
      ctx.beginPath();
      ctx.moveTo(sx(start.x), sy(start.y));
      ctx.lineTo(sx(end.x), sy(end.y));
      ctx.stroke();
    }

    // Viewport rectangle
    const [vx, vy, vw, vh] = cameraViewBox(camera, viewport);
    ctx.strokeStyle = '#c15e3e';
    ctx.lineWidth = 1.5;
    ctx.fillStyle = 'rgba(193, 94, 62, 0.08)';
    const rx = sx(vx);
    const ry = sy(vy);
    const rw = sw(vw);
    const rh = sw(vh);
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);

    // Selected entity indicator (small dot)
    ctx.fillStyle = '#c15e3e';
    for (const id of selectedIds) {
      const item = document.items.find((e) => e.id === id);
      if (item) {
        ctx.beginPath();
        ctx.arc(sx(item.transform.x), sy(item.transform.y), 3, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      const label = document.labels.find((e) => e.id === id);
      if (label) {
        ctx.beginPath();
        ctx.arc(sx(label.position.x), sy(label.position.y), 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, [document, camera, viewport, selectedIds]);

  return (
    <div ref={containerRef} className={`minimap${className ? ` ${className}` : ''}`} role="navigation" aria-label="Plan minimap">
      <canvas ref={canvasRef} width={180} height={140} style={{ width: 180, height: 140 }} />
    </div>
  );
}
