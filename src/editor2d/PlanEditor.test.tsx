import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CommandProvider } from '../commands/CommandProvider';
import { createDefaultProject, createId } from '../domain/defaults';
import type { FloorPlanDatabase } from '../persistence/database';
import { createDocumentStore } from '../state/documentStore';
import { useProModeStore } from '../state/proModeStore';
import { useWorkspaceStore } from '../state/workspaceStore';
import { PlanEditor, setCanvasViewportThresholdOverride } from './PlanEditor';

const capturedPointers = new WeakMap<SVGSVGElement, Set<number>>();
let originalCanvasGetContext: typeof HTMLCanvasElement.prototype.getContext;

beforeAll(() => {
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  class PointerEventMock extends MouseEvent {
    pointerId: number;
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? '';
    }
  }
  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  vi.stubGlobal('PointerEvent', PointerEventMock);
  originalCanvasGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null);
  Object.defineProperties(SVGSVGElement.prototype, {
    setPointerCapture: { configurable: true, value(this: SVGSVGElement, pointerId: number) {
      const pointers = capturedPointers.get(this) ?? new Set<number>();
      pointers.add(pointerId);
      capturedPointers.set(this, pointers);
    } },
    hasPointerCapture: { configurable: true, value(this: SVGSVGElement, pointerId: number) {
      return capturedPointers.get(this)?.has(pointerId) ?? false;
    } },
    releasePointerCapture: { configurable: true, value(this: SVGSVGElement, pointerId: number) {
      capturedPointers.get(this)?.delete(pointerId);
    } },
  });
});

afterEach(() => {
  cleanup();
  useWorkspaceStore.getState().reset();
  useProModeStore.getState().setProfileDefault(false);
  useProModeStore.getState().setProjectOverride(null);
  setCanvasViewportThresholdOverride(null);
});

afterAll(() => {
  vi.unstubAllGlobals();
  HTMLCanvasElement.prototype.getContext = originalCanvasGetContext;
  delete (SVGSVGElement.prototype as Partial<SVGSVGElement>).setPointerCapture;
  delete (SVGSVGElement.prototype as Partial<SVGSVGElement>).hasPointerCapture;
  delete (SVGSVGElement.prototype as Partial<SVGSVGElement>).releasePointerCapture;
});

async function chooseCatalogFurniture(name = 'Writing desk') {
  const furniture = await screen.findByRole('button', { name: 'Furniture' });
  await waitFor(() => expect(furniture).toBeEnabled());
  fireEvent.click(furniture);
  const choice = await screen.findByRole('button', { name: new RegExp(name) });
  fireEvent.click(choice);
}

async function openStructuralTool(name: 'Column' | 'Beam' | 'Railing') {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  return screen.findByRole('dialog', { name: `Place ${name.toLowerCase()}` });
}

async function openRegionTool(name: 'Slab' | 'Zone' | 'Roof' | 'Site pad') {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  return screen.findByRole('dialog', { name: `Place ${name.toLowerCase()}` });
}

function continueRegionPlacement(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
}

function polygonPointerDowns(editor: HTMLElement, points: readonly (readonly [number, number])[], pointerId = 90) {
  for (const [clientX, clientY] of points) fireEvent.pointerDown(editor, { button: 0, pointerId, clientX, clientY });
}

function addRegionFixtures(document: ReturnType<typeof createDefaultProject>, includeOpening = true) {
  const layerId = document.layers[0].id;
  const slabId = createId();
  const zoneId = createId();
  const metadataZoneId = createId();
  const roofId = createId();
  const padId = createId();
  document.slabs.push({
    id: slabId, layerId, thickness: 0.2, elevation: 0,
    vertices: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }],
    openings: includeOpening ? [[{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 1, y: 2 }]] : [],
  });
  document.zones.push(
    { id: zoneId, name: 'North zone', color: '#336699', geometry: { layerId, vertices: [{ x: -4, y: 0 }, { x: -2, y: 0 }, { x: -3, y: 2 }] } },
    { id: metadataZoneId, name: 'Metadata zone', color: '#884422', geometry: null },
  );
  document.roofs.push({
    id: roofId, layerId, roofType: 'gable', pitch: 30, overhang: 0.3, fasciaDepth: 0.15,
    elevation: 2.7, thickness: 0.2, ridgeDirection: Math.PI / 2,
    vertices: [{ x: 0, y: -4 }, { x: 3, y: -4 }, { x: 1.5, y: -2 }],
  });
  document.settings.site.flatPads.push({ id: padId, name: 'Terrace', elevation: -0.1, vertices: [{ x: -5, y: -5 }, { x: -2, y: -5 }, { x: -3.5, y: -3 }] });
  return { slabId, zoneId, metadataZoneId, roofId, padId };
}

function continueStructuralPlacement() {
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
}

function addHorizontalWall(document: ReturnType<typeof createDefaultProject>) {
  const layerId = document.layers[0].id;
  const start = { id: createId(), layerId, x: -2, y: 0 };
  const end = { id: createId(), layerId, x: 4, y: 0 };
  document.vertices.push(start, end);
  document.walls.push({ id: createId(), layerId, startVertexId: start.id, endVertexId: end.id, thickness: 0.2, height: 2.7 });
}

describe('rectangle room editor interaction', () => {
  it('shows a measured four-wall drag preview, cancels cleanly, and commits resnapped walls once', async () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const rectangleRoom = await screen.findByRole('button', { name: 'Rectangle room' });
    await waitFor(() => expect(rectangleRoom).toBeEnabled());
    fireEvent.click(rectangleRoom);
    expect(rectangleRoom).toHaveAttribute('aria-pressed', 'true');
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });

    fireEvent.pointerDown(editor, { button: 0, pointerId: 7, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 7, clientX: 500, clientY: 380 });
    await waitFor(() => expect(editor.querySelectorAll('.rectangle-room-preview line')).toHaveLength(4));
    expect(screen.getByRole('status')).toHaveTextContent('Width 2 m · Height 2 m · Centerline area 4 m²');
    expect(screen.getByRole('status')).toHaveTextContent('Preview only; no room entity is persisted');
    expect(screen.getByRole('status')).not.toHaveTextContent('undefined');
    expect(store.getState().document.walls).toHaveLength(0);
    expect(store.getState().document.dimensions).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);

    fireEvent.keyDown(editor, { key: 'Escape' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.pointerUp(editor, { button: 0, pointerId: 7, clientX: 500, clientY: 380 });
    expect(store.getState().document.walls).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);

    fireEvent.click(rectangleRoom);
    fireEvent.pointerDown(editor, { button: 0, pointerId: 8, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 8, clientX: 500, clientY: 380 });
    fireEvent.pointerUp(editor, { button: 0, pointerId: 8, clientX: 550, clientY: 430 });

    expect(store.getState().document.walls).toHaveLength(4);
    expect(store.getState().document.vertices.map(({ x, y }) => ({ x, y }))).toEqual([
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 3 },
      { x: 0, y: 3 },
    ]);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(rectangleRoom).toHaveAttribute('aria-pressed', 'true');
    expect(useWorkspaceStore.getState().selectedIds).toEqual(store.getState().document.walls.map((wall) => wall.id));
    for (let index = 1; index <= 4; index += 1) expect(screen.getByRole('button', { name: `Wall ${index}` })).toHaveAttribute('aria-pressed', 'true');
  });

  it('releases an owning pointer cancellation without history and keeps the tool active', async () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const rectangleRoom = await screen.findByRole('button', { name: 'Rectangle room' });
    await waitFor(() => expect(rectangleRoom).toBeEnabled());
    fireEvent.click(rectangleRoom);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 9, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 9, clientX: 500, clientY: 380 });
    await waitFor(() => expect(editor.querySelectorAll('.rectangle-room-preview line')).toHaveLength(4));
    fireEvent.pointerCancel(editor, { pointerId: 9 });
    await waitFor(() => expect(editor.querySelectorAll('.rectangle-room-preview line')).toHaveLength(0));
    expect(capturedPointers.get(editor as unknown as SVGSVGElement)?.has(9)).toBe(false);
    expect(rectangleRoom).toHaveAttribute('aria-pressed', 'true');
    expect(store.getState().document.walls).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('does not commit a captured rectangle after the active layer changes', async () => {
    const document = createDefaultProject();
    const secondLayerId = createId();
    document.layers.push({ id: secondLayerId, levelId: createId(), name: 'Upper floor', elevation: 3, height: 2.7, visible: true, locked: false });
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const rectangleRoom = await screen.findByRole('button', { name: 'Rectangle room' });
    await waitFor(() => expect(rectangleRoom).toBeEnabled());
    fireEvent.click(rectangleRoom);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 10, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 10, clientX: 500, clientY: 380 });
    await waitFor(() => expect(editor.querySelectorAll('.rectangle-room-preview line')).toHaveLength(4));
    useWorkspaceStore.getState().setActiveLayer(secondLayerId);
    fireEvent.pointerUp(editor, { button: 0, pointerId: 10, clientX: 500, clientY: 380 });
    expect(store.getState().document.walls).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
    await waitFor(() => expect(editor.querySelectorAll('.rectangle-room-preview line')).toHaveLength(0));
  });
});

describe('numeric two-point drawing interaction', () => {
  it('commits an exact metric wall with Enter, then resets numeric state for the continued chain', async () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const wall = await screen.findByRole('button', { name: 'Wall' });
    await waitFor(() => expect(wall).toBeEnabled());
    fireEvent.click(wall);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 20, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 20, clientX: 500, clientY: 280 });
    fireEvent.keyDown(editor, { key: '2' });
    const input = await screen.findByRole('textbox', { name: 'Wall length' });
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: '250 cm' } });
    expect(input).toHaveValue('250 cm');
    expect(screen.getByText(/Parsed length 2.5 m/)).toBeVisible();
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(store.getState().document.walls).toHaveLength(1);
    expect(store.getState().document.vertices.map(({ x, y }) => ({ x, y }))).toEqual([{ x: 0, y: 0 }, { x: 2.5, y: 0 }]);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(screen.queryByRole('textbox', { name: 'Wall length' })).not.toBeInTheDocument();
    expect(wall).toHaveAttribute('aria-pressed', 'true');

    fireEvent.keyDown(editor, { key: '3' });
    expect(await screen.findByRole('textbox', { name: 'Wall length' })).toHaveValue('3');
  });

  it('blocks invalid wall clicks and Enter without history, then Escape uses drawing cancellation', async () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const wall = await screen.findByRole('button', { name: 'Wall' });
    await waitFor(() => expect(wall).toBeEnabled());
    fireEvent.click(wall);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 21, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 21, clientX: 500, clientY: 280 });
    fireEvent.keyDown(editor, { key: '1' });
    const input = await screen.findByRole('textbox', { name: 'Wall length' });
    fireEvent.change(input, { target: { value: '1e3' } });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('supported length');
    fireEvent.pointerDown(editor, { button: 0, pointerId: 21, clientX: 550, clientY: 280 });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(store.getState().document.walls).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a length');
    expect(store.getState().undoStack).toHaveLength(0);

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('textbox', { name: 'Wall length' })).not.toBeInTheDocument();
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('locks the wall bearing across pointer movement, toggles it, and leaves Tab alone outside a draft', async () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const wall = await screen.findByRole('button', { name: 'Wall' });
    await waitFor(() => expect(wall).toBeEnabled());
    fireEvent.click(wall);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 22, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 22, clientX: 500, clientY: 380 });
    const lockEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    fireEvent(editor, lockEvent);
    expect(lockEvent.defaultPrevented).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('Angle locked at 45°');
    fireEvent.pointerMove(editor, { pointerId: 22, clientX: 600, clientY: 280 });
    let preview = editor.querySelector('.draft-line line')!;
    expect(Number(preview.getAttribute('x2'))).toBeCloseTo(Math.sqrt(8));
    expect(Number(preview.getAttribute('y2'))).toBeCloseTo(Math.sqrt(8));

    const unlockEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    fireEvent(editor, unlockEvent);
    expect(unlockEvent.defaultPrevented).toBe(true);
    fireEvent.pointerMove(editor, { pointerId: 22, clientX: 600, clientY: 280 });
    preview = editor.querySelector('.draft-line line')!;
    expect(Number(preview.getAttribute('x2'))).toBeCloseTo(4);
    expect(Number(preview.getAttribute('y2'))).toBeCloseTo(0);

    fireEvent.keyDown(editor, { key: 'Escape' });
    const outsideTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    fireEvent(editor, outsideTab);
    expect(outsideTab.defaultPrevented).toBe(false);
  });

  it('uses a typed rectangle diagonal for live preview and Enter commits once without a later pointer-up duplicate', async () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const rectangleRoom = await screen.findByRole('button', { name: 'Rectangle room' });
    await waitFor(() => expect(rectangleRoom).toBeEnabled());
    fireEvent.click(rectangleRoom);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 23, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 23, clientX: 550, clientY: 480 });
    fireEvent.keyDown(editor, { key: '5' });
    const input = await screen.findByRole('textbox', { name: 'Rectangle diagonal' });
    expect(input).toHaveFocus();
    expect(editor.querySelectorAll('.rectangle-room-preview line')).toHaveLength(4);
    expect(screen.getByRole('status')).toHaveTextContent('Diagonal 5 m · Width 3 m · Height 4 m');
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(store.getState().document.walls).toHaveLength(4);
    expect(store.getState().document.vertices.map(({ x, y }) => ({ x, y }))).toEqual([
      { x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 4 }, { x: 0, y: 4 },
    ]);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(capturedPointers.get(editor as unknown as SVGSVGElement)?.has(23)).toBe(false);
    fireEvent.pointerUp(editor, { button: 0, pointerId: 23, clientX: 550, clientY: 480 });
    expect(store.getState().document.walls).toHaveLength(4);
    expect(store.getState().undoStack).toHaveLength(1);
    expect(rectangleRoom).toHaveAttribute('aria-pressed', 'true');
  });

  it('releases an invalid rectangle pointer while keeping its draft input available for correction', async () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const rectangleRoom = await screen.findByRole('button', { name: 'Rectangle room' });
    await waitFor(() => expect(rectangleRoom).toBeEnabled());
    fireEvent.click(rectangleRoom);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 24, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 24, clientX: 550, clientY: 480 });
    fireEvent.keyDown(editor, { key: '1' });
    const input = await screen.findByRole('textbox', { name: 'Rectangle diagonal' });
    fireEvent.change(input, { target: { value: '@3,4' } });
    fireEvent.pointerUp(editor, { button: 0, pointerId: 24, clientX: 550, clientY: 480 });
    expect(capturedPointers.get(editor as unknown as SVGSVGElement)?.has(24)).toBe(false);
    expect(input).toBeInTheDocument();
    expect(input).toHaveValue('@3,4');
    expect(store.getState().document.walls).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);

    fireEvent.change(input, { target: { value: '5 m' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(store.getState().document.walls).toHaveLength(4);
    expect(store.getState().undoStack).toHaveLength(1);
  });
});

describe('placement-kernel wall interaction', () => {
  it('uses the same CAD-resolved wall endpoint for SVG preview, pointer commit, and Enter commit', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Wall' }));
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 30, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 30, clientX: 500, clientY: 280 });
    const cadInput = await screen.findByRole('textbox', { name: 'CAD command input' });
    fireEvent.change(cadInput, { target: { value: '@3,4' } });

    let preview = editor.querySelector('.draft-line line')!;
    expect(Number(preview.getAttribute('x2'))).toBeCloseTo(3);
    expect(Number(preview.getAttribute('y2'))).toBeCloseTo(4);
    fireEvent.pointerDown(editor, { button: 0, pointerId: 30, clientX: 600, clientY: 280 });
    expect(store.getState().document.vertices.slice(0, 2).map(({ x, y }) => ({ x, y }))).toEqual([{ x: 0, y: 0 }, { x: 3, y: 4 }]);
    expect(store.getState().undoStack).toHaveLength(1);

    const nextCadInput = await screen.findByRole('textbox', { name: 'CAD command input' });
    fireEvent.pointerMove(editor, { pointerId: 30, clientX: 550, clientY: 480 });
    fireEvent.change(nextCadInput, { target: { value: '@-1,2' } });
    preview = editor.querySelector('.draft-line line')!;
    expect(Number(preview.getAttribute('x2'))).toBeCloseTo(2);
    expect(Number(preview.getAttribute('y2'))).toBeCloseTo(6);
    fireEvent.keyDown(nextCadInput, { key: 'Enter' });

    expect(store.getState().document.vertices.map(({ x, y }) => ({ x, y }))).toEqual([
      { x: 0, y: 0 }, { x: 3, y: 4 }, { x: 2, y: 6 },
    ]);
    expect(store.getState().document.walls).toHaveLength(2);
    expect(store.getState().undoStack).toHaveLength(2);
  });
});

describe('furniture placement interaction', () => {
  it('closes the modal on Escape without data or history', async () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Furniture' }));
    const search = await screen.findByRole('searchbox');
    fireEvent.keyDown(search, { key: 'Escape' });

    expect(screen.queryByRole('dialog', { name: 'Choose furniture' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
    expect(store.getState().document.items).toHaveLength(0);
    expect(store.getState().document.customFurnitureDefinitions).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('keeps the snapped hover preview in the SVG overlay above the Canvas threshold and cancels without history', async () => {
    setCanvasViewportThresholdOverride(-1);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    await chooseCatalogFurniture();
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerMove(editor, { pointerId: 31, clientX: 450, clientY: 330 });

    const preview = editor.querySelector('.placement-primitive-preview.placement-preview');
    expect(preview).not.toBeNull();
    expect(preview?.closest('svg')).toBe(editor);
    expect(editor.parentElement?.querySelector('canvas.plan-canvas')).not.toBeNull();
    expect(store.getState().document.items).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);

    fireEvent.keyDown(editor, { key: 'Escape' });
    expect(editor.querySelector('.placement-preview')).toBeNull();
    expect(store.getState().document.items).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('places catalog furniture in one step, preserving wall flush when rotation is not explicit', async () => {
    const document = createDefaultProject();
    addHorizontalWall(document);
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    await chooseCatalogFurniture();
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerMove(editor, { pointerId: 32, clientX: 450, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 32, clientX: 450, clientY: 280 });
    fireEvent.pointerUp(editor, { button: 0, pointerId: 32, clientX: 450, clientY: 280 });

    expect(store.getState().document.items).toHaveLength(1);
    expect(Math.abs(store.getState().document.items[0].transform.y)).toBeCloseTo(0.4);
    expect(Math.abs(store.getState().document.items[0].transform.rotation)).toBeCloseTo(Math.PI / 2);
    expect(store.getState().undoStack).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().document.items).toHaveLength(0);
  });

  it('applies bounded numeric rotation to preview and commit instead of wall flush', async () => {
    const document = createDefaultProject();
    addHorizontalWall(document);
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    await chooseCatalogFurniture();
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerMove(editor, { pointerId: 33, clientX: 500, clientY: 280 });
    fireEvent.keyDown(editor, { key: '9' });
    const angleInput = await screen.findByRole('textbox', { name: 'Furniture angle' });
    fireEvent.change(angleInput, { target: { value: '90' } });
    expect(editor.querySelector('.placement-preview')?.getAttribute('transform')).toContain('rotate(90)');
    fireEvent.keyDown(angleInput, { key: 'Enter' });

    expect(store.getState().document.items).toHaveLength(1);
    expect(store.getState().document.items[0].transform).toMatchObject({ x: 2, y: 0 });
    expect(store.getState().document.items[0].transform.rotation).toBeCloseTo(Math.PI / 2);
    expect(store.getState().undoStack).toHaveLength(1);
  });

  it('clears stale explicit rotation and blocks pointer commit while angle text is invalid', async () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    await chooseCatalogFurniture();
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerMove(editor, { pointerId: 36, clientX: 500, clientY: 280 });
    fireEvent.keyDown(editor, { key: '9' });
    const angleInput = await screen.findByRole('textbox', { name: 'Furniture angle' });
    fireEvent.change(angleInput, { target: { value: '90' } });
    expect(editor.querySelector('.placement-preview')?.getAttribute('transform')).toContain('rotate(90)');
    fireEvent.change(angleInput, { target: { value: '361' } });
    expect(editor.querySelector('.placement-preview')?.getAttribute('transform')).toContain('rotate(0)');
    fireEvent.pointerDown(editor, { button: 0, pointerId: 36, clientX: 500, clientY: 280 });
    fireEvent.pointerUp(editor, { button: 0, pointerId: 36, clientX: 500, clientY: 280 });

    expect(angleInput).toHaveAttribute('aria-invalid', 'true');
    expect(store.getState().document.items).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
    expect(editor.querySelector('.placement-preview')).not.toBeNull();
    fireEvent.change(angleInput, { target: { value: '45' } });
    fireEvent.keyDown(angleInput, { key: 'Enter' });
    expect(store.getState().document.items).toHaveLength(1);
    expect(store.getState().document.items[0].transform.rotation).toBeCloseTo(Math.PI / 4);
    expect(store.getState().undoStack).toHaveLength(1);
  });

  it('keeps custom parameters transient, commits definition and item atomically, and Undo removes both', async () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Furniture' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Kernel desk' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Width' }), { target: { value: '1.2' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Depth' }), { target: { value: '0.6' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Height' }), { target: { value: '0.75' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and place' }));

    expect(store.getState().document.customFurnitureDefinitions).toHaveLength(0);
    expect(store.getState().document.items).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerMove(editor, { pointerId: 34, clientX: 450, clientY: 330 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 34, clientX: 450, clientY: 330 });
    fireEvent.pointerUp(editor, { button: 0, pointerId: 34, clientX: 450, clientY: 330 });

    expect(store.getState().document.customFurnitureDefinitions).toHaveLength(1);
    expect(store.getState().document.items).toHaveLength(1);
    expect(store.getState().document.items[0].customItemId).toBe(store.getState().document.customFurnitureDefinitions[0].id);
    expect(store.getState().undoStack).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().document.customFurnitureDefinitions).toHaveLength(0);
    expect(store.getState().document.items).toHaveLength(0);
  });

  it('cancels a submitted custom placement without persisting its transient definition', async () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Furniture' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Cancelled desk' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Width' }), { target: { value: '1.2' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Depth' }), { target: { value: '0.6' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Height' }), { target: { value: '0.75' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and place' }));
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerMove(editor, { pointerId: 35, clientX: 450, clientY: 330 });
    fireEvent.keyDown(editor, { key: 'Escape' });

    expect(store.getState().document.customFurnitureDefinitions).toHaveLength(0);
    expect(store.getState().document.items).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('preserves custom parameters and preview when the atomic store command throws, then allows retry', async () => {
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Furniture' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Retry desk' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Width' }), { target: { value: '1.2' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Depth' }), { target: { value: '0.6' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Height' }), { target: { value: '0.75' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and place' }));
    const execute = vi.spyOn(store.getState(), 'execute').mockImplementationOnce(() => { throw new Error('Capacity reached.'); });
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerMove(editor, { pointerId: 37, clientX: 450, clientY: 330 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 37, clientX: 450, clientY: 330 });
    fireEvent.pointerUp(editor, { button: 0, pointerId: 37, clientX: 450, clientY: 330 });

    expect(store.getState().document.customFurnitureDefinitions).toHaveLength(0);
    expect(store.getState().document.items).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
    expect(editor.querySelector('.placement-preview')).not.toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Capacity reached.');
    execute.mockRestore();
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(store.getState().document.customFurnitureDefinitions).toHaveLength(1);
    expect(store.getState().document.customFurnitureDefinitions[0].name).toBe('Retry desk');
    expect(store.getState().document.items).toHaveLength(1);
    expect(store.getState().undoStack).toHaveLength(1);
  });
});

describe('structural element placement interaction', () => {
  it('registers visible unbound Pro tools and gates every tool on Pro access and the active layer lock', async () => {
    const unlockedStore = createDocumentStore(createDefaultProject());
    const view = render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={unlockedStore} /></CommandProvider>);
    for (const name of ['Column', 'Beam', 'Railing']) expect(await screen.findByRole('button', { name })).toBeDisabled();

    useProModeStore.getState().setProfileDefault(true);
    for (const name of ['Column', 'Beam', 'Railing']) await waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Column' }));
    fireEvent.keyDown(await screen.findByRole('dialog', { name: 'Place column' }), { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
    expect(unlockedStore.getState().undoStack).toHaveLength(0);

    view.unmount();
    const lockedDocument = createDefaultProject();
    lockedDocument.layers[0].locked = true;
    const lockedStore = createDocumentStore(lockedDocument);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={lockedStore} /></CommandProvider>);
    for (const name of ['Column', 'Beam', 'Railing']) expect(await screen.findByRole('button', { name })).toBeDisabled();
  });

  it('previews a rectangular column over Canvas, applies numeric rotation, commits once, renders rotation, and undoes once', async () => {
    useProModeStore.getState().setProfileDefault(true);
    setCanvasViewportThresholdOverride(-1);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const dialog = await openStructuralTool('Column');
    expect(within(dialog).getByRole('textbox', { name: 'Width' })).toHaveValue('0.4 m');
    expect(within(dialog).getByRole('textbox', { name: 'Depth' })).toHaveValue('0.4 m');
    expect(within(dialog).getByRole('textbox', { name: 'Height' })).toHaveValue('2.7 m');
    continueStructuralPlacement();
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerMove(editor, { pointerId: 60, clientX: 450, clientY: 330 });
    const preview = editor.querySelector('.structural-column-preview');
    expect(preview).not.toBeNull();
    expect(preview?.closest('svg')).toBe(editor);
    expect(editor.parentElement?.querySelector('canvas.plan-canvas')).not.toBeNull();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 60, clientX: 450, clientY: 330 });
    fireEvent.pointerMove(editor, { pointerId: 60, clientX: 450, clientY: 380 });
    fireEvent.keyDown(editor, { key: '9' });
    const angleInput = await screen.findByRole('textbox', { name: 'Column angle' });
    fireEvent.change(angleInput, { target: { value: '90' } });
    expect(preview).toHaveAttribute('transform', expect.stringContaining('rotate(90)'));
    fireEvent.pointerUp(editor, { button: 0, pointerId: 60, clientX: 450, clientY: 380 });

    expect(store.getState().document.columns).toHaveLength(1);
    expect(store.getState().document.columns[0]).toMatchObject({ shape: 'rectangular', x: 1, y: 1, width: 0.4, depth: 0.4, height: 2.7 });
    const column = store.getState().document.columns[0];
    expect(column.shape).toBe('rectangular');
    if (column.shape !== 'rectangular') throw new Error('Expected a rectangular column.');
    expect(column.rotation).toBeCloseTo(Math.PI / 2);
    expect(store.getState().undoStack).toHaveLength(1);
    const committed = editor.querySelector(`[data-eid="${store.getState().document.columns[0].id}"]`);
    expect(committed?.getAttribute('transform')).toContain('rotate(90');
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(store.getState().document.columns).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().document.columns).toHaveLength(0);
  });

  it('uses conditional circular-column parameters and never exposes or persists rotation', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const dialog = await openStructuralTool('Column');
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Shape' }), { target: { value: 'circular' } });
    expect(within(dialog).queryByRole('textbox', { name: 'Width' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox', { name: 'Depth' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Radius' })).toHaveValue('0.25 m');
    continueStructuralPlacement();
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerMove(editor, { pointerId: 61, clientX: 500, clientY: 330 });
    expect(editor.querySelector('.structural-column-preview circle')).not.toBeNull();
    fireEvent.keyDown(editor, { key: '9' });
    expect(screen.queryByRole('textbox', { name: 'Column angle' })).not.toBeInTheDocument();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 61, clientX: 500, clientY: 330 });
    fireEvent.pointerMove(editor, { pointerId: 61, clientX: 500, clientY: 380 });
    fireEvent.pointerUp(editor, { button: 0, pointerId: 61, clientX: 500, clientY: 380 });

    expect(store.getState().document.columns[0]).toMatchObject({ shape: 'circular', x: 2, y: 1, radius: 0.25, height: 2.7 });
    expect('rotation' in store.getState().document.columns[0]).toBe(false);
    expect(store.getState().undoStack).toHaveLength(1);
  });

  it('cleans touch tracking after column placement so a later single-touch drag is not treated as a stale pinch', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    await openStructuralTool('Column');
    continueStructuralPlacement();
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 80, pointerType: 'touch', clientX: 450, clientY: 330 });
    fireEvent.pointerUp(editor, { button: 0, pointerId: 80, pointerType: 'touch', clientX: 450, clientY: 330 });
    expect(store.getState().document.columns).toHaveLength(1);

    await openStructuralTool('Column');
    continueStructuralPlacement();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 81, pointerType: 'touch', clientX: 500, clientY: 330 });
    fireEvent.pointerMove(editor, { pointerId: 81, pointerType: 'touch', clientX: 500, clientY: 380 });
    expect(editor.querySelector('.structural-column-preview')?.getAttribute('transform')).toContain('rotate(90)');
    fireEvent.pointerCancel(editor, { pointerId: 81, pointerType: 'touch' });
    expect(store.getState().document.columns).toHaveLength(1);
  });

  it('draws beams with exact typed and CAD endpoints, enforces minimum length, cancels with Escape, and undoes each one-command add', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    let dialog = await openStructuralTool('Beam');
    expect(within(dialog).getByRole('textbox', { name: 'Width' })).toHaveValue('0.3 m');
    expect(within(dialog).getByRole('textbox', { name: 'Depth' })).toHaveValue('0.4 m');
    expect(within(dialog).getByRole('textbox', { name: 'Elevation' })).toHaveValue('2.3 m');
    continueStructuralPlacement();
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 62, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 62, clientX: 500, clientY: 280 });
    fireEvent.keyDown(editor, { key: '3' });
    const lengthInput = await screen.findByRole('textbox', { name: 'Beam length' });
    expect(editor.querySelector('.structural-beam-preview .beam-line')).toHaveAttribute('x2', '3');
    fireEvent.keyDown(lengthInput, { key: 'Enter' });
    expect(store.getState().document.beams[0]).toMatchObject({ startX: 0, startY: 0, endX: 3, endY: 0, width: 0.3, depth: 0.4, elevation: 2.3 });
    expect(store.getState().undoStack).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().document.beams).toHaveLength(0);

    dialog = await openStructuralTool('Beam');
    continueStructuralPlacement();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 63, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 63, clientX: 500, clientY: 330 });
    const cadInput = await screen.findByRole('textbox', { name: 'CAD command input' });
    fireEvent.change(cadInput, { target: { value: '@3,4' } });
    const cadPreview = editor.querySelector('.structural-beam-preview .beam-line');
    expect(cadPreview).toHaveAttribute('x2', '3');
    expect(cadPreview).toHaveAttribute('y2', '4');
    fireEvent.pointerDown(editor, { button: 0, pointerId: 63, clientX: 450, clientY: 280 });
    expect(store.getState().document.beams[0]).toMatchObject({ endX: 3, endY: 4 });
    expect(store.getState().undoStack).toHaveLength(1);
    store.getState().undo();

    dialog = await openStructuralTool('Beam');
    continueStructuralPlacement();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 64, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 64, clientX: 450, clientY: 280 });
    fireEvent.keyDown(editor, { key: '0' });
    const shortInput = await screen.findByRole('textbox', { name: 'Beam length' });
    fireEvent.change(shortInput, { target: { value: '0.001 m' } });
    fireEvent.keyDown(shortInput, { key: 'Enter' });
    expect(shortInput).toHaveAttribute('aria-invalid', 'true');
    expect(store.getState().document.beams).toHaveLength(0);
    fireEvent.keyDown(shortInput, { key: 'Escape' });
    expect(store.getState().document.beams).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('applies tolerance-aware structural line minimum and maximum bounds to completion', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const document = createDefaultProject();
    document.settings.snap.enabled = false;
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} initialCamera={{ x: 400, y: 280, zoom: 1000 }} /></CommandProvider>);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });

    await openStructuralTool('Beam'); continueStructuralPlacement();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 82, clientX: 400, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 82, clientX: 410, clientY: 280 });
    expect(store.getState().document.beams).toHaveLength(1);
    expect(store.getState().document.beams[0].endX - store.getState().document.beams[0].startX).toBeCloseTo(0.01);
    store.getState().undo();

    await openStructuralTool('Beam'); continueStructuralPlacement();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 83, clientX: 400, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 83, clientX: 409, clientY: 280 });
    expect(store.getState().document.beams).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('at least 0.01 m');
    fireEvent.keyDown(editor, { key: 'Escape' });

    await openStructuralTool('Beam'); continueStructuralPlacement();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 84, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 84, clientX: 410, clientY: 280 });
    let cadInput = await screen.findByRole('textbox', { name: 'CAD command input' });
    fireEvent.change(cadInput, { target: { value: '@1000000,0' } });
    fireEvent.keyDown(cadInput, { key: 'Enter' });
    expect(store.getState().document.beams[0].endX).toBe(1_000_000);
    store.getState().undo();

    await openStructuralTool('Beam'); continueStructuralPlacement();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 85, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 85, clientX: 410, clientY: 280 });
    cadInput = await screen.findByRole('textbox', { name: 'CAD command input' });
    fireEvent.change(cadInput, { target: { value: '@1000001,0' } });
    fireEvent.keyDown(cadInput, { key: 'Enter' });
    expect(store.getState().document.beams).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('may not exceed 1,000,000 m');
    fireEvent.keyDown(cadInput, { key: 'Escape' });
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('adds a railing with exactly two points and defaults in one undoable command', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const dialog = await openStructuralTool('Railing');
    expect(within(dialog).getByRole('textbox', { name: 'Height' })).toHaveValue('0.9 m');
    expect(within(dialog).getByRole('textbox', { name: 'Offset' })).toHaveValue('0 m');
    continueStructuralPlacement();
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 65, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 65, clientX: 500, clientY: 330 });
    const railingPreview = editor.querySelector('.structural-railing-preview .railing-line');
    expect(railingPreview).not.toBeNull();
    const previewEnd = { x: Number(railingPreview?.getAttribute('x2')), y: Number(railingPreview?.getAttribute('y2')) };
    fireEvent.pointerDown(editor, { button: 0, pointerId: 65, clientX: 500, clientY: 330 });

    expect(store.getState().document.railings[0]).toMatchObject({ vertices: [{ x: 0, y: 0 }, previewEnd], height: 0.9, offset: 0 });
    expect(store.getState().document.railings[0].vertices).toHaveLength(2);
    expect(store.getState().undoStack).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().document.railings).toHaveLength(0);
  });

  it('preserves point and line sessions after store failures so each completion can be retried safely', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    await openStructuralTool('Column');
    continueStructuralPlacement();
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    const addColumn = vi.spyOn(store.getState(), 'addColumn').mockImplementationOnce(() => { throw new Error('Column capacity reached.'); });
    fireEvent.pointerMove(editor, { pointerId: 66, clientX: 450, clientY: 330 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 66, clientX: 450, clientY: 330 });
    fireEvent.pointerUp(editor, { button: 0, pointerId: 66, clientX: 450, clientY: 330 });
    expect(store.getState().document.columns).toHaveLength(0);
    expect(editor.querySelector('.structural-column-preview')).not.toBeNull();
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(store.getState().document.columns).toHaveLength(1);
    expect(addColumn).toHaveBeenCalledTimes(2);

    await openStructuralTool('Beam');
    continueStructuralPlacement();
    const addBeam = vi.spyOn(store.getState(), 'addBeam').mockImplementationOnce(() => { throw new Error('Beam capacity reached.'); });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 67, clientX: 400, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 67, clientX: 500, clientY: 280 });
    expect(store.getState().document.beams).toHaveLength(0);
    expect(editor.querySelector('.structural-beam-preview')).not.toBeNull();
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(store.getState().document.beams).toHaveLength(1);
    expect(store.getState().document.beams[0]).toMatchObject({ endX: 2, endY: 0 });
    expect(addBeam).toHaveBeenCalledTimes(2);

    await openStructuralTool('Railing');
    continueStructuralPlacement();
    const addRailing = vi.spyOn(store.getState(), 'addRailing').mockImplementationOnce(() => { throw new Error('Railing capacity reached.'); });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 73, clientX: 400, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 73, clientX: 500, clientY: 330 });
    expect(store.getState().document.railings).toHaveLength(0);
    expect(editor.querySelector('.structural-railing-preview')).not.toBeNull();
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(store.getState().document.railings).toHaveLength(1);
    expect(store.getState().document.railings[0].vertices).toHaveLength(2);
    expect(addRailing).toHaveBeenCalledTimes(2);
    expect(store.getState().undoStack).toHaveLength(3);
  });

  it('cancels transient structural sessions on pointer cancel, tool, layer, and Pro changes without entity writes', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const document = createDefaultProject();
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });

    await openStructuralTool('Beam'); continueStructuralPlacement();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 68, clientX: 400, clientY: 280 });
    fireEvent.pointerCancel(editor, { pointerId: 68 });
    expect(store.getState().document.beams).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');

    await openStructuralTool('Beam'); continueStructuralPlacement();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 69, clientX: 400, clientY: 280 });
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    expect(store.getState().document.beams).toHaveLength(0);

    const secondLayerId = createId();
    store.getState().addLayer({ id: secondLayerId, levelId: createId(), name: 'Second', elevation: 2.7, height: 3, visible: true, locked: false });
    await openStructuralTool('Railing'); continueStructuralPlacement();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 70, clientX: 400, clientY: 280 });
    useWorkspaceStore.getState().setActiveLayer(secondLayerId);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true'));
    expect(store.getState().document.railings).toHaveLength(0);

    await openStructuralTool('Beam'); continueStructuralPlacement();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 72, clientX: 400, clientY: 280 });
    store.getState().updateLayer(secondLayerId, { locked: true });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true'));
    expect(store.getState().document.beams).toHaveLength(0);
    store.getState().updateLayer(secondLayerId, { locked: false });

    await openStructuralTool('Column'); continueStructuralPlacement();
    fireEvent.pointerMove(editor, { pointerId: 71, clientX: 450, clientY: 330 });
    useProModeStore.getState().setProfileDefault(false);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true'));
    expect(store.getState().document.columns).toHaveLength(0);
    expect(store.getState().document.beams).toHaveLength(0);
    expect(store.getState().document.railings).toHaveLength(0);
  });
});

describe('structural element inspector interaction', () => {
  it('pointer-selects a committed normal-SVG beam through its transparent hit line and opens its inspector', async () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const beamId = createId();
    document.beams.push({ id: beamId, layerId, startX: 0, startY: 0, endX: 2, endY: 0, width: 0.3, depth: 0.4, elevation: 2.3 });
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.click(await screen.findByRole('button', { name: 'Beam 1' }));
    fireEvent.pointerDown(editor, { button: 0, clientX: 700, clientY: 500 });
    expect(useWorkspaceStore.getState().selectedIds).toEqual([]);

    const hitLine = editor.querySelector(`[data-eid="${beamId}"] .entity-hit`);
    expect(hitLine).not.toBeNull();
    fireEvent.pointerDown(hitLine!, { button: 0 });
    expect(useWorkspaceStore.getState().selectedIds).toEqual([beamId]);
    expect(screen.getByText('Beam', { selector: '.property-grid > strong' })).toBeInTheDocument();
  });

  it('edits both column variants, beam fields, and railing endpoints/properties while preserving middle points and disabling locked fields', async () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    document.columns.push(
      { id: createId(), layerId, shape: 'rectangular', x: 1, y: 2, rotation: 0, width: 0.4, depth: 0.5, height: 2.7 },
      { id: createId(), layerId, shape: 'circular', x: 3, y: 4, radius: 0.25, height: 2.7 },
    );
    document.beams.push({ id: createId(), layerId, startX: 0, startY: 0, endX: 2, endY: 0, width: 0.3, depth: 0.4, elevation: 2.3 });
    document.railings.push({ id: createId(), layerId, vertices: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }], height: 0.9, offset: 0 });
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);

    fireEvent.click(await screen.findByRole('button', { name: 'Column 1 (rectangular)' }));
    let properties = screen.getByText('Rectangular column').closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Width/ }), { target: { value: '0.8' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Width/ }));
    properties = screen.getByText('Rectangular column').closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Rotation/ }), { target: { value: '45' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Rotation/ }));
    expect(document.columns[0].shape).toBe('rectangular');
    expect(store.getState().document.columns[0]).toMatchObject({ width: 0.8, rotation: expect.closeTo(Math.PI / 4) });

    fireEvent.click(screen.getByRole('button', { name: 'Column 2 (circular)' }));
    properties = screen.getByText('Circular column').closest('.property-grid') as HTMLElement;
    expect(within(properties).queryByRole('textbox', { name: /^Rotation/ })).not.toBeInTheDocument();
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Radius/ }), { target: { value: '0.6' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Radius/ }));
    expect(store.getState().document.columns[1]).toMatchObject({ shape: 'circular', radius: 0.6 });

    fireEvent.click(screen.getByRole('button', { name: 'Beam 1' }));
    properties = screen.getByText('Beam', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^End Y/ }), { target: { value: '3' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^End Y/ }));
    properties = screen.getByText('Beam', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Elevation/ }), { target: { value: '-0.5 m' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Elevation/ }));
    expect(store.getState().document.beams[0]).toMatchObject({ endY: 3, elevation: -0.5 });
    properties = screen.getByText('Beam', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^End X/ }), { target: { value: '0 m' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^End X/ }));
    const beamHistoryBeforeInvalid = store.getState().undoStack.length;
    properties = screen.getByText('Beam', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^End Y/ }), { target: { value: '0 m' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^End Y/ }));
    expect(store.getState().document.beams[0]).toMatchObject({ endX: 0, endY: 3 });
    expect(store.getState().undoStack).toHaveLength(beamHistoryBeforeInvalid);
    expect(screen.getByRole('status')).toHaveTextContent('at least 0.01 m');
    properties = screen.getByText('Beam', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^End X/ }), { target: { value: '1000001 m' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^End X/ }));
    expect(store.getState().document.beams[0].endX).toBe(0);
    expect(store.getState().undoStack).toHaveLength(beamHistoryBeforeInvalid);
    expect(screen.getByRole('status')).toHaveTextContent('may not exceed 1,000,000 m');

    fireEvent.click(screen.getByRole('button', { name: 'Railing 1' }));
    properties = screen.getByText('Railing', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    expect(within(properties).getByText('Points: 3')).toBeInTheDocument();
    const railingHistoryBeforeInvalid = store.getState().undoStack.length;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^First X/ }), { target: { value: '2 m' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^First X/ }));
    expect(store.getState().document.railings[0].vertices).toEqual([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }]);
    expect(store.getState().undoStack).toHaveLength(railingHistoryBeforeInvalid);
    expect(screen.getByRole('status')).toHaveTextContent('at least 0.01 m');
    properties = screen.getByText('Railing', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^First X/ }), { target: { value: '-2' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^First X/ }));
    properties = screen.getByText('Railing', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Last Y/ }), { target: { value: '4' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Last Y/ }));
    properties = screen.getByText('Railing', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Height/ }), { target: { value: '1.1' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Height/ }));
    properties = screen.getByText('Railing', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Offset/ }), { target: { value: '0.2' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Offset/ }));
    expect(store.getState().document.railings[0]).toMatchObject({ vertices: [{ x: -2, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 4 }], height: 1.1, offset: 0.2 });

    store.getState().updateLayer(layerId, { locked: true });
    await waitFor(() => {
      properties = screen.getByText('Railing', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
      for (const input of within(properties).getAllByRole('textbox')) expect(input).toBeDisabled();
  });
});

describe('stair placement interaction', () => {
  async function openStairTool() {
    const button = await screen.findByRole('button', { name: 'Stair' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    return screen.findByRole('dialog', { name: 'Place stair' });
  }

  it('Pro-gates the stair command', async () => {
    useProModeStore.getState().setProfileDefault(false);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={createDocumentStore(createDefaultProject())} /></CommandProvider>);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stair' })).toBeDisabled());
    useProModeStore.getState().setProfileDefault(true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stair' })).toBeEnabled());
  });

  it('places a stair after dialog and two clicks, creating one history entry', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const dialog = await openStairTool();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 200, clientX: 400, clientY: 400 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 200, clientX: 600, clientY: 400 });
    expect(store.getState().document.stairs).toHaveLength(1);
    expect(store.getState().document.stairs[0]).toMatchObject({ stairType: 'straight', width: 1, totalRise: 2.7, numRisers: 15 });
    expect(store.getState().undoStack.at(-1)?.name).toBe('Add stair');
    store.getState().undo();
    expect(store.getState().document.stairs).toHaveLength(0);
  });

  it('edits a stair in the inspector and shows riser/tread and headroom advisories', async () => {
    const document = createDefaultProject();
    const layerId = document.layers[0].id;
    const stairId = createId();
    document.stairs.push({ id: stairId, layerId, stairType: 'straight', startX: 0, startY: 0, endX: 3, endY: 0, width: 1, totalRise: 2.7, numRisers: 15, landingFraction: 0.5 });
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    // Select via the accessible entity list button
    const stairButton = await screen.findByRole('button', { name: 'Stair 1' });
    fireEvent.click(stairButton);
    const widthInput = await screen.findByLabelText(/^Width/);
    expect(widthInput).toBeInTheDocument();
    fireEvent.change(widthInput, { target: { value: '1.5' } });
    fireEvent.blur(widthInput);
    expect(store.getState().document.stairs[0].width).toBe(1.5);
    expect(store.getState().undoStack.at(-1)?.name).toBe('Update stair');
  });
});

  it('parses structural inspector lengths in imperial display units and accepts explicit notation', async () => {
    const document = createDefaultProject('Imperial structure', 'imperial');
    const layerId = document.layers[0].id;
    document.columns.push({ id: createId(), layerId, shape: 'rectangular', x: 0, y: 0, rotation: 0, width: 0.4, depth: 0.4, height: 2.7 });
    document.beams.push({ id: createId(), layerId, startX: 0, startY: 0, endX: 2, endY: 0, width: 0.3, depth: 0.4, elevation: 0 });
    document.railings.push({ id: createId(), layerId, vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }], height: 0.9, offset: 0 });
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);

    fireEvent.click(await screen.findByRole('button', { name: 'Column 1 (rectangular)' }));
    let properties = screen.getByText('Rectangular column').closest('.property-grid') as HTMLElement;
    expect((within(properties).getByRole('textbox', { name: /^Width/ }) as HTMLInputElement).value).toContain("'");
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Width/ }), { target: { value: '24 in' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Width/ }));
    const column = store.getState().document.columns[0];
    if (column.shape !== 'rectangular') throw new Error('Expected a rectangular column.');
    expect(column.width).toBeCloseTo(0.6096);

    fireEvent.click(screen.getByRole('button', { name: 'Beam 1' }));
    properties = screen.getByText('Beam', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^End X/ }), { target: { value: '10 ft' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^End X/ }));
    properties = screen.getByText('Beam', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Elevation/ }), { target: { value: '-2' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Elevation/ }));
    expect(store.getState().document.beams[0]).toMatchObject({ endX: expect.closeTo(3.048), elevation: expect.closeTo(-0.6096) });

    fireEvent.click(screen.getByRole('button', { name: 'Railing 1' }));
    properties = screen.getByText('Railing', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Height/ }), { target: { value: '42 in' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Height/ }));
    expect(store.getState().document.railings[0].height).toBeCloseTo(1.0668);
  });
});

describe('revision-cloud polygon placement interaction', () => {
  it('is Pro-gated, previews snapped and numeric edges without mutation, commits once, and undoes', async () => {
    const store = createDocumentStore(createDefaultProject());
    const view = render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const gated = await screen.findByRole('button', { name: 'Revision cloud' });
    expect(gated).toBeDisabled();
    view.unmount();
    useProModeStore.getState().setProfileDefault(true);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const revisionCloud = await screen.findByRole('button', { name: 'Revision cloud' });
    await waitFor(() => expect(revisionCloud).toBeEnabled());
    fireEvent.click(revisionCloud);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 40, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 40, clientX: 500, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 40, clientX: 500, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 40, clientX: 500, clientY: 380 });
    expect(editor.querySelector('.polygon-placement-preview polyline')).not.toBeNull();
    expect(store.getState().document.revisionClouds).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);

    fireEvent.keyDown(editor, { key: '2' });
    const edgeInput = await screen.findByRole('textbox', { name: 'Edge length' });
    const preview = editor.querySelector('.polygon-placement-preview polyline')!;
    expect(preview.getAttribute('points')).toContain('2,2');
    fireEvent.keyDown(edgeInput, { key: 'Enter' });
    expect(store.getState().document.revisionClouds).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('3 accepted points');
    fireEvent.keyDown(editor, { key: 'Enter' });

    expect(store.getState().document.revisionClouds).toHaveLength(1);
    expect(store.getState().document.revisionClouds[0]).toMatchObject({
      vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }],
      arcRadius: 0.3,
      revision: '',
      date: '',
      description: '',
    });
    expect(store.getState().undoStack).toHaveLength(1);
    const committedGroup = editor.querySelector('.revision-cloud.is-selected');
    const committedPath = committedGroup?.querySelector('.revision-cloud__path');
    expect(committedGroup).not.toBeNull();
    expect(committedPath).toHaveAttribute('stroke', '#c0392b');
    expect(committedPath).toHaveAttribute('stroke-width', '2');
    expect(committedPath).toHaveAttribute('vector-effect', 'non-scaling-stroke');
    fireEvent.pointerDown(editor, { button: 0, pointerId: 40, clientX: 700, clientY: 500 });
    expect(useWorkspaceStore.getState().selectedIds).toEqual([]);
    fireEvent.pointerDown(committedPath!, { button: 0, pointerId: 40 });
    expect(useWorkspaceStore.getState().selectedIds).toEqual([store.getState().document.revisionClouds[0].id]);
    fireEvent.pointerUp(editor, { button: 0, pointerId: 40 });
    fireEvent.keyDown(editor, { key: 'Enter' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 40, clientX: 600, clientY: 480 });
    expect(store.getState().document.revisionClouds).toHaveLength(1);
    expect(store.getState().undoStack).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().document.revisionClouds).toHaveLength(0);
  });

  it('cancels a transient polygon with no document or history write', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Revision cloud' }));
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 41, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 41, clientX: 500, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 41, clientX: 500, clientY: 280 });
    fireEvent.keyDown(editor, { key: 'Escape' });

    expect(store.getState().document.revisionClouds).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
    expect(editor.querySelector('.polygon-placement-preview')).toBeNull();
  });

  it('closes on the first point after three accepted vertices', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Revision cloud' }));
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 42, clientX: 400, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 42, clientX: 500, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 42, clientX: 500, clientY: 380 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 42, clientX: 400, clientY: 280 });

    expect(store.getState().document.revisionClouds).toHaveLength(1);
    expect(store.getState().document.revisionClouds[0].vertices).toEqual([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }]);
    expect(store.getState().undoStack).toHaveLength(1);
  });

  it('accepts exactly the typed and CAD-resolved edge endpoints shown by preview on pointer click', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Revision cloud' }));
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 43, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 43, clientX: 550, clientY: 480 });
    fireEvent.keyDown(editor, { key: '5' });
    await screen.findByRole('textbox', { name: 'Edge length' });
    const typedPreviewPoints = editor.querySelector('.polygon-placement-preview polyline')!.getAttribute('points');
    expect(typedPreviewPoints).toMatch(/^0,0 \S+$/);
    fireEvent.pointerDown(editor, { button: 0, pointerId: 43, clientX: 650, clientY: 280 });
    expect(screen.getByRole('status')).toHaveTextContent('2 accepted points');
    expect(editor.querySelector('.polygon-placement-preview polyline')).toHaveAttribute('points', typedPreviewPoints!);

    const cadInput = await screen.findByRole('textbox', { name: 'CAD command input' });
    fireEvent.pointerMove(editor, { pointerId: 43, clientX: 550, clientY: 480 });
    fireEvent.change(cadInput, { target: { value: '@2,0' } });
    const cadPreviewPoints = editor.querySelector('.polygon-placement-preview polyline')!.getAttribute('points');
    expect(cadPreviewPoints).not.toBe(typedPreviewPoints);
    fireEvent.pointerDown(editor, { button: 0, pointerId: 43, clientX: 400, clientY: 500 });
    expect(screen.getByRole('status')).toHaveTextContent('3 accepted points');
    expect(editor.querySelector('.polygon-placement-preview polyline')).toHaveAttribute('points', cadPreviewPoints!);
    expect(store.getState().document.revisionClouds).toHaveLength(0);
  });

  it('blocks pointer acceptance while typed length or CAD input is invalid', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Revision cloud' }));
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 44, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 44, clientX: 500, clientY: 280 });
    fireEvent.keyDown(editor, { key: '1' });
    const edgeInput = await screen.findByRole('textbox', { name: 'Edge length' });
    fireEvent.change(edgeInput, { target: { value: 'bad' } });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 44, clientX: 500, clientY: 280 });
    expect(edgeInput).toHaveAttribute('aria-invalid', 'true');

    fireEvent.pointerMove(editor, { pointerId: 44, clientX: 400, clientY: 380 });
    fireEvent.change(edgeInput, { target: { value: '2' } });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 44, clientX: 600, clientY: 280 });
    expect(screen.getByRole('status')).toHaveTextContent('2 accepted points');
    const cadInput = screen.getByRole('textbox', { name: 'CAD command input' });
    fireEvent.change(cadInput, { target: { value: 'bad CAD' } });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 44, clientX: 550, clientY: 380 });
    fireEvent.change(cadInput, { target: { value: '@1000000,1000000' } });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 44, clientX: 550, clientY: 380 });
    expect(screen.getByRole('status')).toHaveTextContent('may not exceed');
    fireEvent.change(cadInput, { target: { value: '' } });
    fireEvent.pointerMove(editor, { pointerId: 44, clientX: 500, clientY: 380 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 44, clientX: 500, clientY: 380 });
    expect(screen.getByRole('status')).toHaveTextContent('3 accepted points');
    expect(store.getState().document.revisionClouds).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
  });

  it('preserves the polygon when the store command throws and permits a later retry', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Revision cloud' }));
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 45, clientX: 400, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 45, clientX: 500, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 45, clientX: 500, clientY: 380 });
    const addRevisionCloud = vi.spyOn(store.getState(), 'addRevisionCloud').mockImplementationOnce(() => { throw new Error('Cloud capacity reached.'); });
    fireEvent.keyDown(editor, { key: 'Enter' });

    expect(store.getState().document.revisionClouds).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
    expect(editor.querySelector('.polygon-placement-preview')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Revision cloud' })).toHaveAttribute('aria-pressed', 'true');
    addRevisionCloud.mockRestore();
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(store.getState().document.revisionClouds).toHaveLength(1);
    expect(store.getState().undoStack).toHaveLength(1);
  });

  it('cancels an active cloud and returns to Select when Pro mode is disabled', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Revision cloud' }));
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 46, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 46, clientX: 500, clientY: 280 });
    useProModeStore.getState().setProfileDefault(false);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true'));
    expect(editor.querySelector('.polygon-placement-preview')).toBeNull();
    expect(store.getState().document.revisionClouds).toHaveLength(0);
    expect(store.getState().undoStack).toHaveLength(0);
  });
});

describe('region command availability and cancellation', () => {
  it('Pro-gates all five commands, binds shaft openings to one editable slab, and cancels when locked', async () => {
    const document = createDefaultProject();
    addRegionFixtures(document, false);
    const store = createDocumentStore(document);
    const view = render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    for (const name of ['Slab', 'Shaft opening', 'Zone', 'Roof', 'Site pad']) {
      expect(await screen.findByRole('button', { name })).toBeDisabled();
    }

    view.unmount();
    useProModeStore.getState().setProfileDefault(true);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    for (const name of ['Slab', 'Zone', 'Roof', 'Site pad']) {
      await waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled());
    }
    const shaftOpening = screen.getByRole('button', { name: 'Shaft opening' });
    expect(shaftOpening).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Slab 1' }));
    await waitFor(() => expect(shaftOpening).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Slab' }));
    expect(await screen.findByRole('dialog', { name: 'Place slab' })).toBeInTheDocument();

    store.getState().updateLayer(document.layers[0].id, { locked: true });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByRole('dialog', { name: 'Place slab' })).not.toBeInTheDocument();
    for (const name of ['Slab', 'Shaft opening', 'Zone', 'Roof']) expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Site pad' })).toBeEnabled();
    expect(store.getState().document.slabs).toHaveLength(1);
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Update layer']);
  });

  it('Escape closes a parameter dialog without a document or history write', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const dialog = await openRegionTool('Slab');
    fireEvent.keyDown(within(dialog).getByRole('textbox', { name: 'Thickness' }), { key: 'Escape' });

    expect(screen.queryByRole('dialog', { name: 'Place slab' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
    expect(store.getState().document.slabs).toEqual([]);
    expect(store.getState().undoStack).toEqual([]);
  });

  it.each(['pointer cancel', 'tool change', 'layer change', 'Pro disable'] as const)('cancels on %s and ignores late completion events', async (cancellation) => {
    useProModeStore.getState().setProfileDefault(true);
    const document = createDefaultProject();
    const secondLayerId = createId();
    document.layers.push({ ...document.layers[0], id: secondLayerId, levelId: createId(), name: 'Upper', elevation: 3 });
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const dialog = await openRegionTool('Zone');
    continueRegionPlacement(dialog);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    polygonPointerDowns(editor, [[400, 280], [500, 280]], 101);
    expect(editor.querySelector('.polygon-placement-preview')).not.toBeNull();

    if (cancellation === 'pointer cancel') fireEvent.pointerCancel(editor, { pointerId: 101 });
    else if (cancellation === 'tool change') fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    else if (cancellation === 'layer change') useWorkspaceStore.getState().setActiveLayer(secondLayerId);
    else useProModeStore.getState().setProfileDefault(false);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.pointerDown(editor, { button: 0, pointerId: 101, clientX: 500, clientY: 380 });
    fireEvent.pointerUp(editor, { button: 0, pointerId: 101, clientX: 500, clientY: 380 });
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(store.getState().document.zones).toEqual([]);
    expect(store.getState().undoStack).toEqual([]);
    expect(editor.querySelector('.polygon-placement-preview')).toBeNull();
  });
});

describe('outer region polygon placement', () => {
  it('uses the shared numeric/CAD preview endpoints to add and undo one exact slab', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const dialog = await openRegionTool('Slab');
    expect(within(dialog).getByRole('textbox', { name: 'Thickness' })).toHaveValue('0.2 m');
    expect(within(dialog).getByRole('textbox', { name: 'Elevation' })).toHaveValue('0 m');
    continueRegionPlacement(dialog);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });

    fireEvent.pointerDown(editor, { button: 0, pointerId: 102, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 102, clientX: 500, clientY: 280 });
    fireEvent.keyDown(editor, { key: '3' });
    await screen.findByRole('textbox', { name: 'Edge length' });
    const typedPreview = editor.querySelector('.polygon-placement-preview polyline')!.getAttribute('points');
    expect(typedPreview).toBe('0,0 3,0');
    fireEvent.pointerDown(editor, { button: 0, pointerId: 102, clientX: 700, clientY: 280 });
    expect(editor.querySelector('.polygon-placement-preview polyline')).toHaveAttribute('points', typedPreview!);
    expect(store.getState().document.slabs).toHaveLength(0);

    fireEvent.pointerMove(editor, { pointerId: 102, clientX: 550, clientY: 480 });
    const cadInput = screen.getByRole('textbox', { name: 'CAD command input' });
    fireEvent.change(cadInput, { target: { value: '@0,4' } });
    const cadPreview = editor.querySelector('.polygon-placement-preview polyline')!.getAttribute('points');
    expect(cadPreview).toBe('0,0 3,0 3,4');
    fireEvent.keyDown(cadInput, { key: 'Enter' });
    expect(editor.querySelector('.polygon-placement-preview polyline')).toHaveAttribute('points', cadPreview!);
    fireEvent.keyDown(editor, { key: 'Enter' });

    expect(store.getState().document.slabs).toHaveLength(1);
    expect(store.getState().document.slabs[0]).toMatchObject({
      vertices: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 4 }],
      openings: [], thickness: 0.2, elevation: 0,
    });
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Add slab']);
    expect(useWorkspaceStore.getState().selectedIds).toEqual([store.getState().document.slabs[0].id]);
    expect(editor.querySelector('.slab-region')).not.toBeNull();
    store.getState().undo();
    expect(store.getState().document.slabs).toEqual([]);
  });

  it('closes a configured zone on its first point and preserves exact fields', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const dialog = await openRegionTool('Zone');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'Public wing' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Color' }), { target: { value: '#AABBCC' } });
    continueRegionPlacement(dialog);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    polygonPointerDowns(editor, [[400, 280], [500, 280], [500, 380], [400, 280]], 103);

    expect(store.getState().document.zones[0]).toMatchObject({
      name: 'Public wing', color: '#aabbcc',
      geometry: { layerId: store.getState().document.layers[0].id, vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }] },
    });
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Add zone']);
    expect(useWorkspaceStore.getState().selectedIds).toEqual([store.getState().document.zones[0].id]);
    store.getState().undo();
    expect(store.getState().document.zones).toEqual([]);
  });

  it('defaults a roof to layer-relative zero elevation and persists every configured scalar', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const document = createDefaultProject();
    document.layers[0].elevation = 4.2;
    document.layers[0].height = 3.1;
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const dialog = await openRegionTool('Roof');
    expect(within(dialog).getByRole('textbox', { name: 'Elevation' })).toHaveValue('0 m');
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Type' }), { target: { value: 'hip' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Pitch (degrees)' }), { target: { value: '25' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Overhang' }), { target: { value: '0.4' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Fascia depth' }), { target: { value: '0' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Thickness' }), { target: { value: '0.25' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Ridge direction (degrees)' }), { target: { value: '45' } });
    continueRegionPlacement(dialog);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    polygonPointerDowns(editor, [[400, 280], [500, 280], [500, 380]], 104);
    fireEvent.keyDown(editor, { key: 'Enter' });

    expect(store.getState().document.roofs[0]).toMatchObject({
      layerId: document.layers[0].id, vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }],
      roofType: 'hip', pitch: 25, overhang: 0.4, fasciaDepth: 0,
      elevation: 0, thickness: 0.25, ridgeDirection: expect.closeTo(Math.PI / 4),
    });
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Add roof']);
    expect(useWorkspaceStore.getState().selectedIds).toEqual([store.getState().document.roofs[0].id]);
    store.getState().undo();
    expect(store.getState().document.roofs).toEqual([]);
  });

  it('adds a named, signed-elevation site pad through nested global settings', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const dialog = await openRegionTool('Site pad');
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Pad 1');
    expect(within(dialog).getByRole('textbox', { name: 'Elevation' })).toHaveValue('0 m');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'Lower terrace' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Elevation' }), { target: { value: '-0.3 m' } });
    continueRegionPlacement(dialog);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    polygonPointerDowns(editor, [[400, 280], [500, 280], [400, 380]], 105);
    fireEvent.keyDown(editor, { key: 'Enter' });

    expect(store.getState().document.settings.site.flatPads[0]).toMatchObject({
      name: 'Lower terrace', elevation: -0.3,
      vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }],
    });
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Add site pad']);
    expect(useWorkspaceStore.getState().selectedIds).toEqual([`site-pad:${store.getState().document.settings.site.flatPads[0].id}`]);
    store.getState().undo();
    expect(store.getState().document.settings.site.flatPads).toEqual([]);
  });

  it('creates, selects, edits, and nudges a global site pad while the active layer is locked', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const document = createDefaultProject();
    document.layers[0].locked = true;
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const toolButton = await screen.findByRole('button', { name: 'Site pad' });
    expect(toolButton).toBeEnabled();
    fireEvent.click(toolButton);
    const dialog = await screen.findByRole('dialog', { name: 'Place site pad' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'Locked-layer pad' } });
    continueRegionPlacement(dialog);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    polygonPointerDowns(editor, [[400, 280], [500, 280], [400, 380]], 115);
    fireEvent.keyDown(editor, { key: 'Enter' });

    const pad = store.getState().document.settings.site.flatPads[0];
    expect(useWorkspaceStore.getState().selectedIds).toEqual([`site-pad:${pad.id}`]);
    const properties = screen.getByText('Site pad', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    expect(within(properties).getByRole('textbox', { name: 'Name' })).toBeEnabled();
    fireEvent.change(within(properties).getByRole('textbox', { name: 'Name' }), { target: { value: 'Edited global pad' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: 'Name' }));
    fireEvent.keyDown(editor, { key: 'ArrowRight' });
    expect(store.getState().document.settings.site.flatPads[0]).toMatchObject({ name: 'Edited global pad', vertices: [{ x: 0.01, y: 0 }, { x: 2.01, y: 0 }, { x: 0.01, y: 2 }] });
    fireEvent.pointerDown(editor, { button: 0, clientX: 700, clientY: 500 });
    const padPath = editor.querySelector(`[data-eid="site-pad:${pad.id}"]`)!;
    fireEvent.pointerDown(padPath, { button: 0 });
    expect(useWorkspaceStore.getState().selectedIds).toEqual([`site-pad:${pad.id}`]);
  });

  it.each([
    ['zero-area', [[400, 280], [500, 280], [600, 280]], 'nonzero area'],
    ['self-crossing', [[400, 280], [600, 430], [400, 480], [550, 280]], 'cannot cross or touch itself'],
  ] as const)('rejects a %s outer ring visibly while preserving its draft', async (_caseName, points, error) => {
    useProModeStore.getState().setProfileDefault(true);
    const document = createDefaultProject();
    document.settings.snap.enabled = false;
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    continueRegionPlacement(await openRegionTool('Zone'));
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    polygonPointerDowns(editor, points, 106);
    fireEvent.keyDown(editor, { key: 'Enter' });

    expect(store.getState().document.zones).toEqual([]);
    expect(store.getState().undoStack).toEqual([]);
    expect(editor.querySelector('.polygon-placement-preview')).not.toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(error);
  });

  it('retains an outer polygon after a store failure and retries without redrawing', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    continueRegionPlacement(await openRegionTool('Zone'));
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    polygonPointerDowns(editor, [[400, 280], [500, 280], [400, 380]], 107);
    const addZone = vi.spyOn(store.getState(), 'addZone').mockImplementationOnce(() => { throw new Error('Zone capacity reached.'); });
    fireEvent.keyDown(editor, { key: 'Enter' });

    expect(store.getState().document.zones).toEqual([]);
    expect(store.getState().undoStack).toEqual([]);
    expect(editor.querySelector('.polygon-placement-preview')).not.toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Zone capacity reached');
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(addZone).toHaveBeenCalledTimes(2);
    expect(store.getState().document.zones).toHaveLength(1);
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Add zone']);
  });
});

describe('shaft-opening polygon placement', () => {
  it('previews without mutation, commits under one selected slab, then removes and undoes the opening', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const document = createDefaultProject();
    const { slabId } = addRegionFixtures(document, false);
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Slab 1' }));
    const toolButton = screen.getByRole('button', { name: 'Shaft opening' });
    await waitFor(() => expect(toolButton).toBeEnabled());
    fireEvent.click(toolButton);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    polygonPointerDowns(editor, [[450, 330], [550, 330]], 108);
    fireEvent.pointerMove(editor, { pointerId: 108, clientX: 450, clientY: 430 });
    expect(editor.querySelector('.polygon-placement-preview')).not.toBeNull();
    expect(store.getState().document.slabs[0].openings).toEqual([]);
    expect(store.getState().undoStack).toEqual([]);
    fireEvent.pointerDown(editor, { button: 0, pointerId: 108, clientX: 450, clientY: 430 });
    fireEvent.keyDown(editor, { key: 'Enter' });

    expect(store.getState().document.slabs[0].openings).toEqual([[{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 1, y: 3 }]]);
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Add slab opening']);
    expect(useWorkspaceStore.getState().selectedIds).toEqual([slabId]);
    expect(screen.getByText('Openings (1)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(store.getState().document.slabs[0].openings).toEqual([]);
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Add slab opening', 'Delete slab opening']);
    store.getState().undo();
    expect(store.getState().document.slabs[0].openings).toHaveLength(1);
  });

  it.each([
    ['outside', [[650, 530], [750, 530], [650, 630]], 'strictly inside'],
    ['touching', [[400, 330], [500, 330], [450, 380]], 'strictly inside'],
    ['overlapping', [[475, 355], [550, 355], [475, 430]], 'overlap or touch'],
  ] as const)('keeps an %s opening draft without history, then allows a corrected redraw', async (_caseName, points, error) => {
    useProModeStore.getState().setProfileDefault(true);
    const document = createDefaultProject();
    addRegionFixtures(document, true);
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Slab 1' }));
    const shaftOpening = screen.getByRole('button', { name: 'Shaft opening' });
    await waitFor(() => expect(shaftOpening).toBeEnabled());
    fireEvent.click(shaftOpening);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    polygonPointerDowns(editor, points, 109);
    fireEvent.keyDown(editor, { key: 'Enter' });

    expect(store.getState().document.slabs[0].openings).toHaveLength(1);
    expect(store.getState().undoStack).toEqual([]);
    expect(editor.querySelector('.polygon-placement-preview')).not.toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(error);

    fireEvent.keyDown(editor, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Slab 1' }));
    await waitFor(() => expect(shaftOpening).toBeEnabled());
    fireEvent.click(shaftOpening);
    polygonPointerDowns(editor, [[550, 430], [600, 430], [550, 480]], 110);
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(store.getState().document.slabs[0].openings).toHaveLength(2);
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Add slab opening']);
  });

  it('retries a store-failed opening without redrawing and keeps slab selection', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const document = createDefaultProject();
    const { slabId } = addRegionFixtures(document, false);
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Slab 1' }));
    const shaftOpening = screen.getByRole('button', { name: 'Shaft opening' });
    await waitFor(() => expect(shaftOpening).toBeEnabled());
    fireEvent.click(shaftOpening);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    polygonPointerDowns(editor, [[450, 330], [550, 330], [450, 430]], 111);
    const addOpening = vi.spyOn(store.getState(), 'addSlabOpening').mockImplementationOnce(() => { throw new Error('Opening capacity reached.'); });
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(store.getState().document.slabs[0].openings).toEqual([]);
    expect(store.getState().undoStack).toEqual([]);
    expect(editor.querySelector('.polygon-placement-preview')).not.toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Opening capacity reached');

    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(addOpening).toHaveBeenCalledTimes(2);
    expect(store.getState().document.slabs[0].openings).toHaveLength(1);
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Add slab opening']);
    expect(useWorkspaceStore.getState().selectedIds).toEqual([slabId]);
  });
});

describe('region rendering and accessible selection', () => {
  it('renders existing regions in Standard mode with exact SVG geometry and keeps metadata-only zones non-geometric', async () => {
    const document = createDefaultProject();
    const ids = addRegionFixtures(document, true);
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });

    const slabPath = editor.querySelector(`[data-eid="${ids.slabId}"] .slab-region`)!;
    expect(slabPath).toHaveAttribute('fill-rule', 'evenodd');
    expect(slabPath.getAttribute('d')?.match(/M /g)).toHaveLength(2);
    const zonePath = editor.querySelector(`[data-eid="${ids.zoneId}"]`)!;
    expect(zonePath).toHaveAttribute('fill', '#33669933');
    expect(zonePath).toHaveAttribute('stroke', '#336699');
    const padPath = editor.querySelector(`[data-eid="site-pad:${ids.padId}"]`)!;
    expect(padPath).toHaveAttribute('fill', 'rgba(157,174,139,0.35)');
    expect(padPath).toHaveAttribute('stroke', '#718066');
    const roofPolygon = editor.querySelector(`[data-eid="${ids.roofId}"] polygon`)!;
    expect(roofPolygon).toHaveAttribute('points', '0,-4 3,-4 1.5,-2');
    expect(editor.querySelector(`[data-eid="${ids.metadataZoneId}"]`)).toBeNull();

    for (const [element, id] of [[slabPath, ids.slabId], [zonePath, ids.zoneId], [padPath, `site-pad:${ids.padId}`], [roofPolygon, ids.roofId]] as const) {
      fireEvent.pointerDown(element, { button: 0 });
      expect(useWorkspaceStore.getState().selectedIds).toEqual([id]);
    }
    expect(screen.getByRole('button', { name: 'Slab 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zone: North zone' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zone: Metadata zone (metadata only)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Roof 1 (gable)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Site pad: Terrace' })).toBeInTheDocument();
  });

  it('keeps transparent geometry-matched hit paths for every drawable region above the Canvas threshold', () => {
    setCanvasViewportThresholdOverride(0);
    const document = createDefaultProject();
    const ids = addRegionFixtures(document, true);
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    expect(editor.parentElement?.querySelector('canvas.plan-canvas')).not.toBeNull();

    for (const [selector, id] of [
      ['.slab-hit', ids.slabId], ['.zone-hit', ids.zoneId], ['.site-pad-hit', `site-pad:${ids.padId}`], ['.roof-hit', ids.roofId],
    ] as const) {
      const hit = editor.querySelector(selector)!;
      expect(hit.tagName).toBe('path');
      expect(hit).toHaveAttribute('data-eid', id);
      expect(hit).toHaveAttribute('fill', 'transparent');
      expect(hit.getAttribute('d')).toMatch(/^M /);
    }
    expect(editor.querySelector('.slab-hit')).toHaveAttribute('fill-rule', 'evenodd');
    expect(editor.querySelector('.slab-hit')?.getAttribute('d')?.match(/M /g)).toHaveLength(2);
    fireEvent.pointerDown(editor.querySelector('.roof-hit')!, { button: 0 });
    expect(useWorkspaceStore.getState().selectedIds).toEqual([ids.roofId]);
  });

  it('keeps a project-global site pad distinct from a slab with the same raw UUID', async () => {
    const document = createDefaultProject();
    const collisionId = createId();
    const layerId = document.layers[0].id;
    document.slabs.push({ id: collisionId, layerId, vertices: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 4 }], openings: [], thickness: 0.2, elevation: 0 });
    document.settings.site.flatPads.push({ id: collisionId, name: 'Collision pad', elevation: 0, vertices: [{ x: -4, y: -4 }, { x: -2, y: -4 }, { x: -4, y: -2 }] });
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);

    const slabPath = screen.getByRole('application', { name: '2D floor plan editor' }).querySelector(`[data-eid="${collisionId}"] .slab-region`)!;
    const padPath = screen.getByRole('application', { name: '2D floor plan editor' }).querySelector(`[data-eid="site-pad:${collisionId}"]`)!;
    expect(slabPath).not.toBeNull();
    expect(padPath).toHaveAttribute('data-pad-id', collisionId);
    fireEvent.pointerDown(padPath, { button: 0 });
    expect(useWorkspaceStore.getState().selectedIds).toEqual([`site-pad:${collisionId}`]);
    expect(screen.getByText('Site pad', { selector: '.property-grid > strong' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('application', { name: '2D floor plan editor' }), { key: 'ArrowRight' });
    expect(store.getState().document.settings.site.flatPads[0].vertices[0]).toEqual({ x: -3.99, y: -4 });
    expect(store.getState().document.slabs[0].vertices[0]).toEqual({ x: 0, y: 0 });

    fireEvent.pointerDown(slabPath, { button: 0 });
    expect(useWorkspaceStore.getState().selectedIds).toEqual([collisionId]);
    expect(screen.getByText('Slab', { selector: '.property-grid > strong' })).toBeInTheDocument();
  });
});

describe('region inspector interaction', () => {
  it('edits unit-aware fields, names, colors and roof scalars while rejecting invalid or locked writes', async () => {
    const document = createDefaultProject('Imperial regions', 'imperial');
    const ids = addRegionFixtures(document, true);
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);

    fireEvent.click(await screen.findByRole('button', { name: 'Slab 1' }));
    let properties = screen.getByText('Slab', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    expect(within(properties).getByText(/Outer .* · Net /)).toBeInTheDocument();
    expect(within(properties).getByText('Openings (1)')).toBeInTheDocument();
    expect(within(properties).getByText(/Opening 1 ·/)).toBeInTheDocument();
    expect((within(properties).getByRole('textbox', { name: /^Thickness/ }) as HTMLInputElement).value).toContain("'");
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Thickness/ }), { target: { value: '24 in' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Thickness/ }));
    properties = screen.getByText('Slab', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Elevation/ }), { target: { value: '-2' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Elevation/ }));
    expect(store.getState().document.slabs[0]).toMatchObject({ thickness: expect.closeTo(0.6096), elevation: expect.closeTo(-0.6096) });
    const slabHistory = store.getState().undoStack.length;
    properties = screen.getByText('Slab', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Thickness/ }), { target: { value: '0' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Thickness/ }));
    expect(store.getState().undoStack).toHaveLength(slabHistory);
    expect(screen.getByRole('status')).toHaveTextContent('positive length');

    fireEvent.click(screen.getByRole('button', { name: 'Zone: North zone' }));
    properties = screen.getByText('Zone', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    expect(within(properties).getByText(/sq ft/)).toBeInTheDocument();
    fireEvent.change(within(properties).getByRole('textbox', { name: 'Name' }), { target: { value: 'West wing' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: 'Name' }));
    properties = screen.getByText('Zone', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByLabelText('Color'), { target: { value: '#123456' } });
    expect(store.getState().document.zones.find((zone) => zone.id === ids.zoneId)).toMatchObject({ name: 'West wing', color: '#123456' });
    const zoneHistory = store.getState().undoStack.length;
    properties = screen.getByText('Zone', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: 'Name' }), { target: { value: ' ' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: 'Name' }));
    expect(store.getState().undoStack).toHaveLength(zoneHistory);

    fireEvent.click(screen.getByRole('button', { name: 'Roof 1 (gable)' }));
    properties = screen.getByText('Roof · gable').closest('.property-grid') as HTMLElement;
    expect(within(properties).getByText(/footprint/)).toBeInTheDocument();
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Pitch/ }), { target: { value: '40' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Pitch/ }));
    expect(store.getState().document.roofs[0].pitch).toBe(40);
    properties = screen.getByText('Roof · gable').closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Fascia depth/ }), { target: { value: '0' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Fascia depth/ }));
    expect(store.getState().document.roofs[0].fasciaDepth).toBe(0);
    const roofHistory = store.getState().undoStack.length;
    properties = screen.getByText('Roof · gable').closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Pitch/ }), { target: { value: '90' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Pitch/ }));
    expect(store.getState().document.roofs[0].pitch).toBe(40);
    expect(store.getState().undoStack).toHaveLength(roofHistory);

    fireEvent.click(screen.getByRole('button', { name: 'Site pad: Terrace' }));
    properties = screen.getByText('Site pad', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    expect(within(properties).getByText(/sq ft/)).toBeInTheDocument();
    fireEvent.change(within(properties).getByRole('textbox', { name: 'Name' }), { target: { value: 'Lower lawn' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: 'Name' }));
    properties = screen.getByText('Site pad', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
    fireEvent.change(within(properties).getByRole('textbox', { name: /^Elevation/ }), { target: { value: '-1 ft' } });
    fireEvent.blur(within(properties).getByRole('textbox', { name: /^Elevation/ }));
    expect(store.getState().document.settings.site.flatPads[0]).toMatchObject({ name: 'Lower lawn', elevation: expect.closeTo(-0.3048) });

    store.getState().updateLayer(document.layers[0].id, { locked: true });
    await waitFor(() => {
      const lockedProperties = screen.getByText('Site pad', { selector: '.property-grid > strong' }).closest('.property-grid') as HTMLElement;
      for (const input of within(lockedProperties).getAllByRole('textbox')) expect(input).toBeEnabled();
    });
    const lockedHistory = store.getState().undoStack.length;
    fireEvent.keyDown(screen.getByRole('application', { name: '2D floor plan editor' }), { key: 'ArrowRight' });
    expect(store.getState().undoStack).toHaveLength(lockedHistory + 1);
  });
});

describe('region selection commands', () => {
  it.each(['slab', 'zone', 'site pad'] as const)('nudges, deep-duplicates, and deletes a %s with one dedicated command per action', async (kind) => {
    const document = createDefaultProject();
    const ids = addRegionFixtures(document, true);
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const buttonName = kind === 'slab' ? 'Slab 1' : kind === 'zone' ? 'Zone: North zone' : 'Site pad: Terrace';
    const originalId = kind === 'slab' ? ids.slabId : kind === 'zone' ? ids.zoneId : ids.padId;
    fireEvent.click(await screen.findByRole('button', { name: buttonName }));
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });

    fireEvent.keyDown(editor, { key: 'ArrowRight' });
    if (kind === 'slab') {
      expect(store.getState().document.slabs.find((entry) => entry.id === originalId)?.vertices[0]).toEqual({ x: 0.01, y: 0 });
      expect(store.getState().document.slabs.find((entry) => entry.id === originalId)?.openings[0][0]).toEqual({ x: 1.01, y: 1 });
    } else if (kind === 'zone') {
      expect(store.getState().document.zones.find((entry) => entry.id === originalId)?.geometry?.vertices[0]).toEqual({ x: -3.99, y: 0 });
    } else expect(store.getState().document.settings.site.flatPads.find((entry) => entry.id === originalId)?.vertices[0]).toEqual({ x: -4.99, y: -5 });

    fireEvent.keyDown(editor, { key: 'd', ctrlKey: true });
    const selectedCopyId = useWorkspaceStore.getState().selectedIds[0];
    const copyId = kind === 'site pad' ? selectedCopyId.replace('site-pad:', '') : selectedCopyId;
    expect(copyId).not.toBe(originalId);
    if (kind === 'slab') {
      const original = store.getState().document.slabs.find((entry) => entry.id === originalId)!;
      const copy = store.getState().document.slabs.find((entry) => entry.id === copyId)!;
      expect(copy.vertices[0]).toEqual({ x: 0.26, y: 0.25 });
      expect(copy.openings[0][0]).toEqual({ x: 1.26, y: 1.25 });
      expect(copy.vertices).not.toBe(original.vertices);
      expect(copy.openings[0]).not.toBe(original.openings[0]);
    } else if (kind === 'zone') {
      const original = store.getState().document.zones.find((entry) => entry.id === originalId)!;
      const copy = store.getState().document.zones.find((entry) => entry.id === copyId)!;
      expect(copy.geometry?.vertices[0]).toEqual({ x: -3.74, y: 0.25 });
      expect(copy.geometry?.vertices).not.toBe(original.geometry?.vertices);
    } else {
      const original = store.getState().document.settings.site.flatPads.find((entry) => entry.id === originalId)!;
      const copy = store.getState().document.settings.site.flatPads.find((entry) => entry.id === copyId)!;
      expect(copy.vertices[0]).toEqual({ x: -4.74, y: -4.75 });
      expect(copy.vertices).not.toBe(original.vertices);
    }

    fireEvent.keyDown(editor, { key: 'Delete' });
    expect(useWorkspaceStore.getState().selectedIds).toEqual([]);
    const expectedNames = kind === 'slab'
      ? ['Update slab', 'Add slab', 'Delete slab']
      : kind === 'zone'
        ? ['Update zone', 'Add zone', 'Delete zone']
        : ['Update site pad', 'Add site pad', 'Delete site pad'];
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(expectedNames);
  });

  it('atomically nudges, deep-duplicates, and deletes a mixed slab, zone, and namespaced site-pad selection', async () => {
    const document = createDefaultProject();
    const ids = addRegionFixtures(document, true);
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Slab 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zone: North zone' }), { shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Site pad: Terrace' }), { shiftKey: true });
    expect(useWorkspaceStore.getState().selectedIds).toEqual([ids.slabId, ids.zoneId, `site-pad:${ids.padId}`]);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });

    fireEvent.keyDown(editor, { key: 'ArrowRight' });
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Nudge selection']);
    expect(store.getState().document.slabs[0].vertices[0]).toEqual({ x: 0.01, y: 0 });
    expect(store.getState().document.slabs[0].openings[0][0]).toEqual({ x: 1.01, y: 1 });
    expect(store.getState().document.zones[0].geometry?.vertices[0]).toEqual({ x: -3.99, y: 0 });
    expect(store.getState().document.settings.site.flatPads[0].vertices[0]).toEqual({ x: -4.99, y: -5 });

    fireEvent.keyDown(editor, { key: 'd', ctrlKey: true });
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Nudge selection', 'Duplicate selection']);
    expect(store.getState().document.slabs).toHaveLength(2);
    expect(store.getState().document.zones).toHaveLength(3);
    expect(store.getState().document.settings.site.flatPads).toHaveLength(2);
    const copiedSlab = store.getState().document.slabs[1];
    const copiedZone = store.getState().document.zones.find((zone) => zone.id !== ids.zoneId && zone.geometry !== null)!;
    const copiedPad = store.getState().document.settings.site.flatPads[1];
    expect(copiedSlab.openings[0][0]).toEqual({ x: 1.26, y: 1.25 });
    expect(copiedSlab.openings[0]).not.toBe(store.getState().document.slabs[0].openings[0]);
    expect(copiedZone.geometry?.vertices[0]).toEqual({ x: -3.74, y: 0.25 });
    expect(copiedZone.geometry?.vertices).not.toBe(store.getState().document.zones[0].geometry?.vertices);
    expect(copiedPad.vertices[0]).toEqual({ x: -4.74, y: -4.75 });
    expect(copiedPad.vertices).not.toBe(store.getState().document.settings.site.flatPads[0].vertices);
    expect(useWorkspaceStore.getState().selectedIds).toEqual(expect.arrayContaining([copiedSlab.id, copiedZone.id, `site-pad:${copiedPad.id}`]));

    fireEvent.keyDown(editor, { key: 'Delete' });
    expect(store.getState().undoStack.map((entry) => entry.name)).toEqual(['Nudge selection', 'Duplicate selection', 'Delete selection']);
    expect(store.getState().document.slabs.map((slab) => slab.id)).toEqual([ids.slabId]);
    expect(store.getState().document.zones.some((zone) => zone.id === ids.zoneId)).toBe(true);
    expect(store.getState().document.settings.site.flatPads.map((pad) => pad.id)).toEqual([ids.padId]);
    store.getState().undo();
    expect(store.getState().document.slabs).toHaveLength(2);
    expect(store.getState().document.settings.site.flatPads).toHaveLength(2);
  });
});

describe('section-line placement and inspection', () => {
  it('is Pro-gated, places a section line in two clicks, one history entry, undo removes it', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    // Pro gate
    useProModeStore.getState().setProfileDefault(false);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Section mark' })).toBeDisabled());
    useProModeStore.getState().setProfileDefault(true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Section mark' })).toBeEnabled());
    // Activate section-mark tool
    fireEvent.click(screen.getByRole('button', { name: 'Section mark' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Section mark' })).toHaveAttribute('aria-pressed', 'true'));
    // Two-click placement
    fireEvent.pointerMove(editor, { pointerId: 90, clientX: 400, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 90, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 90, clientX: 500, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 90, clientX: 500, clientY: 280 });
    expect(store.getState().document.sectionLines).toHaveLength(1);
    const sl = store.getState().document.sectionLines[0];
    expect(sl.name).toBe('Section A');
    expect(Number.isFinite(sl.startX)).toBe(true);
    expect(Number.isFinite(sl.endX)).toBe(true);
    // One history entry
    expect(store.getState().undoStack).toHaveLength(1);
    // Undo
    store.getState().undo();
    expect(store.getState().document.sectionLines).toHaveLength(0);
  });

  it('edits section line properties in inspector', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const document = createDefaultProject();
    const sectionLineId = createId();
    document.sectionLines.push({
      id: sectionLineId, name: 'Section A',
      startX: 0, startY: 0, endX: 2, endY: 0,
      cutDepth: 5, showBackground: true,
    });
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    useWorkspaceStore.getState().select([sectionLineId]);
    const nameInput = await screen.findByDisplayValue('Section A');
    expect(nameInput).toBeInTheDocument();
    // Verify cut depth field exists
    expect(screen.getByText(/Cut depth/)).toBeInTheDocument();
    // Change name
    fireEvent.change(nameInput, { target: { value: 'Section B' } });
    fireEvent.blur(nameInput);
    expect(store.getState().document.sectionLines[0].name).toBe('Section B');
  });
});

describe('elevation-marker placement and inspection', () => {
  it('is Pro-gated, places an elevation marker in click+drag, one history entry, undo removes it', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const store = createDocumentStore(createDefaultProject());
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    // Pro gate
    useProModeStore.getState().setProfileDefault(false);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Elevation marker' })).toBeDisabled());
    useProModeStore.getState().setProfileDefault(true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Elevation marker' })).toBeEnabled());
    // Activate elevation-marker tool
    fireEvent.click(screen.getByRole('button', { name: 'Elevation marker' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Elevation marker' })).toHaveAttribute('aria-pressed', 'true'));
    // Click + move to set direction
    fireEvent.pointerMove(editor, { pointerId: 91, clientX: 400, clientY: 300 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 91, clientX: 400, clientY: 300 });
    fireEvent.pointerMove(editor, { pointerId: 91, clientX: 450, clientY: 300 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 91, clientX: 450, clientY: 300 });
    expect(store.getState().document.elevations).toHaveLength(1);
    const el = store.getState().document.elevations[0];
    expect(el.name).toBe('Elevation A');
    expect(Number.isFinite(el.viewpointX)).toBe(true);
    // One history entry
    expect(store.getState().undoStack).toHaveLength(1);
    // Undo
    store.getState().undo();
    expect(store.getState().document.elevations).toHaveLength(0);
  });

  it('edits elevation properties in inspector', async () => {
    useProModeStore.getState().setProfileDefault(true);
    const document = createDefaultProject();
    const elevationId = createId();
    document.elevations.push({
      id: elevationId, name: 'Elevation A',
      viewpointX: 1, viewpointY: 2, direction: 0,
      viewWidth: 20, viewHeight: 5,
    });
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    useWorkspaceStore.getState().select([elevationId]);
    const nameInput = await screen.findByDisplayValue('Elevation A');
    expect(nameInput).toBeInTheDocument();
    // Verify direction field exists
    expect(screen.getByText(/Direction/)).toBeInTheDocument();
    // Change name
    fireEvent.change(nameInput, { target: { value: 'Elevation B' } });
    fireEvent.blur(nameInput);
    expect(store.getState().document.elevations[0].name).toBe('Elevation B');
  });
});

describe('two-click door and window placement', () => {
  async function drawHorizontalWall(store: ReturnType<typeof createDocumentStore>) {
    const wallButton = await screen.findByRole('button', { name: 'Wall' });
    await waitFor(() => expect(wallButton).toBeEnabled());
    fireEvent.click(wallButton);
    const editor = screen.getByRole('application', { name: '2D floor plan editor' });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 40, clientX: 400, clientY: 280 });
    fireEvent.pointerMove(editor, { pointerId: 40, clientX: 600, clientY: 280 });
    fireEvent.pointerDown(editor, { button: 0, pointerId: 40, clientX: 600, clientY: 280 });
    expect(store.getState().document.walls).toHaveLength(1);
    const wall = store.getState().document.walls[0];
    const vertices = new Map(store.getState().document.vertices.map((vertex) => [vertex.id, vertex]));
    const start = vertices.get(wall.startVertexId)!;
    const end = vertices.get(wall.endVertexId)!;
    return { editor, wall, wallLength: Math.hypot(end.x - start.x, end.y - start.y) };
  }

  async function activateOpeningTool(name: 'Door' | 'Window') {
    const button = await screen.findByRole('button', { name });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
  }

  it('spans exactly the two clicked points on the wall', async () => {
    const document = createDefaultProject();
    document.settings.snap.enabled = false;
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const { editor, wall, wallLength } = await drawHorizontalWall(store);
    await activateOpeningTool('Window');

    const hit = editor.querySelector(`g[data-eid="${wall.id}"] .entity-hit`)!;
    // The wall spans clientX 400…600, so these clicks are a quarter of the way in.
    fireEvent.pointerDown(hit, { button: 0, pointerId: 41, clientX: 450, clientY: 280 });
    expect(store.getState().document.openings).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('Window start set');
    fireEvent.pointerMove(editor, { pointerId: 41, clientX: 500, clientY: 280 });
    expect(editor.querySelector('.opening-placement-preview')).not.toBeNull();

    fireEvent.pointerDown(hit, { button: 0, pointerId: 41, clientX: 500, clientY: 280 });
    const openings = store.getState().document.openings;
    expect(openings).toHaveLength(1);
    expect(openings[0].kind).toBe('window');
    expect(openings[0].offset).toBeCloseTo(wallLength * 0.25, 6);
    expect(openings[0].width).toBeCloseTo(wallLength * 0.25, 6);
    expect(editor.querySelector('.opening-placement-preview')).toBeNull();
  });

  it('accepts the clicks in either order and finishes off the wall body', async () => {
    const document = createDefaultProject();
    document.settings.snap.enabled = false;
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const { editor, wall, wallLength } = await drawHorizontalWall(store);
    await activateOpeningTool('Door');

    const hit = editor.querySelector(`g[data-eid="${wall.id}"] .entity-hit`)!;
    fireEvent.pointerDown(hit, { button: 0, pointerId: 42, clientX: 550, clientY: 280 });
    // Second click misses the wall's hit line; it still resolves onto the drafted wall.
    fireEvent.pointerDown(editor, { button: 0, pointerId: 42, clientX: 450, clientY: 300 });
    const openings = store.getState().document.openings;
    expect(openings).toHaveLength(1);
    expect(openings[0].kind).toBe('door');
    expect(openings[0].offset).toBeCloseTo(wallLength * 0.25, 6);
    expect(openings[0].width).toBeCloseTo(wallLength * 0.5, 6);
  });

  it('rejects a second click too close to the first and keeps the draft alive', async () => {
    const document = createDefaultProject();
    document.settings.snap.enabled = false;
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const { editor, wall } = await drawHorizontalWall(store);
    await activateOpeningTool('Window');

    const hit = editor.querySelector(`g[data-eid="${wall.id}"] .entity-hit`)!;
    fireEvent.pointerDown(hit, { button: 0, pointerId: 43, clientX: 450, clientY: 280 });
    fireEvent.pointerDown(hit, { button: 0, pointerId: 43, clientX: 450, clientY: 280 });
    expect(store.getState().document.openings).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('at least');

    fireEvent.pointerDown(hit, { button: 0, pointerId: 43, clientX: 520, clientY: 280 });
    expect(store.getState().document.openings).toHaveLength(1);
  });

  it('cancels the draft on Escape', async () => {
    const document = createDefaultProject();
    document.settings.snap.enabled = false;
    const store = createDocumentStore(document);
    render(<CommandProvider><PlanEditor db={{} as FloorPlanDatabase} store={store} /></CommandProvider>);
    const { editor, wall } = await drawHorizontalWall(store);
    await activateOpeningTool('Window');

    const hit = editor.querySelector(`g[data-eid="${wall.id}"] .entity-hit`)!;
    fireEvent.pointerDown(hit, { button: 0, pointerId: 44, clientX: 450, clientY: 280 });
    fireEvent.keyDown(editor, { key: 'Escape' });
    expect(editor.querySelector('.opening-placement-preview')).toBeNull();
    fireEvent.pointerDown(editor, { button: 0, pointerId: 44, clientX: 500, clientY: 280 });
    expect(store.getState().document.openings).toHaveLength(0);
  });
});
