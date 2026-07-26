import type { ProjectDocument, Sheet } from '../domain/model';
import { generatePlanSvg } from './planExport';
import { deriveSectionCut, renderSectionToSvg, deriveElevationView } from './sectionExport';

/** Standard sheet dimensions in mm. */
export const SHEET_DIMENSIONS: Record<string, { widthMm: number; heightMm: number }> = {
  a4: { widthMm: 210, heightMm: 297 },
  a3: { widthMm: 297, heightMm: 420 },
  a2: { widthMm: 420, heightMm: 594 },
  a1: { widthMm: 594, heightMm: 841 },
  a0: { widthMm: 841, heightMm: 1189 },
  letter: { widthMm: 215.9, heightMm: 279.4 },
  legal: { widthMm: 215.9, heightMm: 355.6 },
  tabloid: { widthMm: 279.4, heightMm: 431.8 },
};

const MARGIN_MM = 10;
const TITLE_BLOCK_HEIGHT_MM = 50;
const REVISION_TABLE_WIDTH_MM = 80;

function n(value: number): string {
  return String(Number(value.toFixed(5)));
}

/** Extract child content from a full SVG document, stripping the outer `<svg>` wrapper
 *  and any XML declaration. Returns only the inner elements.
 *  This is used to embed generated SVGs (plan, section, elevation) into a parent sheet SVG
 *  while guaranteeing exactly one valid SVG/XML root in the final output. */
function extractSvgContent(fullSvg: string): string {
  let s = fullSvg.replace(/^(?:<\?xml[^>]*\?>)?\s*/i, '').trim();
  const openIdx = s.indexOf('<svg');
  if (openIdx === -1) return s;
  const closeOpen = s.indexOf('>', openIdx);
  if (closeOpen === -1) return s;
  s = s.slice(closeOpen + 1);
  const closeIdx = s.lastIndexOf('</svg>');
  if (closeIdx !== -1) s = s.slice(0, closeIdx);
  return s.trim();
}

/** Maximum safe canvas dimension in pixels (browser limit). */
const MAX_CANVAS_PX = 16_384;
/** Maximum megapixels per PDF page. */
const MAX_MP_PER_PAGE = 40;
/** Maximum aggregate megapixels across all pages. */
const MAX_MP_AGGREGATE = 120;
/** Maximum total viewport renders across all sheets. */
const MAX_VIEWPORT_RENDERS = 200;

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]!,
  );
}

function sheetSvgSizeMm(sheet: Sheet): { wMm: number; hMm: number } {
  const dim = SHEET_DIMENSIONS[sheet.sheetSize] ?? SHEET_DIMENSIONS.a4;
  if (sheet.orientation === 'portrait') {
    return { wMm: Math.min(dim.widthMm, dim.heightMm), hMm: Math.max(dim.widthMm, dim.heightMm) };
  }
  return { wMm: Math.max(dim.widthMm, dim.heightMm), hMm: Math.min(dim.widthMm, dim.heightMm) };
}

/** Render a title block SVG (bottom-right of sheet). */
function titleBlockMarkup(sheet: Sheet, wMm: number, hMm: number): string {
  const tb = sheet.titleBlock;
  const tbX = wMm - MARGIN_MM - 180;
  const tbY = hMm - MARGIN_MM - TITLE_BLOCK_HEIGHT_MM;
  const tbW = 180;
  const tbH = TITLE_BLOCK_HEIGHT_MM;
  const rowH = tbH / 5;

  const fields = [
    { label: 'Project', value: tb.projectName },
    { label: 'Sheet', value: `${tb.sheetNumber} - ${tb.sheetTitle}` },
    { label: 'Date', value: tb.date },
    { label: 'Revision', value: tb.revision },
    { label: 'Designed / Checked', value: `${tb.designedBy} / ${tb.checkedBy}` },
  ];

  return `<g class="title-block" font-family="sans-serif" font-size="2.5">
    <rect x="${n(tbX)}" y="${n(tbY)}" width="${n(tbW)}" height="${n(tbH)}" fill="white" stroke="black" stroke-width="0.3"/>
    ${fields.map((f, i) => {
      const y = tbY + i * rowH;
      return `<text x="${n(tbX + 1)}" y="${n(y + rowH * 0.6)}" font-weight="bold">${escapeXml(f.label)}</text>
        <text x="${n(tbX + 50)}" y="${n(y + rowH * 0.6)}">${escapeXml(f.value)}</text>
        <line x1="${n(tbX)}" y1="${n(y + rowH)}" x2="${n(tbX + tbW)}" y2="${n(y + rowH)}" stroke="black" stroke-width="0.2"/>`;
    }).join('')}
  </g>`;
}

/** Render a revision table SVG. */
function revisionTableMarkup(sheet: Sheet, hMm: number): string {
  const entries = sheet.revisionTable;
  if (entries.length === 0) return '';
  const rtX = MARGIN_MM;
  const rtY = hMm - MARGIN_MM - TITLE_BLOCK_HEIGHT_MM;
  const rtW = REVISION_TABLE_WIDTH_MM;
  const entryH = Math.min(8, TITLE_BLOCK_HEIGHT_MM / Math.max(entries.length, 1));

  return `<g class="revision-table" font-family="sans-serif" font-size="2.5">
    <text x="${n(rtX + 1)}" y="${n(rtY - 1)}" font-weight="bold">Revisions</text>
    <rect x="${n(rtX)}" y="${n(rtY)}" width="${n(rtW)}" height="${n(entries.length * entryH)}" fill="white" stroke="black" stroke-width="0.3"/>
    <line x1="${n(rtX)}" y1="${n(rtY)}" x2="${n(rtX + rtW)}" y2="${n(rtY)}" stroke="black" stroke-width="0.2"/>
    ${entries.map((entry, i) => {
      const y = rtY + i * entryH;
      return `<text x="${n(rtX + 1)}" y="${n(y + entryH * 0.6)}">${escapeXml(entry.revision)}</text>
        <text x="${n(rtX + 20)}" y="${n(y + entryH * 0.6)}">${escapeXml(entry.date)}</text>
        <text x="${n(rtX + 45)}" y="${n(y + entryH * 0.6)}">${escapeXml(entry.description)}</text>
        <line x1="${n(rtX)}" y1="${n(y + entryH)}" x2="${n(rtX + rtW)}" y2="${n(y + entryH)}" stroke="black" stroke-width="0.2"/>`;
    }).join('')}
  </g>`;
}

/** Render the sheet border/frame. */
function sheetBorderMarkup(wMm: number, hMm: number): string {
  return `<rect x="${n(MARGIN_MM)}" y="${n(MARGIN_MM)}" width="${n(wMm - 2 * MARGIN_MM)}" height="${n(hMm - 2 * MARGIN_MM)}" fill="none" stroke="black" stroke-width="0.5"/>
    <rect x="${n(MARGIN_MM + 5)}" y="${n(MARGIN_MM + 5)}" width="${n(wMm - 2 * MARGIN_MM - 10)}" height="${n(hMm - 2 * MARGIN_MM - 10)}" fill="none" stroke="black" stroke-width="0.2"/>`;
}

/** Render a viewport: the plan content at a given scale. */
async function viewportMarkup(
  sheet: Sheet,
  document: ProjectDocument,
): Promise<string> {
  const parts: string[] = [];

  for (const viewport of sheet.viewports) {
    const scale = viewport.scale;
    const vpId = `vp-${escapeXml(viewport.id)}`;

    const viewType = viewport.viewType ?? 'plan';

    // Section viewport
    if (viewType === 'section' && viewport.sectionLineId) {
      const sectionLine = document.sectionLines.find((s) => s.id === viewport.sectionLineId);
      if (sectionLine) {
        const cutResult = deriveSectionCut(document, sectionLine);
        const sectionSvg = renderSectionToSvg(cutResult);
        // Section SVGs are generated at 100 px per metre; scale to viewport scale
        const sectionScale = (1000 / scale) / 100;
        parts.push(`<g class="viewport" transform="translate(${n(viewport.sheetX)}, ${n(viewport.sheetY)})">
          <clipPath id="${vpId}">
            <rect x="0" y="0" width="${n(viewport.sheetWidth)}" height="${n(viewport.sheetHeight)}"/>
          </clipPath>
          <g clip-path="url(#${vpId})" transform="scale(${n(sectionScale)})">
            ${extractSvgContent(sectionSvg)}
          </g>
          <rect x="0" y="0" width="${n(viewport.sheetWidth)}" height="${n(viewport.sheetHeight)}" fill="none" stroke="black" stroke-width="0.3"/>
          <text x="${n(2)}" y="${n(10)}" font-family="sans-serif" font-size="3" fill="black">${escapeXml(viewport.name)}</text>
        </g>`);
      }
      continue;
    }

    // Elevation viewport
    if (viewType === 'elevation' && viewport.elevationId) {
      const elevation = document.elevations.find((e) => e.id === viewport.elevationId);
      if (elevation) {
        const elevResult = deriveElevationView(document, elevation);
        // Elevation SVGs are generated at 80 px per metre; scale to viewport scale
        const elevScale = (1000 / scale) / 80;
        parts.push(`<g class="viewport" transform="translate(${n(viewport.sheetX)}, ${n(viewport.sheetY)})">
          <clipPath id="${vpId}">
            <rect x="0" y="0" width="${n(viewport.sheetWidth)}" height="${n(viewport.sheetHeight)}"/>
          </clipPath>
          <g clip-path="url(#${vpId})" transform="scale(${n(elevScale)})">
            ${extractSvgContent(elevResult.svg)}
          </g>
          <rect x="0" y="0" width="${n(viewport.sheetWidth)}" height="${n(viewport.sheetHeight)}" fill="none" stroke="black" stroke-width="0.3"/>
          <text x="${n(2)}" y="${n(10)}" font-family="sans-serif" font-size="3" fill="black">${escapeXml(viewport.name)}</text>
        </g>`);
      }
      continue;
    }

    // Plan viewport (default)
    // Filter layers for this viewport
    const visibleLayerIds = viewport.layerIds.length > 0
      ? new Set(viewport.layerIds)
      : new Set(document.layers.filter((l) => l.visible).map((l) => l.id));

    const filteredDoc: ProjectDocument = {
      ...document,
      layers: document.layers.filter((l) => visibleLayerIds.has(l.id)),
      vertices: document.vertices.filter((v) => visibleLayerIds.has(v.layerId)),
      walls: document.walls.filter((w) => visibleLayerIds.has(w.layerId)),
      openings: document.openings.filter((o) => visibleLayerIds.has(o.layerId)),
      items: document.items.filter((i) => visibleLayerIds.has(i.layerId)),
      labels: document.labels.filter((l) => visibleLayerIds.has(l.layerId)),
      dimensions: document.dimensions.filter((d) => visibleLayerIds.has(d.layerId)),
      rooms: document.rooms.filter((r) => visibleLayerIds.has(r.layerId)),
      guideLines: document.guideLines.filter((g) => visibleLayerIds.has(g.layerId)),
      guidePoints: document.guidePoints.filter((g) => visibleLayerIds.has(g.layerId)),
      columns: document.columns.filter((c) => visibleLayerIds.has(c.layerId)),
      beams: document.beams.filter((b) => visibleLayerIds.has(b.layerId)),
      wiringPolylines: document.wiringPolylines.filter((w) => visibleLayerIds.has(w.layerId)),
      slabs: document.slabs.filter((s) => visibleLayerIds.has(s.layerId)),
      stairs: document.stairs.filter((s) => visibleLayerIds.has(s.layerId)),
      railings: document.railings.filter((r) => visibleLayerIds.has(r.layerId)),
      roofs: document.roofs.filter((r) => visibleLayerIds.has(r.layerId)),
      zones: document.zones.filter((z) => !z.geometry || visibleLayerIds.has(z.geometry.layerId)),
      leaders: document.leaders.filter((l) => visibleLayerIds.has(l.layerId)),
      markers: document.markers.filter((m) => visibleLayerIds.has(m.layerId)),
      revisionClouds: document.revisionClouds.filter((r) => visibleLayerIds.has(r.layerId)),
      backgrounds: document.backgrounds.filter((b) => visibleLayerIds.has(b.layerId)),
    };

    const planSvgResult = await generatePlanSvg(filteredDoc, {
      layerMode: 'visible',
      activeLayerId: '',
      includeBackground: false,
    });

    // Scale: mm per metre on the sheet
    const mmPerMetre = 1000 / scale;

    // Camera region in model metres
    const regionX = viewport.cameraX;
    const regionY = viewport.cameraY;

    parts.push(`<g class="viewport" transform="translate(${n(viewport.sheetX)}, ${n(viewport.sheetY)})">
      <clipPath id="${vpId}">
        <rect x="0" y="0" width="${n(viewport.sheetWidth)}" height="${n(viewport.sheetHeight)}"/>
      </clipPath>
      <g clip-path="url(#${vpId})" transform="scale(${n(mmPerMetre)}) translate(${n(-regionX)}, ${n(-regionY)})">
        ${extractSvgContent(planSvgResult.svg)}
      </g>
      <rect x="0" y="0" width="${n(viewport.sheetWidth)}" height="${n(viewport.sheetHeight)}" fill="none" stroke="black" stroke-width="0.3"/>
      <text x="${n(2)}" y="${n(10)}" font-family="sans-serif" font-size="3" fill="black">${escapeXml(viewport.name)} 1:${scale}</text>
    </g>`);
  }

  return parts.join('\n    ');
}

/** Generate SVG markup for a single sheet, including all viewports and annotations. */
export async function renderSheetToSvg(
  sheet: Sheet,
  document: ProjectDocument,
): Promise<{ svg: string; wMm: number; hMm: number }> {
  const { wMm, hMm } = sheetSvgSizeMm(sheet);
  const viewportContent = await viewportMarkup(sheet, document);

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${n(wMm)}mm" height="${n(hMm)}mm" viewBox="0 0 ${n(wMm)} ${n(hMm)}">
  <defs>
    <style>
      text { font-family: sans-serif; }
      .viewport text { font-size: 3px; }
    </style>
  </defs>
  ${sheetBorderMarkup(wMm, hMm)}
  ${titleBlockMarkup(sheet, wMm, hMm)}
  ${revisionTableMarkup(sheet, hMm)}
  ${viewportContent}
</svg>`;

  return { svg, wMm, hMm };
}

/** Convert SVG string to a PNG Blob using canvas rendering. */
async function svgToPngBlob(svg: string, widthPx: number, heightPx: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) { reject(new Error('Canvas 2D context not available')); return; }

    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, widthPx, heightPx);
      ctx.drawImage(img, 0, 0, widthPx, heightPx);
      canvas.toBlob((blob) => {
        // Clear canvas dimensions after use to free GPU/CPU memory
        canvas.width = 0;
        canvas.height = 0;
        if (blob) resolve(blob);
        else reject(new Error('PNG encoding failed'));
      }, 'image/png');
    };
    img.onerror = () => {
      canvas.width = 0;
      canvas.height = 0;
      reject(new Error('SVG rendering failed'));
    };
    img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
  });
}

/** Preflight checks for PDF export: enforce safe canvas and viewport budgets. */
function preflightPdf(document: ProjectDocument): void {
  const DPI = 150;
  let totalMp = 0;
  let totalViewports = 0;

  for (const sheet of document.sheets) {
    const { wMm, hMm } = sheetSvgSizeMm(sheet);
    const widthPx = Math.round(wMm * DPI / 25.4);
    const heightPx = Math.round(hMm * DPI / 25.4);

    // Per-page canvas side limit
    if (widthPx > MAX_CANVAS_PX || heightPx > MAX_CANVAS_PX) {
      throw new Error(
        `Sheet "${sheet.name}" (${wMm.toFixed(0)}×${hMm.toFixed(0)} mm at ${DPI} DPI = ${widthPx}×${heightPx} px) ` +
        `exceeds the ${MAX_CANVAS_PX} px per-side limit. Use a smaller sheet size or lower DPI.`,
      );
    }

    // Per-page megapixel limit
    const mpPerPage = (widthPx * heightPx) / 1_000_000;
    if (mpPerPage > MAX_MP_PER_PAGE) {
      throw new Error(
        `Sheet "${sheet.name}" is ${mpPerPage.toFixed(1)} MP, exceeding the ${MAX_MP_PER_PAGE} MP per-page limit.`,
      );
    }

    totalMp += mpPerPage;
    totalViewports += sheet.viewports.length;
  }

  // Aggregate megapixel limit
  if (totalMp > MAX_MP_AGGREGATE) {
    throw new Error(
      `Total PDF raster area is ${totalMp.toFixed(1)} MP, exceeding the ${MAX_MP_AGGREGATE} MP aggregate limit. ` +
      `Reduce the number or size of sheets.`,
    );
  }

  // Total viewport renders limit
  if (totalViewports > MAX_VIEWPORT_RENDERS) {
    throw new Error(
      `Total viewport count is ${totalViewports}, exceeding the ${MAX_VIEWPORT_RENDERS} viewport render limit.`,
    );
  }
}

/** Generate a complete multi-sheet PDF blob from all sheets in a document. */
export async function renderSheetsToPdf(
  document: ProjectDocument,
): Promise<Blob> {
  // Preflight before allocating any canvas
  preflightPdf(document);

  const { PDFDocument } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  const DPI = 150;

  for (const sheet of document.sheets) {
    const { svg, wMm, hMm } = await renderSheetToSvg(sheet, document);

    // Page dimensions in points (1mm = 72/25.4 pt)
    const wPt = wMm * 72 / 25.4;
    const hPt = hMm * 72 / 25.4;

    // Render SVG to PNG at the specified DPI
    const widthPx = Math.round(wMm * DPI / 25.4);
    const heightPx = Math.round(hMm * DPI / 25.4);
    const pngBlob = await svgToPngBlob(svg, widthPx, heightPx);
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());

    const page = pdfDoc.addPage([wPt, hPt]);
    const pngImage = await pdfDoc.embedPng(pngBytes);
    page.drawImage(pngImage, {
      x: 0, y: 0,
      width: wPt, height: hPt,
    });

  }

  const pdfBytes = await pdfDoc.save() as Uint8Array;
  return new Blob([pdfBytes as BlobPart], { type: 'application/pdf' });
}
