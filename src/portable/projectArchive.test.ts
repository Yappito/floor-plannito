import { afterEach, describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync, zlibSync } from 'fflate';
import { createId } from '../domain/defaults';
import { PROJECT_COLLECTION_LIMITS } from '../domain/model';
import { createProject, FloorPlanDatabase, putAsset, saveProject } from '../persistence/database';
import { createProjectArchive, importProjectArchive, MAX_ARCHIVE_DECOMPRESSED_BYTES, MAX_PROJECT_JSON_BYTES, PROJECT_ARCHIVE_MIME, validateProjectArchive } from './projectArchive';

const databases: FloorPlanDatabase[] = [];
const makeDatabase = () => { const db = new FloorPlanDatabase(`archive-${createId()}`); databases.push(db); return db; };
afterEach(async () => { await Promise.all(databases.splice(0).map(async (db) => { db.close(); await db.delete(); })); });

const crc32 = (bytes: Uint8Array, start: number, end: number): number => {
  let crc = 0xffffffff;
  for (let offset = start; offset < end; offset += 1) { crc ^= bytes[offset]; for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
};

const pngChunk = (type: string, data: Uint8Array): Uint8Array<ArrayBuffer> => {
  const chunk = new Uint8Array(12 + data.length); const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length); chunk.set(new TextEncoder().encode(type), 4); chunk.set(data, 8); view.setUint32(8 + data.length, crc32(chunk, 4, 8 + data.length));
  return chunk;
};

const pngBytes = (() => {
  const header = new Uint8Array(13); const headerView = new DataView(header.buffer); headerView.setUint32(0, 10); headerView.setUint32(4, 10); header.set([8, 6, 0, 0, 0], 8);
  const rawPixels = new Uint8Array(410);
  const parts = [Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), pngChunk('IHDR', header), pngChunk('IDAT', zlibSync(rawPixels)), pngChunk('IEND', new Uint8Array())];
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0)); let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
})();

async function fixture() {
  const db = makeDatabase(); const row = await createProject(db, 'Archive test'); const assetId = createId();
  const blob = new Blob([pngBytes], { type: 'image/png' });
  const metadata = { id: assetId, fileName: 'background.png', mimeType: 'image/png' as const, byteSize: blob.size, createdAt: new Date().toISOString() };
  row.document.assets.push(metadata); row.document.backgrounds.push({ id: createId(), layerId: row.document.layers[0].id, assetId, kind: 'image', pageNumber: null, pixelWidth: 10, pixelHeight: 10, opacity: .5, transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, metresPerPixel: .01 });
  const layerId = row.document.layers[0].id; const startVertexId = createId(); const endVertexId = createId(); const wallId = createId();
  row.document.vertices.push({ id: startVertexId, layerId, x: 0, y: 0 }, { id: endVertexId, layerId, x: 4, y: 0 });
  row.document.walls.push({ id: wallId, layerId, startVertexId, endVertexId, thickness: .2, height: 2.7 });
  row.document.openings.push({ id: createId(), layerId, wallId, kind: 'door', offset: 1, width: .9, sillHeight: 0, height: 2.1, hingeSide: 'end', swingSide: 'negative', subtype: 'hinged' as const });
  row.document.slabs.push({
    id: createId(), layerId, thickness: 0.2, elevation: 0,
    vertices: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 6 }, { x: 0, y: 6 }],
    openings: [[{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 }, { x: 2, y: 4 }]],
  });
  row.document.zones.push({
    id: createId(), name: 'Archive zone', color: '#335577',
    geometry: { layerId, vertices: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 3 }] },
  });
  row.document.settings.site.flatPads.push({
    id: createId(), name: 'Archive pad', elevation: -0.2,
    vertices: [{ x: -3, y: -3 }, { x: -1, y: -3 }, { x: -2, y: -1 }],
  });
  await saveProject(db, row.document, 0); await putAsset(db, row.id, metadata, blob);
  return { db, row, archive: await createProjectArchive(db, row.document) };
}

async function rewrite(archive: Blob, change: (entries: Record<string, Uint8Array>) => void): Promise<Blob> {
  const entries = unzipSync(new Uint8Array(await archive.arrayBuffer())); change(entries); return new Blob([zipSync(entries, { level: 0 })]);
}

function replaceAll(bytes: Uint8Array, before: string, after: string): Uint8Array {
  expect(after.length).toBe(before.length); const from = strToU8(before); const to = strToU8(after); const copy = Uint8Array.from(bytes);
  for (let offset = 0; offset <= copy.length - from.length; offset += 1) {
    if (from.every((value, index) => copy[offset + index] === value)) copy.set(to, offset);
  }
  return copy;
}

function replaceCentralSize(bytes: Uint8Array, path: string, size: number): Uint8Array<ArrayBuffer> {
  const copy = Uint8Array.from(bytes); const view = new DataView(copy.buffer); const decoder = new TextDecoder();
  for (let offset = 0; offset + 46 <= copy.length; offset += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) continue;
    const nameLength = view.getUint16(offset + 28, true); const extraLength = view.getUint16(offset + 30, true); const commentLength = view.getUint16(offset + 32, true);
    if (decoder.decode(copy.subarray(offset + 46, offset + 46 + nameLength)) === path) view.setUint32(offset + 24, size, true);
    offset += 45 + nameLength + extraLength + commentLength;
  }
  return copy;
}

interface ZipLocation { path: string; centralOffset: number; localOffset: number; dataOffset: number }

function zipLocations(bytes: Uint8Array): ZipLocation[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const decoder = new TextDecoder();
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  const count = view.getUint16(end + 10, true); let offset = view.getUint32(end + 16, true); const result: ZipLocation[] = [];
  for (let index = 0; index < count; index += 1) {
    const nameLength = view.getUint16(offset + 28, true); const extraLength = view.getUint16(offset + 30, true); const commentLength = view.getUint16(offset + 32, true); const localOffset = view.getUint32(offset + 42, true);
    const path = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    result.push({ path, centralOffset: offset, localOffset, dataOffset: localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true) });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return result;
}

function setEntryFlags(bytes: Uint8Array, path: string, flags: number): Uint8Array<ArrayBuffer> {
  const copy = Uint8Array.from(bytes); const view = new DataView(copy.buffer); const location = zipLocations(copy).find((entry) => entry.path === path)!;
  view.setUint16(location.centralOffset + 8, flags, true); view.setUint16(location.localOffset + 6, flags, true); return copy;
}

function overlapStoredEntryData(): Uint8Array<ArrayBuffer> {
  const copy = Uint8Array.from(zipSync({ 'one.bin': strToU8('1'), 'two.bin': strToU8('2') }, { level: 0 })); const view = new DataView(copy.buffer); const [first, second] = zipLocations(copy).sort((a, b) => a.dataOffset - b.dataOffset);
  const size = second.dataOffset - first.dataOffset + 1;
  view.setUint32(first.centralOffset + 20, size, true); view.setUint32(first.centralOffset + 24, size, true); view.setUint32(first.localOffset + 18, size, true); view.setUint32(first.localOffset + 22, size, true);
  return copy;
}

describe('portable project archives', () => {
  it('round-trips assets and imports an independent atomic copy', async () => {
    const { db, row, archive } = await fixture(); expect(archive.type).toBe(PROJECT_ARCHIVE_MIME);
    const archiveBytes = new Uint8Array(await archive.arrayBuffer()); const archiveView = new DataView(archiveBytes.buffer);
    expect(zipLocations(archiveBytes).every((entry) => archiveView.getUint16(entry.centralOffset + 10, true) === 0 && archiveView.getUint16(entry.localOffset + 8, true) === 0)).toBe(true);
    const entries = unzipSync(archiveBytes); const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    expect(manifest).toMatchObject({ format: 'floor-plannito', formatVersion: 1, projectSchemaVersion: 2 });
    const validated = await validateProjectArchive(archive); expect(validated.document.id).not.toBe(row.id); expect(validated.document.assets[0].id).not.toBe(row.document.assets[0].id); expect(validated.document.openings[0]).toMatchObject({ hingeSide: 'end', swingSide: 'negative' });
    const imported = await importProjectArchive(db, archive); expect(imported.document.backgrounds[0].assetId).toBe(imported.document.assets[0].id); expect(imported.document.openings[0]).toMatchObject({ hingeSide: 'end', swingSide: 'negative' }); expect(await db.projects.count()).toBe(2); expect(await db.assets.where('projectId').equals(imported.id).count()).toBe(1);
  });

  it('keeps archive format 1 while round-tripping slab openings, placed zones, and global site pads', async () => {
    const { row, archive } = await fixture();
    const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()));
    const manifest = JSON.parse(strFromU8(entries['manifest.json']));

    const validated = await validateProjectArchive(archive);

    expect(manifest).toMatchObject({ formatVersion: 1, projectSchemaVersion: 2 });
    expect(validated.document.slabs[0].openings).toEqual(row.document.slabs[0].openings);
    expect(validated.document.zones[0]).toEqual(row.document.zones[0]);
    expect(validated.document.zones[0].geometry?.layerId).toBe(row.document.layers[0].id);
    expect(validated.document.settings.site.flatPads).toEqual(row.document.settings.site.flatPads);
    expect(validated.document.settings.site.flatPads[0].id).toBe(row.document.settings.site.flatPads[0].id);
  });

  it('rejects malicious new region geometry at the archive schema boundary', async () => {
    const { archive } = await fixture();
    const crossedZone = await rewrite(archive, (entries) => {
      const project = JSON.parse(strFromU8(entries['project.json']));
      project.zones[0].geometry.vertices = [{ x: 0, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }, { x: 3, y: 0 }];
      entries['project.json'] = strToU8(JSON.stringify(project));
    });
    await expect(validateProjectArchive(crossedZone)).rejects.toThrow(/valid project document/i);

    const outsideOpening = await rewrite(archive, (entries) => {
      const project = JSON.parse(strFromU8(entries['project.json']));
      project.slabs[0].openings[0] = [{ x: 7, y: 5 }, { x: 9, y: 5 }, { x: 7, y: 7 }];
      entries['project.json'] = strToU8(JSON.stringify(project));
    });
    await expect(validateProjectArchive(outsideOpening)).rejects.toThrow(/valid project document/i);
  });

  it('preserves malformed legacy site-pad geometry for defensive outline-only consumers', async () => {
    const { archive } = await fixture();
    const vertices = [{ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 0 }];
    const legacyPad = await rewrite(archive, (entries) => {
      const project = JSON.parse(strFromU8(entries['project.json']));
      project.settings.site.flatPads[0].vertices = vertices;
      entries['project.json'] = strToU8(JSON.stringify(project));
    });
    const validated = await validateProjectArchive(legacyPad);
    expect(validated.document.settings.site.flatPads[0].vertices).toEqual(vertices);
  });

  it('normalizes project and stored asset metadata consistently during import', async () => {
    const { db, archive } = await fixture();
    const padded = await rewrite(archive, (entries) => {
      const project = JSON.parse(strFromU8(entries['project.json'])); project.assets[0].fileName = ' background.png ';
      entries['project.json'] = strToU8(JSON.stringify(project));
    });

    const imported = await importProjectArchive(db, padded);
    const storedAsset = await db.assets.where('projectId').equals(imported.id).first();
    expect(imported.document.assets[0].fileName).toBe('background.png');
    expect(storedAsset?.metadata).toEqual(imported.document.assets[0]);
  });

  it('imports a format-1/schema-1 archive as a persisted V2 project', async () => {
    const { db, archive } = await fixture();
    const legacy = await rewrite(archive, (entries) => {
      const manifest = JSON.parse(strFromU8(entries['manifest.json']));
      const project = JSON.parse(strFromU8(entries['project.json']));
      manifest.projectSchemaVersion = 1;
      // Build a proper V1 document without V2-only fields and keep the asset
      const assetMeta = project.assets[0];
      const v1Project = {
        schemaVersion: 1,
        id: project.id,
        metadata: project.metadata,
        settings: {
          displayUnit: project.settings.displayUnit,
          grid: { enabled: project.settings.grid.enabled, spacing: project.settings.grid.spacing, subdivisions: project.settings.grid.subdivisions },
          snap: project.settings.snap,
        },
        layers: project.layers.map((l: { id: string; name: string; elevation: number; height: number; visible: boolean; locked: boolean }) =>
          ({ id: l.id, name: l.name, elevation: l.elevation, height: l.height, visible: l.visible, locked: l.locked })),
        vertices: project.vertices,
        walls: project.walls.map((w: Record<string, unknown>) => {
          const { typeId, curve, phase, ...rest } = w;
          void typeId; void curve; void phase;
          return rest;
        }),
        openings: project.openings.map((o: Record<string, unknown>) => ({
          id: o.id, layerId: o.layerId, wallId: o.wallId, kind: o.kind,
          offset: o.offset, width: o.width, sillHeight: o.sillHeight, height: o.height,
        })),
        items: project.items.map((i: Record<string, unknown>) => {
          const { locked, color, materialTag, phase, ...rest } = i;
          void locked; void color; void materialTag; void phase;
          return rest;
        }),
        customFurnitureDefinitions: [],
        labels: [],
        dimensions: [],
        backgrounds: [{
          id: project.backgrounds[0].id, layerId: project.backgrounds[0].layerId,
          assetId: assetMeta.id, kind: 'image', pageNumber: null,
          pixelWidth: project.backgrounds[0].pixelWidth, pixelHeight: project.backgrounds[0].pixelHeight,
          opacity: project.backgrounds[0].opacity,
          transform: project.backgrounds[0].transform,
          metresPerPixel: project.backgrounds[0].metresPerPixel,
        }],
        assets: [{ id: assetMeta.id, fileName: assetMeta.fileName, mimeType: assetMeta.mimeType, byteSize: assetMeta.byteSize, createdAt: assetMeta.createdAt }],
      };
      entries['project.json'] = strToU8(JSON.stringify(v1Project));
      entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    });

    const validated = await validateProjectArchive(legacy);
    expect(validated.document.schemaVersion).toBe(2);
    expect(validated.document.openings[0]).toMatchObject({ hingeSide: 'start', swingSide: 'positive' });
    const imported = await importProjectArchive(db, legacy);
    expect(imported.document.schemaVersion).toBe(2);
    expect((await db.projects.get(imported.id))?.document.schemaVersion).toBe(2);
  });

  it('rejects manifest/project schema mismatches and future project schemas', async () => {
    const { archive } = await fixture();
    const mismatch = await rewrite(archive, (entries) => {
      const manifest = JSON.parse(strFromU8(entries['manifest.json'])); manifest.projectSchemaVersion = 1;
      entries['manifest.json'] = strToU8(JSON.stringify(manifest));
    });
    await expect(validateProjectArchive(mismatch)).rejects.toThrow(/does not match/);

    const future = await rewrite(archive, (entries) => {
      const manifest = JSON.parse(strFromU8(entries['manifest.json'])); const project = JSON.parse(strFromU8(entries['project.json']));
      manifest.projectSchemaVersion = 3; project.schemaVersion = 3;
      entries['manifest.json'] = strToU8(JSON.stringify(manifest)); entries['project.json'] = strToU8(JSON.stringify(project));
    });
    await expect(validateProjectArchive(future)).rejects.toThrow(/schema version is not supported/);
  });

  it('rejects corrupted hashes and missing assets without writing', async () => {
    const { db, archive } = await fixture();
    const corrupt = await rewrite(archive, (entries) => { const manifest = JSON.parse(strFromU8(entries['manifest.json'])); manifest.assets[0].sha256 = '0'.repeat(64); entries['manifest.json'] = strToU8(JSON.stringify(manifest)); });
    await expect(importProjectArchive(db, corrupt)).rejects.toThrow(/SHA-256/); expect(await db.projects.count()).toBe(1); expect(await db.assets.count()).toBe(1);
    const missing = await rewrite(archive, (entries) => { const manifest = JSON.parse(strFromU8(entries['manifest.json'])); delete entries[manifest.assets[0].path]; });
    await expect(validateProjectArchive(missing)).rejects.toThrow(/missing|unreferenced/i);
  });

  it('rejects traversal and duplicate paths before extraction', async () => {
    await expect(validateProjectArchive(new Blob([zipSync({ '../bad': strToU8('x') }, { level: 0 })]))).rejects.toThrow(/Unsafe archive path/);
    const original = zipSync({ 'one.json': strToU8('1'), 'two.json': strToU8('2') }, { level: 0 });
    const duplicate = replaceAll(original, 'two.json', 'one.json');
    await expect(validateProjectArchive(new Blob([Uint8Array.from(duplicate)]))).rejects.toThrow(/duplicate path/);
  });

  it('rejects oversized declarations, unsupported versions, and invalid project schema', async () => {
    const { archive } = await fixture();
    const oversized = await rewrite(archive, (entries) => { const manifest = JSON.parse(strFromU8(entries['manifest.json'])); manifest.assets[0].byteLength = MAX_ARCHIVE_DECOMPRESSED_BYTES + 1; entries['manifest.json'] = strToU8(JSON.stringify(manifest)); });
    await expect(validateProjectArchive(oversized)).rejects.toThrow(/manifest|128 MiB/i);
    const newer = await rewrite(archive, (entries) => { const manifest = JSON.parse(strFromU8(entries['manifest.json'])); manifest.formatVersion = 2; entries['manifest.json'] = strToU8(JSON.stringify(manifest)); });
    await expect(validateProjectArchive(newer)).rejects.toThrow(/version is not supported/);
    const invalid = await rewrite(archive, (entries) => { const project = JSON.parse(strFromU8(entries['project.json'])); project.layers = []; entries['project.json'] = strToU8(JSON.stringify(project)); });
    await expect(validateProjectArchive(invalid)).rejects.toThrow(/valid project document/);
    const excessiveAssets = await rewrite(archive, (entries) => { const manifest = JSON.parse(strFromU8(entries['manifest.json'])); manifest.assets = new Array(PROJECT_COLLECTION_LIMITS.assets + 1).fill(0); entries['manifest.json'] = strToU8(JSON.stringify(manifest)); });
    await expect(validateProjectArchive(excessiveAssets)).rejects.toThrow(/manifest is invalid/);
  });

  it('rejects oversized JSON and aggregate central-directory declarations before decompression or writes', async () => {
    const { db, archive } = await fixture();
    const oversizedProject = replaceCentralSize(new Uint8Array(await archive.arrayBuffer()), 'project.json', MAX_PROJECT_JSON_BYTES + 1);
    await expect(importProjectArchive(db, new Blob([oversizedProject]))).rejects.toThrow('project.json exceeds the 16 MiB');
    expect(await db.projects.count()).toBe(1); expect(await db.assets.count()).toBe(1);

    let aggregate = zipSync({ 'one.bin': strToU8('1'), 'two.bin': strToU8('2') }, { level: 0 });
    aggregate = replaceCentralSize(aggregate, 'one.bin', 70 * 1024 * 1024);
    aggregate = replaceCentralSize(aggregate, 'two.bin', 70 * 1024 * 1024);
    await expect(validateProjectArchive(new Blob([aggregate]))).rejects.toThrow(/128 MiB|sizes must match/);
  });

  it('rejects compression, inconsistent sizes, data descriptors, and overlapping stored ranges', async () => {
    await expect(validateProjectArchive(new Blob([zipSync({ 'manifest.json': strToU8('x'.repeat(1_000)) }, { level: 6 })]))).rejects.toThrow(/STORE compression method/);

    const stored = zipSync({ 'manifest.json': strToU8('{}'), 'project.json': strToU8('{}') }, { level: 0 });
    const centralForgery = Uint8Array.from(stored); const centralView = new DataView(centralForgery.buffer); const centralEntry = zipLocations(centralForgery)[0];
    centralView.setUint32(centralEntry.centralOffset + 20, 3, true); centralView.setUint32(centralEntry.centralOffset + 24, 3, true);
    await expect(validateProjectArchive(new Blob([centralForgery]))).rejects.toThrow(/inconsistent/);

    const localForgery = Uint8Array.from(stored); const localView = new DataView(localForgery.buffer); const localEntry = zipLocations(localForgery)[0];
    localView.setUint32(localEntry.localOffset + 18, 3, true); localView.setUint32(localEntry.localOffset + 22, 3, true);
    await expect(validateProjectArchive(new Blob([localForgery]))).rejects.toThrow(/inconsistent/);
    await expect(validateProjectArchive(new Blob([setEntryFlags(stored, 'manifest.json', 8)]))).rejects.toThrow(/data descriptors/);
    await expect(validateProjectArchive(new Blob([overlapStoredEntryData()]))).rejects.toThrow(/overlap/);
  });

  it('round-trips a backup archive with assets (write and re-import)', async () => {
    const { db, archive } = await fixture();

    // The archive should be importable through the production validator
    const validated = await validateProjectArchive(archive);
    expect(validated.document.id).not.toBe((await db.projects.toCollection().first())!.id);
    expect(validated.assets.length).toBe(1);
    expect(validated.assets[0].blob.type).toBe('image/png');

    // Import the backup — this is the same path auto-backup uses
    const imported = await importProjectArchive(db, archive);
    expect(imported.document.backgrounds[0].assetId).toBe(imported.document.assets[0].id);
    expect(imported.document.openings[0]).toMatchObject({ hingeSide: 'end', swingSide: 'negative' });
  });

  it('includes title-block logo assets in the archive', async () => {
    const db = makeDatabase();
    const row = await createProject(db, 'Logo test');
    const assetId = createId();
    const blob = new Blob([pngBytes], { type: 'image/png' });
    const metadata = { id: assetId, fileName: 'logo.png', mimeType: 'image/png' as const, byteSize: blob.size, createdAt: new Date().toISOString() };
    row.document.assets.push(metadata);

    // Add a sheet with a title-block logo reference (no backgrounds use this asset)
    const sheetId = createId();
    (row.document as Record<string, unknown>).sheets = [{
      id: sheetId, name: 'Sheet 1', sheetSize: 'a4', orientation: 'landscape',
      viewports: [], revisionTable: [],
      titleBlock: { projectName: '', projectAddress: '', sheetNumber: '', sheetTitle: '', date: '', revision: '',
        designedBy: '', checkedBy: '', logoAssetId: assetId },
    }];
    await saveProject(db, row.document, 0);
    await putAsset(db, row.id, metadata, blob);

    const archive = await createProjectArchive(db, row.document);
    const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()));
    const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    expect(manifest.assets.length).toBe(1);
    expect(manifest.assets[0].id).toBe(assetId);

    const validated = await validateProjectArchive(archive);
    expect(validated.assets.length).toBe(1);
    expect(validated.assets[0].metadata.id).toBe(validated.document.assets[0].id);
  });

  it('rejects intrinsic dimension mismatches and the former 12-byte PNG prefix payload', async () => {
    const { db, archive } = await fixture();
    const mismatch = await rewrite(archive, (entries) => { const project = JSON.parse(strFromU8(entries['project.json'])); project.backgrounds[0].pixelWidth = 11; entries['project.json'] = strToU8(JSON.stringify(project)); });
    await expect(importProjectArchive(db, mismatch)).rejects.toThrow('dimensions do not match');
    expect(await db.projects.count()).toBe(1); expect(await db.assets.count()).toBe(1);

    const prefixOnly = await rewrite(archive, (entries) => {
      const manifest = JSON.parse(strFromU8(entries['manifest.json'])); const project = JSON.parse(strFromU8(entries['project.json'])); const path = manifest.assets[0].path;
      entries[path] = pngBytes.subarray(0, 12); manifest.assets[0].byteLength = 12; project.assets[0].byteSize = 12;
      entries['manifest.json'] = strToU8(JSON.stringify(manifest)); entries['project.json'] = strToU8(JSON.stringify(project));
    });
    await expect(validateProjectArchive(prefixOnly)).rejects.toThrow(/PNG header is truncated|malformed/);
  });
});
