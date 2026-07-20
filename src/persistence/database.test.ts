import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import { validateProjectDocumentV1 } from '../domain/model';
import { DEFAULT_SHORTCUT_SETTINGS } from '../commands/shortcuts';
import {
  createProject,
  deleteProject,
  duplicateProject,
  FloorPlanDatabase,
  getAppSettings,
  getAssetForProject,
  listProjects,
  loadProject,
  ProjectConflictError,
  putAsset,
  saveAppSettings,
  saveProject,
} from './database';

const databases: FloorPlanDatabase[] = [];
const makeDatabase = () => {
  const db = new FloorPlanDatabase(`test-${createId()}`);
  databases.push(db);
  return db;
};

async function seedLegacyProject(db: FloorPlanDatabase, persistedRevision = 4) {
  const raw = structuredClone(createDefaultProject('Legacy project')) as unknown as Record<string, unknown>;
  raw.schemaVersion = 1;
  const layerId = (raw.layers as { id: string }[])[0].id;
  const startVertexId = createId(); const endVertexId = createId(); const wallId = createId(); const doorId = createId();
  (raw.vertices as unknown[]).push({ id: startVertexId, layerId, x: 0, y: 0 }, { id: endVertexId, layerId, x: 4, y: 0 });
  (raw.walls as unknown[]).push({ id: wallId, layerId, startVertexId, endVertexId, thickness: .2, height: 2.7 });
  (raw.openings as unknown[]).push({ id: doorId, layerId, wallId, kind: 'door', offset: 1, width: .9, sillHeight: 0, height: 2.1 });
  const document = validateProjectDocumentV1(raw);
  const row = {
    id: document.id,
    name: document.metadata.name,
    createdAt: document.metadata.createdAt,
    updatedAt: document.metadata.updatedAt,
    persistedRevision,
    document,
  };
  await db.projects.add(row as never); // Deliberate raw V1 seed at the IndexedDB boundary.
  return { document, doorId, row };
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map(async (db) => { db.close(); await db.delete(); }));
});

describe('IndexedDB project persistence', () => {
  it('creates, lists, loads, saves and rejects stale revisions', async () => {
    const db = makeDatabase();
    const created = await createProject(db, 'House');
    expect((await listProjects(db))[0].name).toBe('House');
    expect((await loadProject(db, created.id))?.document.id).toBe(created.id);

    const document = structuredClone(created.document);
    document.metadata.description = 'First revision';
    document.metadata.updatedAt = new Date().toISOString();
    const saved = await saveProject(db, document, 0);
    expect(saved.persistedRevision).toBe(1);
    await expect(saveProject(db, document, 0)).rejects.toBeInstanceOf(ProjectConflictError);
  });

  it('duplicates and deletes projects with separately stored blobs', async () => {
    const db = makeDatabase();
    const created = await createProject(db, 'Assets');
    const assetId = createId();
    const blob = new Blob(['plan'], { type: 'image/png' });
    const metadata = { id: assetId, fileName: 'plan.png', mimeType: 'image/png' as const, byteSize: blob.size, createdAt: new Date().toISOString() };
    created.document.assets.push(metadata);
    created.document.backgrounds.push({
      id: createId(), layerId: created.document.layers[0].id, assetId, kind: 'image', pageNumber: null, pixelWidth: 100, pixelHeight: 80,
      opacity: 0.5, transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, metresPerPixel: 0.01,
    });
    await saveProject(db, created.document, 0);
    await putAsset(db, created.id, metadata, blob);

    const unrelated = await createProject(db, 'Other project');
    expect(await getAssetForProject(db, unrelated.id, assetId)).toBeUndefined();
    expect((await getAssetForProject(db, created.id, assetId))?.blob.size).toBe(blob.size);

    const copy = await duplicateProject(db, created.id);
    expect(copy.id).not.toBe(created.id);
    expect(copy.document.assets[0].id).not.toBe(assetId);
    expect(await db.assets.where('projectId').equals(copy.id).count()).toBe(1);
    await deleteProject(db, created.id);
    expect(await db.projects.get(created.id)).toBeUndefined();
    expect(await db.assets.where('projectId').equals(created.id).count()).toBe(0);
  });

  it('lazily migrates V1 on load without writing, then saves the upgrade once', async () => {
    const db = makeDatabase(); const seeded = await seedLegacyProject(db);
    const storedBefore = await db.projects.get(seeded.document.id);

    const loaded = await loadProject(db, seeded.document.id);

    expect(loaded?.persistedRevision).toBe(seeded.row.persistedRevision);
    expect(loaded?.document.schemaVersion).toBe(2);
    expect(loaded?.document.openings[0]).toMatchObject({ id: seeded.doorId, hingeSide: 'start', swingSide: 'positive' });
    expect(await db.projects.get(seeded.document.id)).toEqual(storedBefore);

    const saved = await saveProject(db, loaded!.document, loaded!.persistedRevision);
    expect(saved.persistedRevision).toBe(seeded.row.persistedRevision + 1);
    expect((await db.projects.get(seeded.document.id))?.document.schemaVersion).toBe(2);
  });

  it('duplicates a raw V1 row as V2 without upgrading the source row', async () => {
    const db = makeDatabase(); const seeded = await seedLegacyProject(db, 2);

    const copy = await duplicateProject(db, seeded.document.id);

    expect(copy.document.schemaVersion).toBe(2);
    expect(copy.document.openings[0]).toMatchObject({ hingeSide: 'start', swingSide: 'positive' });
    const source = await db.projects.get(seeded.document.id);
    expect((source?.document as unknown as { schemaVersion: number }).schemaVersion).toBe(1);
    expect(source?.persistedRevision).toBe(2);
  });

  it('rejects direct V1 writes through the V2 save boundary', async () => {
    const db = makeDatabase(); const seeded = await seedLegacyProject(db);
    await expect(saveProject(db, seeded.document as never, seeded.row.persistedRevision)).rejects.toThrow();
    const stored = await db.projects.get(seeded.document.id);
    expect((stored?.document as unknown as { schemaVersion: number }).schemaVersion).toBe(1);
    expect(stored?.persistedRevision).toBe(seeded.row.persistedRevision);
  });

  it('stores a truthful local profile and onboarding preference', async () => {
    const db = makeDatabase();
    expect((await getAppSettings(db)).onboardingComplete).toBe(false);
    await saveAppSettings(db, { onboardingComplete: true, localProfile: { displayName: 'Ari', displayUnit: 'imperial', shortcuts: { version: 1, overrides: { 'tool.wall': ['B'] } }, proMode: false, locale: 'en' }, tours: { homeCompleted: true, editorCompleted: false } });
    expect(await getAppSettings(db)).toEqual({ onboardingComplete: true, localProfile: { displayName: 'Ari', displayUnit: 'imperial', shortcuts: { version: 1, overrides: { 'tool.wall': ['B'] } }, proMode: false, locale: 'en' }, tours: { homeCompleted: true, editorCompleted: false } });
    await db.settings.put({ key: 'app', value: { onboardingComplete: 'yes' } as never });
    expect(await getAppSettings(db)).toEqual({ onboardingComplete: false, localProfile: { displayName: null, displayUnit: 'metric', shortcuts: DEFAULT_SHORTCUT_SETTINGS, proMode: false, locale: 'en' }, tours: { homeCompleted: false, editorCompleted: false } });
  });

  it('adds tour defaults to settings saved before tours without resetting onboarding or profile', async () => {
    const db = makeDatabase();
    await db.settings.put({ key: 'app', value: { onboardingComplete: true, localProfile: { displayName: 'Existing planner', displayUnit: 'imperial' } } as never });
    expect(await getAppSettings(db)).toEqual({
      onboardingComplete: true,
      localProfile: { displayName: 'Existing planner', displayUnit: 'imperial', shortcuts: DEFAULT_SHORTCUT_SETTINGS, proMode: false, locale: 'en' },
      tours: { homeCompleted: false, editorCompleted: false },
    });
  });

  it('resets only malformed shortcut data while preserving valid profile and tour fields', async () => {
    const db = makeDatabase();
    await db.settings.put({ key: 'app', value: {
      onboardingComplete: true,
      localProfile: { displayName: 'Existing planner', displayUnit: 'imperial', shortcuts: { version: 1, overrides: { 'tool.wall': ['Mod+L'] } } },
      tours: { homeCompleted: true, editorCompleted: false },
    } as never });
    expect(await getAppSettings(db)).toEqual({
      onboardingComplete: true,
      localProfile: { displayName: 'Existing planner', displayUnit: 'imperial', shortcuts: DEFAULT_SHORTCUT_SETTINGS, proMode: false, locale: 'en' },
      tours: { homeCompleted: true, editorCompleted: false },
    });
  });

  it('strictly rejects malformed shortcut writes without changing the stored row', async () => {
    const db = makeDatabase();
    const valid = { onboardingComplete: true, localProfile: { displayName: null, displayUnit: 'metric' as const, shortcuts: { version: 1 as const, overrides: { 'tool.wall': ['B'] } }, proMode: false, locale: 'en' as const }, tours: { homeCompleted: false, editorCompleted: false } };
    await saveAppSettings(db, valid);
    const before = await db.settings.get('app');
    await expect(saveAppSettings(db, { ...valid, localProfile: { ...valid.localProfile, shortcuts: { version: 1, overrides: { unknown: ['X'] } } } } as never)).rejects.toThrow('Unknown command ID');
    expect(await db.settings.get('app')).toEqual(before);
  });

  it('keeps the existing Dexie schema at version 1', () => {
    const db = makeDatabase();
    expect(db.verno).toBe(1);
  });

  it('rejects corrupt project-scoped asset row metadata', async () => {
    const db = makeDatabase(); const project = await createProject(db, 'Corrupt asset'); const id = createId();
    const blob = new Blob(['x'], { type: 'image/png' });
    await db.assets.put({ id, projectId: project.id, metadata: { id, fileName: 'x.png', mimeType: 'image/png', byteSize: 2, createdAt: new Date().toISOString() }, blob });
    await expect(getAssetForProject(db, project.id, id)).rejects.toThrow('metadata is invalid');
  });

  it('persists proMode in the local profile and defaults it to false', async () => {
    const db = makeDatabase();
    expect((await getAppSettings(db)).localProfile.proMode).toBe(false);

    await saveAppSettings(db, { onboardingComplete: true, localProfile: { displayName: null, displayUnit: 'metric', shortcuts: { version: 1, overrides: {} }, proMode: true, locale: 'en' }, tours: { homeCompleted: false, editorCompleted: false } });
    expect((await getAppSettings(db)).localProfile.proMode).toBe(true);

    await saveAppSettings(db, { onboardingComplete: true, localProfile: { displayName: null, displayUnit: 'metric', shortcuts: { version: 1, overrides: {} }, proMode: false, locale: 'en' }, tours: { homeCompleted: false, editorCompleted: false } });
    expect((await getAppSettings(db)).localProfile.proMode).toBe(false);
  });

  it('defaults proMode to false for settings saved before proMode existed', async () => {
    const db = makeDatabase();
    await db.settings.put({ key: 'app', value: { onboardingComplete: true, localProfile: { displayName: 'Legacy', displayUnit: 'metric' }, tours: { homeCompleted: false, editorCompleted: false } } as never });
    expect((await getAppSettings(db)).localProfile.proMode).toBe(false);
  });
});
