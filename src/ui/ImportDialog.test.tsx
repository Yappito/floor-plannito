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

describe('ImportDialog', () => {
  it('uses source-specific filters and offers calibration for the imported background', async () => {
    const db = new FloorPlanDatabase(`import-dialog-${createId()}`);
    databases.push(db);
    const project = await createProject(db, 'Import test');
    const store = createDocumentStore(project.document);
    vi.mocked(validateLocalFile).mockResolvedValue('png');
    vi.mocked(normalizeLocalImage).mockResolvedValue({ blob: new Blob(['normalized'], { type: 'image/png' }), width: 800, height: 600, fileName: 'plan.png' });
    const calibrate = vi.fn();

    render(<ImportDialog db={db} store={store} activeLayerId={project.document.layers[0].id} onActiveLayer={vi.fn()} onCalibrate={calibrate} onClose={vi.fn()} />);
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

  it('starts multi-page PDF calibration with the first imported page', async () => {
    const db = new FloorPlanDatabase(`import-dialog-pdf-${createId()}`);
    databases.push(db);
    const project = await createProject(db, 'PDF import test');
    const store = createDocumentStore(project.document);
    vi.mocked(validateLocalFile).mockResolvedValue('pdf');
    vi.mocked(renderLocalPdf).mockImplementation(async (_file, onPage) => {
      await onPage({ blob: new Blob(['page-1'], { type: 'image/png' }), width: 1000, height: 700, pageNumber: 1 }, 2);
      await onPage({ blob: new Blob(['page-2'], { type: 'image/png' }), width: 1000, height: 700, pageNumber: 2 }, 2);
    });
    const calibrate = vi.fn();

    render(<ImportDialog db={db} store={store} activeLayerId={project.document.layers[0].id} onActiveLayer={vi.fn()} onCalibrate={calibrate} onClose={vi.fn()} />);
    await userEvent.upload(screen.getByLabelText('Choose PDF floor plan'), new File(['%PDF'], 'levels.pdf', { type: 'application/pdf' }));

    expect(await screen.findByText('2 PDF pages imported')).toBeVisible();
    expect(screen.getByText(/Start with page 1/)).toBeVisible();
    const backgrounds = store.getState().document.backgrounds;
    expect(backgrounds).toHaveLength(2);
    expect(store.getState().document.layers).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Calibrate imported plan' }));
    expect(calibrate).toHaveBeenCalledWith(backgrounds[0].id, backgrounds[0].layerId);
  });
});
