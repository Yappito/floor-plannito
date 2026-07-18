import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CommandProvider } from '../commands/CommandProvider';
import { createDefaultProject, createId } from '../domain/defaults';
import type { FloorPlanDatabase } from '../persistence/database';
import { createDocumentStore } from '../state/documentStore';
import { useWorkspaceStore } from '../state/workspaceStore';
import { PlanEditor } from './PlanEditor';

const capturedPointers = new WeakMap<SVGSVGElement, Set<number>>();

beforeAll(() => {
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  class PointerEventMock extends MouseEvent {
    pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
    }
  }
  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
  vi.stubGlobal('PointerEvent', PointerEventMock);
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
});

afterAll(() => {
  vi.unstubAllGlobals();
  delete (SVGSVGElement.prototype as Partial<SVGSVGElement>).setPointerCapture;
  delete (SVGSVGElement.prototype as Partial<SVGSVGElement>).hasPointerCapture;
  delete (SVGSVGElement.prototype as Partial<SVGSVGElement>).releasePointerCapture;
});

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
