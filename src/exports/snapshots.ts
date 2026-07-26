import type { ProjectDocument, Snapshot } from '../domain/model';
import { createId } from '../domain/defaults';
import { migrateProjectDocument } from '../domain/migrations';

import { generatePlanSvg } from './planExport';

export const MAX_SNAPSHOTS = 20;
export const MAX_SNAPSHOT_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MiB per snapshot
export const MAX_SNAPSHOT_AGGREGATE_BYTES = 8 * 1024 * 1024; // 8 MiB aggregate

export interface SnapshotDiff {
  nameA: string;
  nameB: string;
  added: { entityType: string; count: number }[];
  removed: { entityType: string; count: number }[];
  totalAdded: number;
  totalRemoved: number;
}

function parseDoc(snapshot: Snapshot): ProjectDocument {
  const raw = JSON.parse(snapshot.documentJson);
  return migrateProjectDocument(raw);
}

/** Normalize a snapshot's document JSON by stripping any embedded snapshot collection.
 *  This handles legacy snapshots that were created before snapshots were excluded
 *  from the payload. Returns the cleaned JSON string, or the original if no snapshots found. */
export function normalizeSnapshotJson(original: string): string {
  try {
    const parsed = JSON.parse(original);
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.snapshots) && parsed.snapshots.length > 0) {
      delete parsed.snapshots;
      return JSON.stringify(parsed);
    }
  } catch {
    // If parsing fails, return the original
  }
  return original;
}

function stripSnapshots(document: ProjectDocument): Record<string, unknown> {
  const copy = { ...document } as unknown as Record<string, unknown>;
  delete copy.snapshots;
  return copy;
}

export function createSnapshot(document: ProjectDocument, name: string, description?: string): Snapshot {
  // Exclude the snapshot collection from the payload to prevent recursive growth.
  const payload = stripSnapshots(document);
  const documentJson = JSON.stringify(payload);
  const byteSize = new TextEncoder().encode(documentJson).length;
  if (byteSize > MAX_SNAPSHOT_PAYLOAD_BYTES) {
    throw new Error(`Snapshot payload (${byteSize} bytes) exceeds the ${MAX_SNAPSHOT_PAYLOAD_BYTES} byte limit.`);
  }
  return {
    id: createId(),
    name,
    createdAt: new Date().toISOString(),
    description: description ?? '',
    documentJson,
  };
}

export function compareSnapshots(a: Snapshot, b: Snapshot): SnapshotDiff {
  const docA = parseDoc(a);
  const docB = parseDoc(b);

  const entityTypes = ['walls', 'openings', 'items', 'rooms', 'labels', 'dimensions', 'slabs', 'stairs', 'columns', 'beams', 'railings', 'roofs', 'zones', 'wiringPolylines', 'leaders', 'markers', 'revisionClouds'] as const;

  const added: { entityType: string; count: number }[] = [];
  const removed: { entityType: string; count: number }[] = [];
  let totalAdded = 0;
  let totalRemoved = 0;

  for (const entityType of entityTypes) {
    const idsA = new Set((docA as unknown as Record<string, { id: string }[]>)[entityType]?.map((e) => e.id) ?? []);
    const idsB = new Set((docB as unknown as Record<string, { id: string }[]>)[entityType]?.map((e) => e.id) ?? []);

    const addedCount = [...idsB].filter((id) => !idsA.has(id)).length;
    const removedCount = [...idsA].filter((id) => !idsB.has(id)).length;

    if (addedCount > 0) {
      added.push({ entityType, count: addedCount });
      totalAdded += addedCount;
    }
    if (removedCount > 0) {
      removed.push({ entityType, count: removedCount });
      totalRemoved += removedCount;
    }
  }

  return { nameA: a.name, nameB: b.name, added, removed, totalAdded, totalRemoved };
}

export function entityCountDiff(a: Snapshot, b: Snapshot): string {
  const diff = compareSnapshots(a, b);
  const lines: string[] = [`Snapshot: ${diff.nameA} vs ${diff.nameB}`];
  if (diff.totalAdded > 0) {
    lines.push(`Added: ${diff.totalAdded} (${diff.added.map((e) => `${e.count} ${e.entityType}`).join(', ')})`);
  }
  if (diff.totalRemoved > 0) {
    lines.push(`Removed: ${diff.totalRemoved} (${diff.removed.map((e) => `${e.count} ${e.entityType}`).join(', ')})`);
  }
  if (diff.totalAdded === 0 && diff.totalRemoved === 0) {
    lines.push('No changes detected.');
  }
  return lines.join('\n');
}

/** Generate a side-by-side SVG overlay comparing two snapshots. */
export async function compareSvgOverlay(
  a: Snapshot,
  b: Snapshot,
  options?: { width?: number; height?: number },
): Promise<string> {
  const width = options?.width ?? 800;
  const height = options?.height ?? 600;

  const docA = parseDoc(a);
  const docB = parseDoc(b);

  const svgA = await generatePlanSvg(docA, {
    layerMode: 'visible',
    activeLayerId: '',
    includeBackground: false,
  });
  const svgB = await generatePlanSvg(docB, {
    layerMode: 'visible',
    activeLayerId: '',
    includeBackground: false,
  });

  const diff = compareSnapshots(a, b);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="sans-serif">
  <rect x="0" y="0" width="${width}" height="${height}" fill="#f8f8f6"/>
  <text x="${width / 2}" y="20" text-anchor="middle" font-size="14" font-weight="bold" fill="#333">Plan Compare: ${a.name} vs ${b.name}</text>
  <g transform="translate(0, 30)">
    <rect x="10" y="0" width="${width / 2 - 15}" height="${height - 40}" fill="#f0fff0" stroke="#4a4" stroke-width="1"/>
    <text x="${width / 4 + 10}" y="15" text-anchor="middle" font-size="11" fill="#282">${a.name} (reference)</text>
    <g transform="translate(10, 20) scale(${((width / 2 - 35) / svgA.width).toFixed(6)})">
      ${svgA.svg.replace(/^<svg[^>]*>/i, '').replace(/<\/svg>$/i, '')}
    </g>
  </g>
  <g transform="translate(${width / 2}, 30)">
    <rect x="10" y="0" width="${width / 2 - 15}" height="${height - 40}" fill="#fff0f0" stroke="#a44" stroke-width="1"/>
    <text x="${width / 4 + 10}" y="15" text-anchor="middle" font-size="11" fill="#822">${b.name} (comparison)</text>
    <g transform="translate(10, 20) scale(${((width / 2 - 35) / svgB.width).toFixed(6)})">
      ${svgB.svg.replace(/^<svg[^>]*>/i, '').replace(/<\/svg>$/i, '')}
    </g>
  </g>
  <text x="15" y="${height - 8}" font-size="8" fill="#888">${diff.totalAdded > 0 ? `+${diff.totalAdded} added` : ''}${diff.totalAdded > 0 && diff.totalRemoved > 0 ? ' | ' : ''}${diff.totalRemoved > 0 ? `-${diff.totalRemoved} removed` : ''}</text>
</svg>`;
}
