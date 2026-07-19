import { useRef, useState } from 'react';
import type { StoreApi } from 'zustand';
import { createId } from '../domain/defaults';
import { assetMimeTypeSchema, type AssetMetadata, type Background, type Layer } from '../domain/model';
import { validateLocalFile } from '../imports/fileValidation';
import { normalizeLocalImage } from '../imports/image';
import { renderLocalPdf, type RenderedPdfPage } from '../imports/pdf';
import { deleteAsset, putAsset, type FloorPlanDatabase } from '../persistence/database';
import type { DocumentState } from '../state/documentStore';
import { useFocusTrap } from './useFocusTrap';

interface ImportDialogProps {
  db: FloorPlanDatabase;
  store: StoreApi<DocumentState>;
  activeLayerId: string;
  onActiveLayer: (id: string) => void;
  onCalibrate: (backgroundId: string, layerId: string) => void;
  onClose: () => void;
}

interface ImportedPage { backgroundId: string; layerId: string }
interface ImportSuccess { kind: 'image' | 'pdf'; pageCount: number; firstPage: ImportedPage }

export function ImportDialog({ db, store, activeLayerId, onActiveLayer, onCalibrate, onClose }: ImportDialogProps) {
  const dialogRef = useFocusTrap<HTMLElement>(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('Choose a PDF floor plan or plan image to begin.');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<ImportSuccess | null>(null);
  const controller = useRef<AbortController | null>(null);

  const persistPage = async (blob: Blob, width: number, height: number, fileName: string, kind: Background['kind'], pageNumber: number | null, layer: Layer, signal: AbortSignal): Promise<ImportedPage> => {
    if (signal.aborted) throw new DOMException('Import cancelled', 'AbortError');
    const existingLayer = store.getState().document.layers.find((entry) => entry.id === layer.id);
    if (existingLayer?.locked) throw new Error('Unlock the active layer before importing a background.');
    const assetId = createId();
    const backgroundId = createId();
    const metadata: AssetMetadata = { id: assetId, fileName, mimeType: assetMimeTypeSchema.parse(blob.type), byteSize: blob.size, createdAt: new Date().toISOString() };
    await putAsset(db, store.getState().document.id, metadata, blob);
    try {
      if (signal.aborted) throw new DOMException('Import cancelled', 'AbortError');
      store.getState().execute(kind === 'image' ? 'Import image background' : `Import PDF page ${pageNumber}`, (draft) => {
        if (!draft.layers.some((entry) => entry.id === layer.id)) draft.layers.push(layer);
        draft.assets.push(metadata);
        draft.backgrounds.push({
          id: backgroundId, layerId: layer.id, assetId, kind, pageNumber, pixelWidth: width, pixelHeight: height,
          opacity: 0.75, metresPerPixel: 0.01, calibrated: false,
          transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
        });
      });
    } catch (persistError) {
      await deleteAsset(db, store.getState().document.id, assetId);
      throw persistError;
    }
    return { backgroundId, layerId: layer.id };
  };

  const importFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    const abortController = new AbortController();
    controller.current = abortController;
    let completedPages = 0;
    let firstPage: ImportedPage | null = null;
    try {
      const activeLayer = store.getState().document.layers.find((entry) => entry.id === activeLayerId);
      if (!activeLayer) throw new Error('The active layer no longer exists.');
      if (activeLayer.locked) throw new Error('Unlock the active layer before importing a background.');
      setProgress('Inspecting file locally…');
      const kind = await validateLocalFile(file);
      if (kind !== 'pdf') {
        setProgress('Decoding and removing image metadata locally…');
        const image = await normalizeLocalImage(file, abortController.signal);
        const layer = store.getState().document.layers.find((entry) => entry.id === activeLayerId);
        if (!layer) throw new Error('The active layer no longer exists.');
        firstPage = await persistPage(image.blob, image.width, image.height, image.fileName, 'image', null, layer, abortController.signal);
        completedPages = 1;
        setSuccess({ kind: 'image', pageCount: 1, firstPage });
        setProgress('Plan image is ready as an unlocked background on the active layer.');
      } else {
        const baseName = file.name.replace(/\.pdf$/i, '');
        await renderLocalPdf(file, async (page: RenderedPdfPage, pageCount) => {
          setProgress(`Rendering PDF page ${page.pageNumber} of ${pageCount} locally…`);
          const layer = page.pageNumber === 1
            ? store.getState().document.layers.find((entry) => entry.id === activeLayerId)
            : {
                id: createId(), levelId: createId(), name: `${baseName} · page ${page.pageNumber}`,
                elevation: 0, height: 2.7, visible: true, locked: false,
              };
          if (!layer) throw new Error('The active layer no longer exists.');
          const importedPage = await persistPage(page.blob, page.width, page.height, `${baseName}-page-${page.pageNumber}.png`, 'pdf-page', page.pageNumber, layer, abortController.signal);
          if (!firstPage) firstPage = importedPage;
          completedPages += 1;
          onActiveLayer(layer.id);
        }, abortController.signal);
        if (!firstPage) throw new Error('The PDF did not contain an importable page.');
        setSuccess({ kind: 'pdf', pageCount: completedPages, firstPage });
        setProgress(`${completedPages} PDF ${completedPages === 1 ? 'page is' : 'pages are'} ready as separate unlocked ${completedPages === 1 ? 'layer' : 'layers'}.`);
      }
    } catch (importError) {
      if (importError instanceof DOMException && importError.name === 'AbortError') {
        setProgress(completedPages ? `Import cancelled. ${completedPages} completed pages were kept.` : 'Import cancelled. Nothing was stored.');
      } else {
        if (completedPages) setProgress(`Import stopped. ${completedPages} completed ${completedPages === 1 ? 'page was' : 'pages were'} kept locally.`);
        setError(importError instanceof Error ? importError.message : 'The local import failed.');
      }
    } finally {
      controller.current = null;
      setBusy(false);
    }
  };

  return (
    <div className="dialog-backdrop" role="presentation">
      <section ref={dialogRef} className="editor-dialog" role="dialog" aria-modal="true" aria-labelledby="import-title">
        <div className="eyebrow">Import a measured reference</div>
        <h2 id="import-title">Bring in an existing floor plan</h2>
        <p className="import-lead">Turn a PDF or image into a traceable plan background. Processing stays entirely in this browser.</p>
        <ol className="import-steps" aria-label="Import steps"><li><strong>1</strong><span>Choose PDF or image</span></li><li><strong>2</strong><span>Process locally</span></li><li><strong>3</strong><span>Set the scale</span></li></ol>
        {!success && <div className="import-sources">
          <label className={`import-source ${busy ? 'is-disabled' : ''}`}>
            <span className="import-source__icon" aria-hidden="true">PDF</span><strong>PDF floor plan</strong><small>Each page becomes a separate, unlocked layer.</small>
            <input type="file" aria-label="Choose PDF floor plan" accept="application/pdf,.pdf" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); event.currentTarget.value = ''; }} />
          </label>
          <label className={`import-source ${busy ? 'is-disabled' : ''}`}>
            <span className="import-source__icon" aria-hidden="true">IMG</span><strong>Plan image</strong><small>Choose a PNG, JPEG, or WebP image.</small>
            <input type="file" aria-label="Choose plan image" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); event.currentTarget.value = ''; }} />
          </label>
        </div>}
        <div className="import-progress" role="status">{progress}</div>
        {error && <div className="form-error" role="alert">{error}</div>}
        {success && <div className="import-success">
          <strong>{success.kind === 'pdf' ? `${success.pageCount} PDF ${success.pageCount === 1 ? 'page imported' : 'pages imported'}` : 'Plan image imported'}</strong>
          <p>{success.kind === 'pdf' && success.pageCount > 1 ? 'Each page can be calibrated independently. Start with page 1, then calibrate the other layers when needed.' : 'Set the scale now so measurements and traced walls use real-world distances.'}</p>
        </div>}
        <details className="import-limits"><summary>Privacy and file limits</summary><p>Images are normalized to remove metadata. PDF pages are rendered one at a time and the source PDF is not retained. Maximum: 100 MiB; 16,384 px/50 MP per raster or page; PDFs up to 100 pages/200 MP total.</p></details>
        <div className="dialog-actions">
          {busy && <button className="button button--secondary" onClick={() => controller.current?.abort()}>Cancel import</button>}
          {success ? <><button className="button button--secondary" onClick={onClose}>Done for now</button><button autoFocus className="button button--primary" onClick={() => onCalibrate(success.firstPage.backgroundId, success.firstPage.layerId)}>Calibrate imported plan</button></> : <button className="button button--secondary" disabled={busy} onClick={onClose}>Close</button>}
        </div>
      </section>
    </div>
  );
}
