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
  onCalibrate: (backgroundId: string, layerId: string) => void;
  onCopyScale: (sourceBackgroundId: string, targetBackgroundId: string) => void;
  onClose: () => void;
}

interface ImportedPage { backgroundId: string; layerId: string; pageNumber: number | null }
interface ImportSuccess { kind: 'image' | 'pdf'; pages: ImportedPage[] }

export function ImportDialog({ db, store, activeLayerId, onCalibrate, onCopyScale, onClose }: ImportDialogProps) {
  const dialogRef = useFocusTrap<HTMLElement>(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('Choose a PDF floor plan or plan image to begin.');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<ImportSuccess | null>(null);
  const [queueIndex, setQueueIndex] = useState(0);
  const [copyFrom, setCopyFrom] = useState<string>('');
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
    return { backgroundId, layerId: layer.id, pageNumber };
  };

  const importFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    setQueueIndex(0);
    setCopyFrom('');
    const abortController = new AbortController();
    controller.current = abortController;
    const pages: ImportedPage[] = [];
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
        const importedPage = await persistPage(image.blob, image.width, image.height, image.fileName, 'image', null, layer, abortController.signal);
        pages.push(importedPage);
        setSuccess({ kind: 'image', pages });
        setProgress('Plan image is ready as an unlocked background on the active layer.');
      } else {
        const baseName = file.name.replace(/\.pdf$/i, '');
        // Reuse the active layer's levelId so imported pages belong to a real level (the P3.4
        // level manager counts layers by levelId; an orphan levelId never appears there). Stack
        // each subsequent page one storey above the previous so a multi-storey PDF is not
        // coplanar in 3D (ThreeDView reads layer.elevation for placement).
        const baseLevelId = activeLayer.levelId;
        const baseElevation = activeLayer.elevation;
        const storeyHeight = activeLayer.height;
        await renderLocalPdf(file, async (page: RenderedPdfPage, pageCount) => {
          setProgress(`Rendering PDF page ${page.pageNumber} of ${pageCount} locally…`);
          const layer: Layer = page.pageNumber === 1
            ? store.getState().document.layers.find((entry) => entry.id === activeLayerId)!
            : {
                id: createId(), levelId: baseLevelId, name: `${baseName} · page ${page.pageNumber}`,
                elevation: baseElevation + storeyHeight * (page.pageNumber - 1), height: storeyHeight, visible: true, locked: false,
              };
          const importedPage = await persistPage(page.blob, page.width, page.height, `${baseName}-page-${page.pageNumber}.png`, 'pdf-page', page.pageNumber, layer, abortController.signal);
          pages.push(importedPage);
        }, abortController.signal);
        if (pages.length === 0) throw new Error('The PDF did not contain an importable page.');
        setSuccess({ kind: 'pdf', pages });
        setProgress(`${pages.length} PDF ${pages.length === 1 ? 'page is' : 'pages are'} ready as separate unlocked ${pages.length === 1 ? 'layer' : 'layers'}, stacked one storey per page.`);
      }
    } catch (importError) {
      if (importError instanceof DOMException && importError.name === 'AbortError') {
        setProgress(pages.length ? `Import cancelled. ${pages.length} completed ${pages.length === 1 ? 'page was' : 'pages were'} kept.` : 'Import cancelled. Nothing was stored.');
      } else {
        if (pages.length) setProgress(`Import stopped. ${pages.length} completed ${pages.length === 1 ? 'page was' : 'pages were'} kept locally.`);
        setError(importError instanceof Error ? importError.message : 'The local import failed.');
      }
    } finally {
      controller.current = null;
      setBusy(false);
    }
  };

  // Whether the per-page calibration queue is active (multi-page PDF only).
  const queueActive = success?.kind === 'pdf' && success.pages.length > 1 && queueIndex < success.pages.length;
  const queueDone = success?.kind === 'pdf' && success.pages.length > 1 && queueIndex >= success.pages.length;
  // Earlier pages that are already calibrated — candidates for "copy scale from another page".
  const copyablePages = success && queueActive
    ? success.pages.filter((page, index) => index < queueIndex && page.pageNumber !== null
        && store.getState().document.backgrounds.find((background) => background.id === page.backgroundId)?.calibrated)
    : [];

  const calibrateCurrent = () => {
    if (!success || !queueActive) return;
    const current = success.pages[queueIndex];
    onCalibrate(current.backgroundId, current.layerId);
  };

  const copyScaleForCurrent = () => {
    if (!success || !queueActive || !copyFrom) return;
    const current = success.pages[queueIndex];
    onCopyScale(copyFrom, current.backgroundId);
    setQueueIndex(queueIndex + 1);
    setCopyFrom('');
  };

  const skipCurrent = () => {
    if (!queueActive) return;
    setQueueIndex(queueIndex + 1);
    setCopyFrom('');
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
            <span className="import-source__icon" aria-hidden="true">PDF</span><strong>PDF floor plan</strong><small>Each page becomes a separate, unlocked layer, stacked one storey per page.</small>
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
          <strong>{success.kind === 'pdf' ? `${success.pages.length} PDF ${success.pages.length === 1 ? 'page imported' : 'pages imported'}` : 'Plan image imported'}</strong>
          {queueActive ? <p>Calibrate each page so measurements use real-world distances. Skip a page to calibrate it later from the inspector — the status bar shows how many pages remain uncalibrated.</p>
            : queueDone ? <p>All pages processed. Skipped pages remain uncalibrated — calibrate them later from the inspector.</p>
            : <p>Set the scale now so measurements and traced walls use real-world distances.</p>}
        </div>}
        {queueActive && <div className="calibration-queue" aria-label="Per-page calibration queue">
          <strong>Page {queueIndex + 1} of {success!.pages.length}</strong>
          {copyablePages.length > 0 && <label className="copy-scale-field">Copy scale from page
            <select value={copyFrom} onChange={(event) => setCopyFrom(event.target.value)}>
              <option value="">— fresh calibration —</option>
              {copyablePages.map((page) => <option key={page.backgroundId} value={page.backgroundId}>page {page.pageNumber}</option>)}
            </select>
          </label>}
        </div>}
        <details className="import-limits"><summary>Privacy and file limits</summary><p>Images are normalized to remove metadata. PDF pages are rendered one at a time and the source PDF is not retained. Maximum: 100 MiB; 16,384 px/50 MP per raster or page; PDFs up to 100 pages/200 MP total.</p></details>
        <div className="dialog-actions">
          {busy && <button className="button button--secondary" onClick={() => controller.current?.abort()}>Cancel import</button>}
          {queueActive ? <>
            <button className="button button--secondary" onClick={skipCurrent}>Skip this page</button>
            {copyablePages.length > 0 && <button className="button button--secondary" disabled={!copyFrom} onClick={copyScaleForCurrent}>Copy scale</button>}
            <button autoFocus className="button button--primary" onClick={calibrateCurrent}>Calibrate page {queueIndex + 1}</button>
          </> : queueDone ? <>
            <button autoFocus className="button button--primary" onClick={onClose}>Done</button>
          </> : success ? <>
            <button className="button button--secondary" onClick={onClose}>Done for now</button>
            <button autoFocus className="button button--primary" onClick={() => onCalibrate(success.pages[0].backgroundId, success.pages[0].layerId)}>Calibrate imported plan</button>
          </> : <button className="button button--secondary" disabled={busy} onClick={onClose}>Close</button>}
        </div>
      </section>
    </div>
  );
}