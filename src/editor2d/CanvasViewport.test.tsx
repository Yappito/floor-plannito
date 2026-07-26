import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CommandProvider } from '../commands/CommandProvider';
import { createDefaultProject, createId } from '../domain/defaults';
import type { FloorPlanDatabase } from '../persistence/database';
import { createDocumentStore } from '../state/documentStore';
import { useWorkspaceStore } from '../state/workspaceStore';
import { PlanEditor, CANVAS_VIEWPORT_SVG_ELEMENT_THRESHOLD, estimateSvgElementCount, setCanvasViewportThresholdOverride } from './PlanEditor';

const capturedPointers = new WeakMap<SVGSVGElement, Set<number>>();

beforeAll(() => {
  class ResizeObserverMock { observe() {} unobserve() {} disconnect() {} }
  class PointerEventMock extends MouseEvent {
    pointerId: number;
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 0; this.pointerType = init.pointerType ?? ''; }
  }
  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  vi.stubGlobal('PointerEvent', PointerEventMock);
  // jsdom does not implement canvas 2d; stub getContext to return null so CanvasViewport's
  // draw effect early-returns cleanly without the "Not implemented" warning.
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null);
  Object.defineProperties(SVGSVGElement.prototype, {
    setPointerCapture: { configurable: true, value(this: SVGSVGElement, pointerId: number) { const p = capturedPointers.get(this) ?? new Set<number>(); p.add(pointerId); capturedPointers.set(this, p); } },
    hasPointerCapture: { configurable: true, value(this: SVGSVGElement, pointerId: number) { return capturedPointers.get(this)?.has(pointerId) ?? false; } },
    releasePointerCapture: { configurable: true, value(this: SVGSVGElement, pointerId: number) { capturedPointers.get(this)?.delete(pointerId); } },
  });
});

afterEach(() => {
  cleanup();
  useWorkspaceStore.getState().reset();
  setCanvasViewportThresholdOverride(null);
  (HTMLCanvasElement.prototype.getContext as unknown as { mockReturnValue(value: CanvasRenderingContext2D | null): void }).mockReturnValue(null);
});
afterAll(() => {
  vi.unstubAllGlobals();
  delete (SVGSVGElement.prototype as Partial<SVGSVGElement>).setPointerCapture;
  delete (SVGSVGElement.prototype as Partial<SVGSVGElement>).hasPointerCapture;
  delete (SVGSVGElement.prototype as Partial<SVGSVGElement>).releasePointerCapture;
});

/** A project with a handful of walls, items, labels, and dimensions — small enough for jsdom. */
function smallProject(wallCount = 6) {
  const document = createDefaultProject();
  const layerId = document.layers[0].id;
  for (let i = 0; i < wallCount; i += 1) {
    const x = i * 2;
    const a = { id: createId(), layerId, x, y: 0 };
    const b = { id: createId(), layerId, x: x + 1.8, y: 0 };
    document.vertices.push(a, b);
    document.walls.push({ id: `wall-${i}`, layerId, startVertexId: a.id, endVertexId: b.id, thickness: 0.12, height: 2.7 });
  }
  document.items.push({ id: createId(), layerId, category: 'table', catalogItemId: 'table-dining-4', customItemId: null, transform: { x: 1, y: 1, elevation: 0, rotation: 0 }, width: 0.6, depth: 0.45, height: 0.75, locked: false, color: null, materialTag: null });
  document.labels.push({ id: createId(), layerId, text: 'Room', position: { x: 1, y: 2 }, rotation: 0, fontSize: 0.24 });
  document.dimensions.push({ id: createId(), layerId, start: { x: 0, y: 0 }, end: { x: 2, y: 0 }, offset: -0.18, labelOverride: null, kind: 'linear', vertex: null, chainGroupId: null, chainType: null, styleId: null });
  return document;
}

describe('canvas viewport threshold logic', () => {
  it('CANVAS_VIEWPORT_SVG_ELEMENT_THRESHOLD is set at the evidence-based large-fixture point', () => {
    // P0.2 large fixture: 36,009 SVG elements / 247 ms mount (within budget).
    expect(CANVAS_VIEWPORT_SVG_ELEMENT_THRESHOLD).toBe(36_000);
  });

  it('estimateSvgElementCount matches the per-entity weights', () => {
    const document = smallProject(6);
    // 6 walls × 4 + 0 openings × 3 + 1 item × 2 + 1 label + 1 dimension × 5 + 0 backgrounds = 32
    expect(estimateSvgElementCount(document)).toBe(6 * 4 + 0 * 3 + 1 * 2 + 1 + 1 * 5);
  });

  it('the P0.2 large corpus stays below the threshold (validated corpus uses SVG)', async () => {
    const { generatePerformanceFixture } = await import('../performance/corpus');
    const fixture = generatePerformanceFixture('large');
    expect(estimateSvgElementCount(fixture.document)).toBeLessThanOrEqual(CANVAS_VIEWPORT_SVG_ELEMENT_THRESHOLD);
  });
});

describe('PlanEditor canvas viewport rendering', () => {
  it('renders SVG visual elements and no canvas underlay below the threshold (default project)', () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    // Below the threshold: the SVG defs (grid patterns) and the grid background rect are rendered.
    expect(editor.querySelectorAll('defs')).toHaveLength(1);
    expect(editor.querySelector('rect[x="-10000"]')).not.toBeNull();
    expect(editor.parentElement?.querySelector('canvas.plan-canvas')).toBeNull();
  });

  it('renders the canvas underlay and drops visual SVG elements above the threshold', () => {
    // Lower the threshold so the small project activates the canvas path without rendering 9k+ SVG elements.
    setCanvasViewportThresholdOverride(0);
    const store = createDocumentStore(smallProject(6));
    const { container } = render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const canvas = container.querySelector('canvas.plan-canvas') as HTMLCanvasElement | null;
    expect(canvas).not.toBeNull();
    expect(canvas?.getAttribute('aria-hidden')).toBe('true');
    const svg = screen.getByRole('application', { name: '2D floor plan editor' });
    // The SVG accessibility surface is preserved.
    expect(svg.tagName).toBe('svg');
    expect(svg.getAttribute('role')).toBe('application');
    // Above the threshold: visual SVG elements (defs, grid rect, wall-line) are NOT rendered.
    expect(svg.querySelectorAll('defs')).toHaveLength(0);
    expect(svg.querySelectorAll('.wall-line')).toHaveLength(0);
    // Entity-hit lines/rects remain for every entity type (walls, items, labels, dimensions) —
    // full pointer-selection parity above the threshold. 6 walls + 1 item + 1 label + 1 dimension = 9.
    expect(svg.querySelectorAll('.entity-hit')).toHaveLength(9);
  });

  it('preserves the accessible entity-list surface above the threshold', () => {
    setCanvasViewportThresholdOverride(0);
    const store = createDocumentStore(smallProject(6));
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const entityList = document.querySelector('.entity-list');
    expect(entityList).not.toBeNull();
    // 6 walls + 1 item + 1 label + 1 dimension = 9 entity buttons.
    expect(entityList?.querySelectorAll('button').length).toBe(9);
  });

  it('selecting a wall via the entity-hit line works above the threshold (selection parity)', async () => {
    setCanvasViewportThresholdOverride(0);
    const store = createDocumentStore(smallProject(6));
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const svg = screen.getByRole('application', { name: '2D floor plan editor' });
    const hitLine = svg.querySelector('.entity-hit') as SVGLineElement;
    expect(hitLine).not.toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.pointerDown(hitLine, { button: 0 });
    expect(useWorkspaceStore.getState().selectedIds.length).toBe(1);
  });

  it('selecting a wall via the accessible entity-list button works above the threshold', async () => {
    setCanvasViewportThresholdOverride(0);
    const store = createDocumentStore(smallProject(6));
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true'));
    const wallButton = screen.getByRole('button', { name: 'Wall 1' });
    fireEvent.click(wallButton);
    expect(useWorkspaceStore.getState().selectedIds.length).toBe(1);
  });

  it('selecting an item via its entity-hit rect works above the threshold (pointer parity for non-wall entities)', async () => {
    setCanvasViewportThresholdOverride(0);
    const store = createDocumentStore(smallProject(6));
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const svg = screen.getByRole('application', { name: '2D floor plan editor' });
    // The item's entity-hit rect is the 7th .entity-hit element (after 6 wall hit-lines).
    const hitRects = svg.querySelectorAll('.entity-hit');
    const itemHitRect = Array.from(hitRects).find((el) => el.tagName === 'rect') as SVGRectElement | null;
    expect(itemHitRect).not.toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.pointerDown(itemHitRect!, { button: 0 });
    expect(useWorkspaceStore.getState().selectedIds.length).toBe(1);
  });

  it('uses transparent, geometry-matching structural hit overlays above the threshold', () => {
    setCanvasViewportThresholdOverride(0);
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const columnId = createId();
    const railingId = createId();
    document.columns.push({ id: columnId, layerId, shape: 'rectangular', x: 2, y: 3, rotation: Math.PI / 4, width: 0.4, depth: 0.6, height: 2.7 });
    document.railings.push({ id: railingId, layerId, vertices: [{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 3, y: 1 }], height: 0.9, offset: 0 });
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const svg = screen.getByRole('application', { name: '2D floor plan editor' });

    const columnHit = svg.querySelector(`[data-eid="${columnId}"]`);
    expect(columnHit?.tagName).toBe('rect');
    expect(columnHit).toHaveAttribute('fill', 'transparent');
    expect(columnHit?.getAttribute('transform')).toContain('rotate(45');
    const railingHit = svg.querySelector(`[data-eid="${railingId}"]`);
    expect(railingHit?.tagName).toBe('polyline');
    expect(railingHit).toHaveAttribute('fill', 'none');
    expect(railingHit).toHaveAttribute('points', '0,0 1,2 3,1');
    expect(svg.querySelector(`rect[data-eid="${railingId}"]`)).toBeNull();
  });

  it('draws Canvas railings at the SVG-matching 0.08 world-space width', async () => {
    setCanvasViewportThresholdOverride(0);
    const railingStrokes: number[] = [];
    const target: Record<PropertyKey, unknown> = {
      strokeStyle: '',
      lineWidth: 0,
      stroke() {
        if (target.strokeStyle === '#8a7a60') railingStrokes.push(target.lineWidth as number);
      },
    };
    const context = new Proxy(target, {
      get(object, property) {
        if (!(property in object)) object[property] = vi.fn();
        return object[property];
      },
      set(object, property, value) { object[property] = value; return true; },
    }) as unknown as CanvasRenderingContext2D;
    const getContext = HTMLCanvasElement.prototype.getContext as unknown as { mockReturnValue(value: CanvasRenderingContext2D | null): void };
    getContext.mockReturnValue(context);
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    document.railings.push({ id: createId(), layerId, vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }], height: 0.9, offset: 0 });
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    await waitFor(() => expect(railingStrokes).toContain(0.08));
    getContext.mockReturnValue(null);
  });
});
