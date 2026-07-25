import { strToU8, zipSync, type Zippable } from 'fflate';
import { z } from 'zod';
import packageJson from '../../package.json';
import { crc32 } from '../checksum';
import { createId } from '../domain/defaults';
import { migrateProjectDocument } from '../domain/migrations';
import { CURRENT_PROJECT_SCHEMA_VERSION, PROJECT_COLLECTION_LIMITS, validateProjectDocument, type ProjectDocument } from '../domain/model';
import { MAX_IMPORT_BYTES, assertRasterStructure, type RasterDimensions } from '../imports/fileValidation';
import { addImportedProject, getAssetForProject, type AssetRow, type FloorPlanDatabase, type ProjectRow } from '../persistence/database';

export const PROJECT_ARCHIVE_MIME = 'application/vnd.floor-plannito+zip';
export const MAX_ARCHIVE_COMPRESSED_BYTES = 250 * 1024 * 1024;
export const MAX_ARCHIVE_DECOMPRESSED_BYTES = 128 * 1024 * 1024;
export const MAX_ARCHIVE_ENTRIES = PROJECT_COLLECTION_LIMITS.assets + 2;
export const MAX_MANIFEST_BYTES = 1 * 1024 * 1024;
export const MAX_PROJECT_JSON_BYTES = 16 * 1024 * 1024;

const MIME_EXTENSION = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const;
type AssetMime = keyof typeof MIME_EXTENSION;

const manifestAssetSchema = z.object({
  id: z.string().uuid(),
  path: z.string().min(1),
  mime: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  byteLength: z.number().int().nonnegative().max(MAX_ARCHIVE_DECOMPRESSED_BYTES),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();

const manifestSchema = z.object({
  format: z.literal('floor-plannito'),
  formatVersion: z.literal(1),
  projectSchemaVersion: z.union([z.literal(1), z.literal(CURRENT_PROJECT_SCHEMA_VERSION)]),
  appVersion: z.string().min(1).max(50),
  exportedAt: z.string().datetime(),
  projectPath: z.literal('project.json'),
  assets: z.array(manifestAssetSchema).max(PROJECT_COLLECTION_LIMITS.assets),
}).strict();

export type ProjectArchiveManifest = z.infer<typeof manifestSchema>;

const readBlob = async (blob: Blob): Promise<Uint8Array> => {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result as ArrayBuffer); reader.onerror = () => reject(reader.error ?? new Error('The local file could not be read.')); reader.readAsArrayBuffer(blob);
  });
  return new Uint8Array(buffer);
};
const hex = (bytes: ArrayBuffer): string => Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, '0')).join('');
const arrayBufferView = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => bytes.buffer instanceof ArrayBuffer
  ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  : Uint8Array.from(bytes);
const sha256 = async (bytes: Uint8Array): Promise<string> => hex(await crypto.subtle.digest('SHA-256', arrayBufferView(bytes)));
const assetPath = (id: string, mime: AssetMime) => `assets/${id}.${MIME_EXTENSION[mime]}`;

function assertSafePath(path: string): void {
  if (!path || path.includes('\\') || path.startsWith('/') || /^[a-z]:/i.test(path) || path.split('/').some((part) => part === '..' || part === '')) {
    throw new Error(`Unsafe archive path: ${path || '(empty)'}`);
  }
}

function findEndRecord(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minimum = Math.max(0, bytes.length - 65_557);
  for (let offset = bytes.length - 22; offset >= minimum; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50 && offset + 22 + view.getUint16(offset + 20, true) === bytes.length) return offset;
  }
  throw new Error('The file is not a complete ZIP archive.');
}

interface InspectedZipEntry { path: string; size: number; dataOffset: number; crc: number }

function inspectZip(bytes: Uint8Array): InspectedZipEntry[] {
  if (bytes.length === 0) throw new Error('The selected project file is empty.');
  if (bytes.length > MAX_ARCHIVE_COMPRESSED_BYTES) throw new Error('Project archives larger than 250 MiB are not supported.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEndRecord(bytes);
  const entries = view.getUint16(end + 10, true);
  const centralSize = view.getUint32(end + 12, true);
  const centralOffset = view.getUint32(end + 16, true);
  if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0 || view.getUint16(end + 8, true) !== entries) throw new Error('Multi-disk ZIP archives are not supported.');
  if (entries > MAX_ARCHIVE_ENTRIES) throw new Error('The archive contains too many entries.');
  if (entries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) throw new Error('ZIP64 project archives are not supported.');
  if (centralOffset + centralSize !== end) throw new Error('The ZIP directory is invalid.');

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const inspected: InspectedZipEntry[] = [];
  const seen = new Set<string>();
  let total = 0;
  let offset = centralOffset;
  for (let index = 0; index < entries; index += 1) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) throw new Error('The ZIP directory is invalid.');
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const centralCrc = view.getUint32(offset + 16, true);
    const compressed = view.getUint32(offset + 20, true);
    const decompressed = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const next = offset + 46 + nameLength + extraLength + commentLength;
    if (next > end || compressed === 0xffffffff || decompressed === 0xffffffff) throw new Error('The ZIP entry metadata is invalid.');
    if (view.getUint16(offset + 34, true) !== 0 || localOffset + 30 > centralOffset || view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('The ZIP local entry metadata is invalid.');
    if (flags & 1) throw new Error('Encrypted project archives are not supported.');
    if (flags & 8) throw new Error('ZIP data descriptors are not supported.');
    if (method !== 0) throw new Error('Project archives must use the STORE compression method.');
    const path = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    assertSafePath(path);
    if (seen.has(path)) throw new Error(`The archive contains a duplicate path: ${path}`);
    seen.add(path);
    if (path === 'manifest.json' && decompressed > MAX_MANIFEST_BYTES) throw new Error('manifest.json exceeds the 1 MiB safety limit.');
    if (path === 'project.json' && decompressed > MAX_PROJECT_JSON_BYTES) throw new Error('project.json exceeds the 16 MiB safety limit.');
    if (path !== 'manifest.json' && path !== 'project.json' && decompressed > MAX_IMPORT_BYTES) throw new Error(`Archive entry exceeds the 100 MiB safety limit: ${path}`);
    total += decompressed;
    if (total > MAX_ARCHIVE_DECOMPRESSED_BYTES) throw new Error('The archive expands beyond the 128 MiB safety limit.');
    if (compressed !== decompressed) throw new Error('Stored ZIP entry sizes must match.');
    const localFlags = view.getUint16(localOffset + 6, true);
    const localMethod = view.getUint16(localOffset + 8, true);
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    if (localFlags !== flags || localMethod !== method || view.getUint32(localOffset + 14, true) !== centralCrc
      || view.getUint32(localOffset + 18, true) !== compressed || view.getUint32(localOffset + 22, true) !== decompressed
      || dataOffset > centralOffset || compressed > centralOffset - dataOffset
      || decoder.decode(bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength)) !== path) {
      throw new Error('The ZIP local entry metadata is inconsistent.');
    }
    inspected.push({ path, size: decompressed, dataOffset, crc: centralCrc });
    offset = next;
  }
  if (offset !== centralOffset + centralSize) throw new Error('The ZIP directory size is invalid.');
  const dataRanges = inspected.filter((entry) => entry.size > 0).sort((a, b) => a.dataOffset - b.dataOffset);
  for (let index = 1; index < dataRanges.length; index += 1) {
    if (dataRanges[index].dataOffset < dataRanges[index - 1].dataOffset + dataRanges[index - 1].size) throw new Error('ZIP entry data ranges overlap.');
  }
  for (const entry of inspected) {
    if (crc32(bytes, entry.dataOffset, entry.dataOffset + entry.size) !== entry.crc) throw new Error(`ZIP entry failed its CRC check: ${entry.path}`);
  }
  return inspected;
}

function parseJson(bytes: Uint8Array, label: string): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error(`${label} is not valid UTF-8 JSON.`);
  }
}

function assertImage(bytes: Uint8Array, mime: AssetMime): RasterDimensions {
  const dimensions = assertRasterStructure(bytes);
  const expected = mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpeg' : 'webp';
  if (dimensions.kind !== expected) throw new Error(`An asset's bytes do not match its declared MIME type (${mime}).`);
  return dimensions;
}

function referencedAssetIds(document: ProjectDocument): Set<string> {
  const ids = new Set(document.backgrounds.map((background) => background.assetId));
  // Include title-block logo assets
  for (const sheet of document.sheets ?? []) {
    if (sheet.titleBlock.logoAssetId) ids.add(sheet.titleBlock.logoAssetId);
  }
  return ids;
}

function assertReferencedDimensions(document: ProjectDocument, assetId: string, dimensions: RasterDimensions): void {
  for (const background of document.backgrounds) {
    if (background.assetId !== assetId) continue;
    const exact = background.pixelWidth === dimensions.width && background.pixelHeight === dimensions.height;
    const oriented = dimensions.kind === 'jpeg' && dimensions.orientationSwapsAxes && background.pixelWidth === dimensions.height && background.pixelHeight === dimensions.width;
    if (!exact && !oriented) throw new Error(`Background dimensions do not match the referenced image (${assetId}).`);
  }
}

export async function createProjectArchive(db: FloorPlanDatabase, documentInput: ProjectDocument): Promise<Blob> {
  const source = validateProjectDocument(documentInput);
  const referenced = referencedAssetIds(source);
  const document = structuredClone(source);
  document.assets = document.assets.filter((asset) => referenced.has(asset.id));
  validateProjectDocument(document);
  if (document.assets.length !== referenced.size) throw new Error('The project references asset metadata that is missing.');

  const files: Zippable = {};
  const manifestAssets: ProjectArchiveManifest['assets'] = [];
  let totalBytes = 0;
  for (const metadata of [...document.assets].sort((a, b) => a.id.localeCompare(b.id))) {
    const mime = metadata.mimeType as AssetMime;
    if (!(mime in MIME_EXTENSION)) throw new Error(`Unsupported project asset type: ${metadata.mimeType}`);
    const row = await getAssetForProject(db, document.id, metadata.id);
    if (!row) throw new Error(`A referenced local asset is missing (${metadata.id}).`);
    if (row.blob.size !== metadata.byteSize) throw new Error(`Stored asset metadata does not match (${metadata.id}).`);
    const bytes = await readBlob(row.blob);
    if (bytes.length > MAX_IMPORT_BYTES) throw new Error(`A project asset exceeds the 100 MiB safety limit (${metadata.id}).`);
    totalBytes += bytes.length;
    if (totalBytes > MAX_ARCHIVE_DECOMPRESSED_BYTES) throw new Error('Project assets exceed the 128 MiB archive safety limit.');
    assertReferencedDimensions(document, metadata.id, assertImage(bytes, mime));
    const path = assetPath(metadata.id, mime);
    manifestAssets.push({ id: metadata.id, path, mime, byteLength: bytes.length, sha256: await sha256(bytes) });
    files[path] = [bytes, { level: 0 }];
  }
  const manifest: ProjectArchiveManifest = {
    format: 'floor-plannito', formatVersion: 1, projectSchemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    appVersion: packageJson.version, exportedAt: new Date().toISOString(), projectPath: 'project.json', assets: manifestAssets,
  };
  const manifestBytes = strToU8(JSON.stringify(manifest, null, 2));
  const projectBytes = strToU8(JSON.stringify(document, null, 2));
  if (manifestBytes.length > MAX_MANIFEST_BYTES) throw new Error('manifest.json exceeds the 1 MiB safety limit.');
  if (projectBytes.length > MAX_PROJECT_JSON_BYTES) throw new Error('project.json exceeds the 16 MiB safety limit.');
  if (totalBytes + manifestBytes.length + projectBytes.length > MAX_ARCHIVE_DECOMPRESSED_BYTES) throw new Error('The project exceeds the 128 MiB archive safety limit.');
  files['manifest.json'] = [manifestBytes, { level: 0 }];
  files['project.json'] = [projectBytes, { level: 0 }];
  return new Blob([zipSync(files, { level: 0 })], { type: PROJECT_ARCHIVE_MIME });
}

export interface ValidatedProjectArchive {
  document: ProjectDocument;
  assets: AssetRow[];
}

export async function validateProjectArchive(file: Blob): Promise<ValidatedProjectArchive> {
  if (file.size === 0) throw new Error('The selected project file is empty.');
  if (file.size > MAX_ARCHIVE_COMPRESSED_BYTES) throw new Error('Project archives larger than 250 MiB are not supported.');
  const bytes = await readBlob(file);
  const inspected = inspectZip(bytes);
  const entries = new Map(inspected.map((entry) => [entry.path, bytes.subarray(entry.dataOffset, entry.dataOffset + entry.size)]));
  const manifestBytes = entries.get('manifest.json');
  const projectBytes = entries.get('project.json');
  if (!manifestBytes || !projectBytes) throw new Error('The archive must contain manifest.json and project.json.');

  const rawManifest = parseJson(manifestBytes, 'manifest.json');
  if (typeof rawManifest === 'object' && rawManifest !== null && !Array.isArray(rawManifest)) {
    const candidate = rawManifest as Record<string, unknown>;
    if (candidate.format !== 'floor-plannito') throw new Error('This is not a Floor Plannito project archive.');
    if (candidate.formatVersion !== 1) throw new Error('This project archive version is not supported.');
    if (candidate.projectSchemaVersion !== 1 && candidate.projectSchemaVersion !== CURRENT_PROJECT_SCHEMA_VERSION) throw new Error('This project schema version is not supported.');
  }
  if (typeof rawManifest !== 'object' || rawManifest === null || Array.isArray(rawManifest)
    || !Array.isArray((rawManifest as Record<string, unknown>).assets)
    || (rawManifest as { assets: unknown[] }).assets.length > PROJECT_COLLECTION_LIMITS.assets) throw new Error('The project archive manifest is invalid.');
  const parsedManifest = manifestSchema.safeParse(rawManifest);
  if (!parsedManifest.success) throw new Error('The project archive manifest is invalid.');
  const manifest = parsedManifest.data;

  const expectedPaths = new Set(['manifest.json', 'project.json', ...manifest.assets.map((asset) => asset.path)]);
  if (expectedPaths.size !== manifest.assets.length + 2 || inspected.some((entry) => !expectedPaths.has(entry.path)) || inspected.length !== expectedPaths.size) {
    throw new Error('The archive contains missing, duplicate, or unreferenced files.');
  }

  const rawProject = parseJson(projectBytes, 'project.json');
  const rawProjectSchemaVersion = typeof rawProject === 'object' && rawProject !== null && !Array.isArray(rawProject)
    ? (rawProject as { schemaVersion?: unknown }).schemaVersion
    : undefined;
  if (manifest.projectSchemaVersion !== rawProjectSchemaVersion) throw new Error('The manifest project schema version does not match project.json.');
  let source: ProjectDocument;
  try {
    source = migrateProjectDocument(rawProject);
  } catch {
    throw new Error('project.json does not contain a valid project document.');
  }

  const metadataById = new Map(source.assets.map((asset) => [asset.id, asset]));
  const referenced = referencedAssetIds(source);
  if (metadataById.size !== manifest.assets.length || referenced.size !== manifest.assets.length) throw new Error('The project contains missing or unreferenced asset metadata.');
  const totalDeclared = manifest.assets.reduce((sum, asset) => sum + asset.byteLength, 0);
  if (totalDeclared > MAX_ARCHIVE_DECOMPRESSED_BYTES) throw new Error('The archive declares more than 128 MiB of assets.');

  const now = new Date().toISOString();
  const newProjectId = createId();
  const idMap = new Map<string, string>();
  const assets: AssetRow[] = [];
  for (const entry of manifest.assets) {
    assertSafePath(entry.path);
    if (entry.path !== assetPath(entry.id, entry.mime)) throw new Error('An asset path does not match its ID and MIME type.');
    const metadata = metadataById.get(entry.id);
    if (!metadata || !referenced.has(entry.id)) throw new Error('The manifest references an asset not used by the project.');
    if (metadata.mimeType !== entry.mime || metadata.byteSize !== entry.byteLength) throw new Error('Asset metadata does not match the manifest.');
    const assetBytes = entries.get(entry.path);
    if (!assetBytes || assetBytes.length !== entry.byteLength) throw new Error('An asset is missing or has the wrong declared size.');
    assertReferencedDimensions(source, entry.id, assertImage(assetBytes, entry.mime));
    if (await sha256(assetBytes) !== entry.sha256) throw new Error('An asset failed its SHA-256 integrity check.');
    const newId = createId();
    idMap.set(entry.id, newId);
    const remappedMetadata = { ...metadata, id: newId, createdAt: now };
    assets.push({ id: newId, projectId: newProjectId, metadata: remappedMetadata, blob: new Blob([arrayBufferView(assetBytes)], { type: entry.mime }) });
  }

  const document = structuredClone(source);
  document.id = newProjectId;
  document.metadata.name = `${document.metadata.name} imported`.slice(0, 120);
  document.metadata.createdAt = now;
  document.metadata.updatedAt = now;
  document.assets = document.assets.map((metadata) => ({ ...metadata, id: idMap.get(metadata.id)!, createdAt: now }));
  document.backgrounds = document.backgrounds.map((background) => ({ ...background, assetId: idMap.get(background.assetId)! }));
  // Remap title-block logo asset references
  if (document.sheets) {
    document.sheets = document.sheets.map((sheet) => ({
      ...sheet,
      titleBlock: {
        ...sheet.titleBlock,
        logoAssetId: sheet.titleBlock.logoAssetId ? (idMap.get(sheet.titleBlock.logoAssetId) ?? null) : null,
      },
    }));
  }
  // Remap snapshot embedded asset references
  if (document.snapshots) {
    document.snapshots = document.snapshots.map((snapshot) => {
      const restored = JSON.parse(snapshot.documentJson);
      const remapped = remapImportAssetIds(restored, idMap);
      return { ...snapshot, documentJson: JSON.stringify(remapped) };
    });
  }
  return { document: validateProjectDocument(document), assets };
}

/** Remap asset IDs within an imported document (backgrounds and title-block logos). */
function remapImportAssetIds(doc: Record<string, unknown>, idMap: Map<string, string>): Record<string, unknown> {
  const clone = structuredClone(doc);
  if (Array.isArray(clone.backgrounds)) {
    clone.backgrounds = (clone.backgrounds as { assetId: string }[]).map((bg) => ({
      ...bg,
      assetId: idMap.get(bg.assetId) ?? bg.assetId,
    }));
  }
  if (Array.isArray(clone.sheets)) {
    clone.sheets = (clone.sheets as { titleBlock: { logoAssetId: string | null } }[]).map((sheet) => ({
      ...sheet,
      titleBlock: {
        ...sheet.titleBlock,
        logoAssetId: sheet.titleBlock.logoAssetId ? (idMap.get(sheet.titleBlock.logoAssetId) ?? null) : null,
      },
    }));
  }
  return clone;
}

export async function importProjectArchive(db: FloorPlanDatabase, file: Blob): Promise<ProjectRow> {
  const validated = await validateProjectArchive(file);
  return addImportedProject(db, validated.document, validated.assets);
}
