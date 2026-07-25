import Dexie, { type EntityTable } from 'dexie';
import { z } from 'zod';
import { createDefaultProject, createId } from '../domain/defaults';
import { migrateProjectDocument } from '../domain/migrations';
import { assetMetadataSchema, displayUnitSchema, validateProjectDocument, type AssetMetadata, type ProjectDocument } from '../domain/model';
import { DEFAULT_SHORTCUT_SETTINGS, normalizeShortcutSettings, type ShortcutSettings } from '../commands/shortcuts';
import type { Locale } from '../i18n/locales';

export interface ProjectRow {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  persistedRevision: number;
  document: ProjectDocument;
  starred?: boolean;
  tags?: string[];
  notes?: string;
  viewState?: string; // JSON-serialized view state (camera, active layer, view mode)
}

export type ProjectSummary = Omit<ProjectRow, 'document'>;

export interface AssetRow {
  id: string;
  projectId: string;
  metadata: AssetMetadata;
  blob: Blob;
}

interface SettingRow {
  key: 'app';
  value: AppSettings;
}

const storedAppSettingsSchema = z.object({
  onboardingComplete: z.boolean(),
  localProfile: z.object({
    displayName: z.string().trim().min(1).max(120).nullable(),
    displayUnit: displayUnitSchema,
    shortcuts: z.unknown().optional(),
    proMode: z.boolean().default(false),
    locale: z.enum(['en', 'fr', 'de', 'es', 'ja', 'zh']).default('en'),
  }).strict(),
  tours: z.object({
    homeCompleted: z.boolean(),
    editorCompleted: z.boolean(),
  }).strict().default({ homeCompleted: false, editorCompleted: false }),
}).strict();

export interface AppSettings {
  onboardingComplete: boolean;
  localProfile: {
    displayName: string | null;
    displayUnit: z.infer<typeof displayUnitSchema>;
    shortcuts: ShortcutSettings;
    proMode: boolean;
    locale: Locale;
  };
  tours: { homeCompleted: boolean; editorCompleted: boolean };
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  onboardingComplete: false,
  localProfile: { displayName: null, displayUnit: 'metric', shortcuts: DEFAULT_SHORTCUT_SETTINGS, proMode: false, locale: 'en' },
  tours: { homeCompleted: false, editorCompleted: false },
};

export class ProjectConflictError extends Error {
  constructor(
    public readonly projectId: string,
    public readonly expectedRevision: number,
    public readonly actualRevision: number,
  ) {
    super(`Project changed in another tab (expected revision ${expectedRevision}, found ${actualRevision})`);
    this.name = 'ProjectConflictError';
  }
}

export class FloorPlanDatabase extends Dexie {
  projects!: EntityTable<ProjectRow, 'id'>;
  assets!: EntityTable<AssetRow, 'id'>;
  settings!: EntityTable<SettingRow, 'key'>;

  constructor(name = 'floor-plannito') {
    super(name);
    this.version(1).stores({
      projects: 'id, name, updatedAt',
      assets: 'id, projectId',
      settings: 'key',
    });
  }
}

export const database = new FloorPlanDatabase();

const toRow = (document: ProjectDocument, persistedRevision: number): ProjectRow => ({
  id: document.id,
  name: document.metadata.name,
  createdAt: document.metadata.createdAt,
  updatedAt: document.metadata.updatedAt,
  persistedRevision,
  document,
});

export async function createProject(
  db: FloorPlanDatabase,
  name: string,
  displayUnit: AppSettings['localProfile']['displayUnit'] = 'metric',
  document?: ProjectDocument,
): Promise<ProjectRow> {
  const base = document ?? createDefaultProject(name, displayUnit);
  const doc: ProjectDocument = {
    ...base,
    metadata: {
      ...base.metadata,
      name,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  };
  const validated = validateProjectDocument(doc);
  const row = toRow(validated, 0);
  await db.projects.add(row);
  return row;
}

export async function listProjects(db: FloorPlanDatabase): Promise<ProjectSummary[]> {
  const rows = await db.projects.orderBy('updatedAt').reverse().toArray();
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    persistedRevision: row.persistedRevision,
    starred: row.starred,
    tags: row.tags,
    notes: row.notes,
  }));
}

export async function updateProjectMeta(db: FloorPlanDatabase, id: string, meta: { starred?: boolean; tags?: string[]; notes?: string }): Promise<void> {
  const row = await db.projects.get(id);
  if (!row) throw new Error(`Project not found: ${id}`);
  await db.projects.update(id, meta);
}

export async function updateProjectViewState(db: FloorPlanDatabase, id: string, viewState: string): Promise<void> {
  const row = await db.projects.get(id);
  if (!row) throw new Error(`Project not found: ${id}`);
  await db.projects.update(id, { viewState });
}

export async function loadProject(db: FloorPlanDatabase, id: string): Promise<ProjectRow | undefined> {
  const row = await db.projects.get(id);
  if (!row) return undefined;
  return { ...row, document: migrateProjectDocument(row.document) };
}

export async function saveProject(
  db: FloorPlanDatabase,
  documentInput: ProjectDocument,
  expectedRevision: number,
): Promise<ProjectRow> {
  const document = validateProjectDocument(documentInput);
  return db.transaction('rw', db.projects, async () => {
    const current = await db.projects.get(document.id);
    if (!current) throw new Error(`Project not found: ${document.id}`);
    if (current.persistedRevision !== expectedRevision) {
      throw new ProjectConflictError(document.id, expectedRevision, current.persistedRevision);
    }
    // Preserve row-owned metadata (starred, tags, notes, viewState) that are not
    // part of the document-owned fields. saveProject() updates only document-owned
    // fields, timestamps, name, and the persisted revision.
    const row: ProjectRow = {
      ...toRow(document, expectedRevision + 1),
      starred: current.starred,
      tags: current.tags,
      notes: current.notes,
      viewState: current.viewState,
    };
    await db.projects.put(row);
    return row;
  });
}

export async function renameProject(
  db: FloorPlanDatabase,
  id: string,
  name: string,
  expectedRevision: number,
): Promise<ProjectRow> {
  const row = await loadProject(db, id);
  if (!row) throw new Error(`Project not found: ${id}`);
  const document = structuredClone(row.document);
  document.metadata.name = name.trim();
  document.metadata.updatedAt = new Date().toISOString();
  return saveProject(db, document, expectedRevision);
}

/** Remap asset metadata IDs in a document, including backgrounds and title-block logos. */
function remapDocumentAssetIds(doc: Record<string, unknown>, assetIds: Map<string, string>): Record<string, unknown> {
  const clone = structuredClone(doc);
  // Remap backgrounds
  if (Array.isArray(clone.backgrounds)) {
    clone.backgrounds = (clone.backgrounds as { assetId: string }[]).map((bg) => ({
      ...bg,
      assetId: assetIds.get(bg.assetId) ?? bg.assetId,
    }));
  }
  // Remap title-block logo references
  if (Array.isArray(clone.sheets)) {
    clone.sheets = (clone.sheets as { titleBlock: { logoAssetId: string | null } }[]).map((sheet) => ({
      ...sheet,
      titleBlock: {
        ...sheet.titleBlock,
        logoAssetId: sheet.titleBlock.logoAssetId ? (assetIds.get(sheet.titleBlock.logoAssetId) ?? sheet.titleBlock.logoAssetId) : null,
      },
    }));
  }
  return clone;
}

export async function duplicateProject(db: FloorPlanDatabase, id: string): Promise<ProjectRow> {
  return db.transaction('rw', db.projects, db.assets, async () => {
    const source = await db.projects.get(id);
    if (!source) throw new Error(`Project not found: ${id}`);
    const document = structuredClone(migrateProjectDocument(source.document));
    const now = new Date().toISOString();
    document.id = createId();
    document.metadata.name = `${document.metadata.name} copy`;
    document.metadata.createdAt = now;
    document.metadata.updatedAt = now;

    const sourceAssets = await db.assets.where('projectId').equals(id).toArray();
    const assetIds = new Map<string, string>();
    document.assets = document.assets.map((metadata) => {
      const newId = createId();
      assetIds.set(metadata.id, newId);
      return { ...metadata, id: newId, createdAt: now };
    });
    document.backgrounds = document.backgrounds.map((background) => ({
      ...background,
      assetId: assetIds.get(background.assetId) ?? background.assetId,
    }));
    // Remap title-block logo asset references
    if (document.sheets) {
      document.sheets = document.sheets.map((sheet) => ({
        ...sheet,
        titleBlock: {
          ...sheet.titleBlock,
          logoAssetId: sheet.titleBlock.logoAssetId ? (assetIds.get(sheet.titleBlock.logoAssetId) ?? sheet.titleBlock.logoAssetId) : null,
        },
      }));
    }
    // Remap snapshot asset metadata references
    if (document.snapshots) {
      document.snapshots = document.snapshots.map((snapshot) => {
        const restored = JSON.parse(snapshot.documentJson);
        const remapped = remapDocumentAssetIds(restored, assetIds);
        return { ...snapshot, documentJson: JSON.stringify(remapped) };
      });
    }

    const row = toRow(validateProjectDocument(document), 0);
    await db.projects.add(row);
    if (sourceAssets.length > 0) {
      await db.assets.bulkAdd(sourceAssets.map((asset) => {
        const newId = assetIds.get(asset.id);
        if (!newId) throw new Error(`Asset metadata not found: ${asset.id}`);
        const metadata = document.assets.find((entry) => entry.id === newId);
        if (!metadata) throw new Error(`Duplicated asset metadata not found: ${newId}`);
        return { id: newId, projectId: document.id, metadata, blob: asset.blob };
      }));
    }
    return row;
  });
}

export async function deleteProject(db: FloorPlanDatabase, id: string): Promise<void> {
  await db.transaction('rw', db.projects, db.assets, async () => {
    await db.assets.where('projectId').equals(id).delete();
    await db.projects.delete(id);
  });
}

export async function addImportedProject(
  db: FloorPlanDatabase,
  documentInput: ProjectDocument,
  assetsInput: readonly AssetRow[],
): Promise<ProjectRow> {
  const document = validateProjectDocument(documentInput);
  const metadata = new Map(document.assets.map((asset) => [asset.id, asset]));
  if (metadata.size !== assetsInput.length) throw new Error('Imported asset rows do not match the project document.');
  for (const asset of assetsInput) {
    const expected = metadata.get(asset.id);
    if (!expected || asset.projectId !== document.id || asset.metadata.id !== asset.id || asset.blob.size !== expected.byteSize || asset.blob.type !== expected.mimeType) {
      throw new Error('An imported asset row is inconsistent with the project document.');
    }
  }
  const row = toRow(document, 0);
  return db.transaction('rw', db.projects, db.assets, async () => {
    await db.projects.add(row);
    if (assetsInput.length) await db.assets.bulkAdd([...assetsInput]);
    return row;
  });
}

export async function putAsset(db: FloorPlanDatabase, projectId: string, metadata: AssetMetadata, blob: Blob): Promise<void> {
  const validatedMetadata = assetMetadataSchema.parse(metadata);
  if (validatedMetadata.byteSize !== blob.size || validatedMetadata.mimeType !== blob.type) throw new Error('Asset metadata does not match the blob');
  if (!(await db.projects.get(projectId))) throw new Error(`Project not found: ${projectId}`);
  await db.assets.put({ id: validatedMetadata.id, projectId, metadata: validatedMetadata, blob });
}

export async function getAssetForProject(db: FloorPlanDatabase, projectId: string, id: string): Promise<AssetRow | undefined> {
  const row = await db.assets.get(id);
  if (!row || row.projectId !== projectId) return undefined;
  const parsedMetadata = assetMetadataSchema.safeParse(row.metadata);
  if (!parsedMetadata.success || row.id !== id || parsedMetadata.data.id !== id || row.blob.size !== parsedMetadata.data.byteSize || row.blob.type !== parsedMetadata.data.mimeType) {
    throw new Error(`Stored asset metadata is invalid (${id}).`);
  }
  return { ...row, metadata: parsedMetadata.data };
}

export async function deleteAsset(db: FloorPlanDatabase, projectId: string, id: string): Promise<void> {
  const asset = await db.assets.get(id);
  if (asset?.projectId === projectId) await db.assets.delete(id);
}

export async function getAppSettings(db: FloorPlanDatabase): Promise<AppSettings> {
  const row = await db.settings.get('app');
  if (!row) return structuredClone(DEFAULT_APP_SETTINGS);
  const parsed = storedAppSettingsSchema.safeParse(row.value);
  if (!parsed.success) return structuredClone(DEFAULT_APP_SETTINGS);
  let shortcuts: ShortcutSettings;
  try { shortcuts = parsed.data.localProfile.shortcuts === undefined ? structuredClone(DEFAULT_SHORTCUT_SETTINGS) : normalizeShortcutSettings(parsed.data.localProfile.shortcuts); }
  catch { shortcuts = structuredClone(DEFAULT_SHORTCUT_SETTINGS); }
  return { ...parsed.data, localProfile: { ...parsed.data.localProfile, shortcuts } };
}

export async function saveAppSettings(db: FloorPlanDatabase, settings: AppSettings): Promise<void> {
  const parsed = storedAppSettingsSchema.parse(settings);
  if (parsed.localProfile.shortcuts === undefined) throw new Error('Shortcut settings are required.');
  const value: AppSettings = { ...parsed, localProfile: { ...parsed.localProfile, shortcuts: normalizeShortcutSettings(parsed.localProfile.shortcuts) } };
  await db.settings.put({ key: 'app', value });
}
