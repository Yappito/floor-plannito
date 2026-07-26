import { useState } from 'react';
import type { ProjectDocument } from '../domain/model';
import { downloadBlob, sanitizeDownloadName } from '../exports/download';
import { generatePlanSvg, rasterizePlanSvg, copyPlanToClipboard } from '../exports/planExport';
import { renderSheetsToPdf } from '../exports/sheetExport';
import { allSchedulesToCsv } from '../exports/schedules';
import { exportToDxf } from '../exports/dxfExport';
import { exportToIfc } from '../exports/ifcExport';
import { createProjectArchive } from '../portable/projectArchive';
import { getAssetForProject, type FloorPlanDatabase } from '../persistence/database';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { useFocusTrap } from './useFocusTrap';

interface ExportDialogProps {
  db: FloorPlanDatabase;
  document: ProjectDocument;
  activeLayerId: string;
  flush: () => Promise<void>;
  onClose: () => void;
}

export function ExportDialog({ db, document, activeLayerId, flush, onClose }: ExportDialogProps) {
  const dialogRef = useFocusTrap<HTMLFormElement>(true);
  const hasSheets = document.sheets.length > 0;
  const [format, setFormat] = useState<'project' | 'svg' | 'png' | 'pdf' | 'csv' | 'dxf' | 'ifc' | 'workspace'>(hasSheets ? 'pdf' : 'project');
  const [layerMode, setLayerMode] = useState<'active' | 'visible'>('active');
  const [includeBackground, setIncludeBackground] = useState(false);
  const [scale, setScale] = useState(2);
  const [background, setBackground] = useState<'white' | 'transparent'>('white');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Exports are generated locally in this browser.');
  const [error, setError] = useState<string | null>(null);
  const [clipboardCopied, setClipboardCopied] = useState(false);

  const getSvgResult = async (latest: ProjectDocument) => {
    const blobs = new Map<string, Blob>();
    if (includeBackground) {
      const layerIds = new Set(latest.layers.filter((layer) => layerMode === 'active' ? layer.id === activeLayerId : layer.visible).map((layer) => layer.id));
      for (const entry of latest.backgrounds.filter((item) => layerIds.has(item.layerId))) {
        const asset = await getAssetForProject(db, latest.id, entry.assetId);
        if (!asset) throw new Error('A local background needed for export is missing.');
        blobs.set(entry.assetId, asset.blob);
      }
    }
    return generatePlanSvg(latest, { layerMode, activeLayerId, includeBackground }, blobs);
  };

  const runExport = async () => {
    setBusy(true); setError(null); setStatus('Preparing local export…');
    try {
      await flush();
      const latest = document;
      const baseName = sanitizeDownloadName(latest.metadata.name);

      if (format === 'project') {
        const blob = await createProjectArchive(db, latest);
        downloadBlob(blob, `${baseName}.floorplannito`);
        setStatus('Export downloaded. Keep project files as independent backups.');
      } else if (format === 'pdf') {
        if (latest.sheets.length === 0) throw new Error('No sheets to export. Create a sheet first.');
        setStatus('Generating multi-sheet PDF…');
        const blob = await renderSheetsToPdf(latest);
        downloadBlob(blob, `${baseName}.pdf`);
        setStatus('PDF export downloaded.');
      } else if (format === 'csv') {
        setStatus('Generating schedules…');
        const csv = allSchedulesToCsv(latest);
        downloadBlob(new Blob([csv], { type: 'text/csv' }), `${baseName}_schedules.csv`);
        setStatus('Schedule CSV downloaded.');
      } else if (format === 'dxf') {
        setStatus('Generating DXF…');
        const dxf = exportToDxf(latest);
        downloadBlob(new Blob([dxf], { type: 'application/dxf' }), `${baseName}.dxf`);
        setStatus('DXF drawing downloaded.');
      } else if (format === 'ifc') {
        setStatus('Generating IFC model…');
        const ifc = exportToIfc(latest);
        downloadBlob(new Blob([ifc], { type: 'application/octet-stream' }), `${baseName}.ifc`);
        setStatus('IFC model downloaded.');
      } else if (format === 'workspace') {
        setStatus('Preparing workspace export (sheets + IFC model)…');
        const files: Zippable = {};
        const ifc = exportToIfc(latest);
        files[`${baseName}.ifc`] = [strToU8(ifc), { level: 0 }];
        if (latest.sheets.length > 0) {
          const pdf = await renderSheetsToPdf(latest);
          files[`${baseName}.pdf`] = [new Uint8Array(await pdf.arrayBuffer()), { level: 0 }];
        }
        const zipped = zipSync(files, { level: 0 });
        downloadBlob(new Blob([zipped], { type: 'application/zip' }), `${baseName}_workspace.zip`);
        setStatus('Workspace export downloaded.');
      } else {
        const result = await getSvgResult(latest);
        if (format === 'svg') {
          downloadBlob(new Blob([result.svg], { type: 'image/svg+xml' }), `${baseName}.svg`);
        } else {
          downloadBlob(await rasterizePlanSvg(result, scale, background), `${baseName}.png`);
        }
        setStatus('Export downloaded. Keep project files as independent backups.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The local export failed.');
      setStatus('Export was not created.');
    } finally { setBusy(false); }
  };

  const handleCopyClipboard = async () => {
    setBusy(true); setError(null); setStatus('Copying plan to clipboard…');
    try {
      await flush();
      const result = await getSvgResult(document);
      await copyPlanToClipboard(result);
      setClipboardCopied(true);
      setStatus('Plan copied as PNG. Paste it into a document or image editor.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The clipboard copy failed.');
      setStatus('Clipboard copy was not created.');
    } finally { setBusy(false); }
  };

  return <div className="dialog-backdrop" role="presentation"><form ref={dialogRef} className="editor-dialog export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-title" onSubmit={(event) => { event.preventDefault(); void runExport(); }}>
    <div className="eyebrow">Local output</div><h2 id="export-title">Export plan</h2>
    <fieldset><legend>Format</legend>
      <label><input type="radio" checked={format === 'project'} onChange={() => setFormat('project')} /> Editable project backup</label>
      <label><input type="radio" checked={format === 'svg'} onChange={() => setFormat('svg')} /> Clean SVG</label>
      <label><input type="radio" checked={format === 'png'} onChange={() => setFormat('png')} /> PNG image</label>
      {hasSheets && <label><input type="radio" checked={format === 'pdf'} onChange={() => setFormat('pdf')} /> Raster PDF ({document.sheets.length} sheet{document.sheets.length !== 1 ? 's' : ''})</label>}
      <label><input type="radio" checked={format === 'csv'} onChange={() => setFormat('csv')} /> Schedules CSV</label>
      <label><input type="radio" checked={format === 'dxf'} onChange={() => setFormat('dxf')} /> DXF drawing</label>
      <label><input type="radio" checked={format === 'ifc'} onChange={() => setFormat('ifc')} /> IFC model</label>
      {hasSheets && <label><input type="radio" checked={format === 'workspace'} onChange={() => setFormat('workspace')} /> Workspace export (PDF + IFC)</label>}
    </fieldset>
    {format !== 'project' && format !== 'pdf' && format !== 'csv' && format !== 'dxf' && format !== 'ifc' && format !== 'workspace' && <><fieldset><legend>Layers</legend><label><input type="radio" checked={layerMode === 'active'} onChange={() => setLayerMode('active')} /> Active layer</label><label><input type="radio" checked={layerMode === 'visible'} onChange={() => setLayerMode('visible')} /> All visible layers</label></fieldset><label className="check-row"><input type="checkbox" checked={includeBackground} onChange={(event) => setIncludeBackground(event.target.checked)} /> Include local raster backgrounds</label></>}
    {format === 'png' && <div className="export-options"><label>PNG scale<select value={scale} onChange={(event) => setScale(Number(event.target.value))}><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select></label><label>Background<select value={background} onChange={(event) => setBackground(event.target.value as typeof background)}><option value="white">White</option><option value="transparent">Transparent</option></select></label></div>}
    {(format !== 'project' && format !== 'pdf' && format !== 'csv' && format !== 'dxf' && format !== 'ifc' && format !== 'workspace') && <div className="dialog-actions"><button type="button" className="button button--secondary" disabled={busy} onClick={handleCopyClipboard}>{clipboardCopied ? '✓ Copied' : 'Copy to clipboard'}</button></div>}
    <div className="import-progress" role="status">{status}</div>{error && <div className="form-error" role="alert">{error}</div>}
    <div className="dialog-actions"><button type="button" className="button button--secondary" disabled={busy} onClick={onClose}>Close</button><button className="button button--primary" disabled={busy}>{busy ? 'Exporting…' : 'Export'}</button></div>
  </form></div>;
}
