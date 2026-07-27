import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDocumentStore } from '../state/documentStore';
import { createProject, FloorPlanDatabase } from '../persistence/database';
import { createId } from '../domain/defaults';
import { normalizeLocalImage } from '../imports/image';
import { validateLocalFile } from '../imports/fileValidation';
import { renderLocalPdf } from '../imports/pdf';
import { ImportDialog } from './ImportDialog';

vi.mock('../imports/fileValidation', async (importOriginal) => ({ ...(await importOriginal<typeof import('../imports/fileValidation')>()), validateLocalFile: vi.fn() }));
vi.mock('../imports/image', () => ({ normalizeLocalImage: vi.fn() }));
vi.mock('../imports/pdf', async (importOriginal) => ({ ...(await importOriginal<typeof import('../imports/pdf')>()), renderLocalPdf: vi.fn() }));

const databases: FloorPlanDatabase[] = [];

afterEach(async () => {
  cleanup();
  await Promise.all(databases.splice(0).map(async (db) => { db.close(); await db.delete(); }));
  vi.clearAllMocks();
});

function mockPdfPage(pageNumber: number, width = 1000, height = 700) {
  return { blob: new Blob([`page-${pageNumber}`], { type: 'image/png' }), width, height, pageNumber };
}

describe('ImportDialog', () => {
  it('uses source-specific filters and offers calibration for the imported background', async () => {
    const db = new FloorPlanDatabase(`import-dialog-${createId()}`);
    databases.push(db);
    const project = await createProject(db, 'Import test');
    const store = createDocumentStore(project.document);
    vi.mocked(validateLocalFile).mockResolvedValue('png');
    vi.mocked(normalizeLocalImage).mockResolvedValue({ blob: new Blob(['normalized'], { type: 'image/png' }), width: 800, height: 600, fileName: 'plan.png' });
    const calibrate = vi.fn();
    const copyScale = vi.fn();

    render(<ImportDialog db={db} store={store} activeLayerId={project.document.layers[0].id} onCalibrate={calibrate} onCopyScale={copyScale} onClose={vi.fn()} />);
    expect(screen.getByLabelText('Choose PDF floor plan')).toHaveAttribute('accept', 'application/pdf,.pdf');
    const imageInput = screen.getByLabelText('Choose plan image');
    expect(imageInput).toHaveAttribute('accept', 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp');
    await userEvent.upload(imageInput, new File(['image'], 'plan.png', { type: 'image/png' }));

    const action = await screen.findByRole('button', { name: 'Calibrate imported plan' });
    expect(screen.getByText('Plan image imported')).toBeVisible();
    const background = store.getState().document.backgrounds[0];
    await userEvent.click(action);
    expect(calibrate).toHaveBeenCalledWith(background.id, background.layerId);
    await waitFor(() => expect(db.assets.count()).resolves.toBe(1));
  });

  it('shows a per-page calibration queue for multi-page PDFs and calibrates page 1 first', async () => {
    const db = new FloorPlanDatabase(`import-dialog-pdf-${createId()}`);
    databases.push(db);
    const project = await createProject(db, 'PDF import test');
    const store = createDocumentStore(project.document);
    vi.mocked(validateLocalFile).mockResolvedValue('pdf');
    vi.mocked(renderLocalPdf).mockImplementation(async (_file, onPage) => {
      await onPage(mockPdfPage(1), 2);
      await onPage(mockPdfPage(2), 2);
    });
    const calibrate = vi.fn();
    const copyScale = vi.fn();

    render(<ImportDialog db={db} store={store} activeLayerId={project.document.layers[0].id} onCalibrate={calibrate} onCopyScale={copyScale} onClose={vi.fn()} />);
    await userEvent.upload(screen.getByLabelText('Choose PDF floor plan'), new File(['%PDF'], 'levels.pdf', { type: 'application/pdf' }));

    expect(await screen.findByText('2 PDF pages imported')).toBeVisible();
    expect(screen.getByText('Page 1 of 2')).toBeVisible();
    const backgrounds = store.getState().document.backgrounds;
    expect(backgrounds).toHaveLength(2);
    expect(store.getState().document.layers).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Calibrate page 1' }));
    expect(calibrate).toHaveBeenCalledWith(backgrounds[0].id, backgrounds[0].layerId);
  });

  it('skips a page in the queue without calibrating and advances to the next', async () => {
    const db = new FloorPlanDatabase(`import-dialog-skip-${createId()}`);
    databases.push(db);
    const project = await createProject(db, 'Skip test');
    const store = createDocumentStore(project.document);
    vi.mocked(validateLocalFile).mockResolvedValue('pdf');
    vi.mocked(renderLocalPdf).mockImplementation(async (_file, onPage) => {
      await onPage(mockPdfPage(1), 3);
      await onPage(mockPdfPage(2), 3);
      await onPage(mockPdfPage(3), 3);
    });
    const calibrate = vi.fn();
    const copyScale = vi.fn();

    render(<ImportDialog db={db} store={store} activeLayerId={project.document.layers[0].id} onCalibrate={calibrate} onCopyScale={copyScale} onClose={vi.fn()} />);
    await userEvent.upload(screen.getByLabelText('Choose PDF floor plan'), new File(['%PDF'], 'skip.pdf', { type: 'application/pdf' }));

    expect(await screen.findByText('Page 1 of 3')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Skip this page' }));
    expect(screen.getByText('Page 2 of 3')).toBeVisible();
    expect(calibrate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Skip this page' }));
    expect(screen.getByText('Page 3 of 3')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Skip this page' }));
    expect(screen.getByRole('button', { name: 'Done' })).toBeVisible();
  });

  it('copies scale from an earlier calibrated page via onCopyScale and advances the queue', async () => {
    const db = new FloorPlanDatabase(`import-dialog-copy-${createId()}`);
    databases.push(db);
    const project = await createProject(db, 'Copy scale test');
    const store = createDocumentStore(project.document);
    vi.mocked(validateLocalFile).mockResolvedValue('pdf');
    vi.mocked(renderLocalPdf).mockImplementation(async (_file, onPage) => {
      await onPage(mockPdfPage(1), 2);
      await onPage(mockPdfPage(2), 2);
    });
    const calibrate = vi.fn();
    const copyScale = vi.fn();

    render(<ImportDialog db={db} store={store} activeLayerId={project.document.layers[0].id} onCalibrate={calibrate} onCopyScale={copyScale} onClose={vi.fn()} />);
    await userEvent.upload(screen.getByLabelText('Choose PDF floor plan'), new File(['%PDF'], 'copy.pdf', { type: 'application/pdf' }));

    expect(await screen.findByText('Page 1 of 2')).toBeVisible();
    // Mark page 1 as calibrated in the store so it becomes a copy-scale candidate for page 2.
    const backgrounds = store.getState().document.backgrounds;
    store.getState().updateBackground(backgrounds[0].id, { calibrated: true, metresPerPixel: 0.05 });
    // Skip page 1 (already calibrated manually) to reach page 2 where the copy control appears.
    await userEvent.click(screen.getByRole('button', { name: 'Skip this page' }));
    expect(screen.getByText('Page 2 of 2')).toBeVisible();
    // Select page 1 as the copy source and copy.
    const select = screen.getByRole('combobox');
    await userEvent.selectOptions(select, backgrounds[0].id);
    await userEvent.click(screen.getByRole('button', { name: 'Copy scale' }));
    expect(copyScale).toHaveBeenCalledWith(backgrounds[0].id, backgrounds[1].id);
    // Queue should advance past page 2 to the Done state.
    expect(screen.getByRole('button', { name: 'Done' })).toBeVisible();
  });

  it('reuses the active layer levelId for all imported pages so none are orphaned', async () => {
    const db = new FloorPlanDatabase(`import-dialog-levels-${createId()}`);
    databases.push(db);
    const project = await createProject(db, 'Levels test');
    const store = createDocumentStore(project.document);
    vi.mocked(validateLocalFile).mockResolvedValue('pdf');
    vi.mocked(renderLocalPdf).mockImplementation(async (_file, onPage) => {
      await onPage(mockPdfPage(1), 3);
      await onPage(mockPdfPage(2), 3);
      await onPage(mockPdfPage(3), 3);
    });
    const calibrate = vi.fn();
    const copyScale = vi.fn();

    render(<ImportDialog db={db} store={store} activeLayerId={project.document.layers[0].id} onCalibrate={calibrate} onCopyScale={copyScale} onClose={vi.fn()} />);
    await userEvent.upload(screen.getByLabelText('Choose PDF floor plan'), new File(['%PDF'], 'three.pdf', { type: 'application/pdf' }));

    expect(await screen.findByText('3 PDF pages imported')).toBeVisible();
    const layers = store.getState().document.layers;
    expect(layers).toHaveLength(3);
    const activeLevelId = project.document.layers[0].levelId;
    expect(layers.every((layer) => layer.levelId === activeLevelId)).toBe(true);
    // No new levels were created — the level manager counts levels from document.levels.
    expect(store.getState().document.levels).toHaveLength(project.document.levels.length);
  });

  it('stacks imported page layers one storey above the previous by elevation', async () => {
    const db = new FloorPlanDatabase(`import-dialog-stack-${createId()}`);
    databases.push(db);
    const project = await createProject(db, 'Stack test');
    const store = createDocumentStore(project.document);
    // Set a non-default active layer elevation/height to verify the stacking formula.
    const activeLayer = store.getState().document.layers[0];
    store.getState().updateLayer(activeLayer.id, { elevation: 1.0, height: 3.0 });
    vi.mocked(validateLocalFile).mockResolvedValue('pdf');
    vi.mocked(renderLocalPdf).mockImplementation(async (_file, onPage) => {
      await onPage(mockPdfPage(1), 3);
      await onPage(mockPdfPage(2), 3);
      await onPage(mockPdfPage(3), 3);
    });
    const calibrate = vi.fn();
    const copyScale = vi.fn();

    render(<ImportDialog db={db} store={store} activeLayerId={activeLayer.id} onCalibrate={calibrate} onCopyScale={copyScale} onClose={vi.fn()} />);
    await userEvent.upload(screen.getByLabelText('Choose PDF floor plan'), new File(['%PDF'], 'stack.pdf', { type: 'application/pdf' }));

    expect(await screen.findByText('3 PDF pages imported')).toBeVisible();
    const layers = store.getState().document.layers;
    // Page 1 uses the active layer unchanged (elevation 1.0). Pages 2 and 3 stack at +3.0 per page.
    expect(layers[0].elevation).toBe(1.0);
    expect(layers[1].elevation).toBe(4.0);
    expect(layers[2].elevation).toBe(7.0);
    expect(layers[1].height).toBe(3.0);
    expect(layers[2].height).toBe(3.0);
  });

  it('does not show the queue UI for a single-page PDF', async () => {
    const db = new FloorPlanDatabase(`import-dialog-single-${createId()}`);
    databases.push(db);
    const project = await createProject(db, 'Single PDF test');
    const store = createDocumentStore(project.document);
    vi.mocked(validateLocalFile).mockResolvedValue('pdf');
    vi.mocked(renderLocalPdf).mockImplementation(async (_file, onPage) => {
      await onPage(mockPdfPage(1), 1);
    });
    const calibrate = vi.fn();
    const copyScale = vi.fn();

    render(<ImportDialog db={db} store={store} activeLayerId={project.document.layers[0].id} onCalibrate={calibrate} onCopyScale={copyScale} onClose={vi.fn()} />);
    await userEvent.upload(screen.getByLabelText('Choose PDF floor plan'), new File(['%PDF'], 'single.pdf', { type: 'application/pdf' }));

    expect(await screen.findByText('1 PDF page imported')).toBeVisible();
    expect(screen.queryByText(/Page 1 of 1/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Calibrate imported plan' })).toBeVisible();
  });
});