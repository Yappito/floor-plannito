import { afterEach, describe, expect, it } from 'vitest';
import { createId } from '../domain/defaults';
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

  it('stores a truthful local profile and onboarding preference', async () => {
    const db = makeDatabase();
    expect((await getAppSettings(db)).onboardingComplete).toBe(false);
    await saveAppSettings(db, { onboardingComplete: true, localProfile: { displayName: 'Ari', displayUnit: 'imperial' }, tours: { homeCompleted: true, editorCompleted: false } });
    expect(await getAppSettings(db)).toEqual({ onboardingComplete: true, localProfile: { displayName: 'Ari', displayUnit: 'imperial' }, tours: { homeCompleted: true, editorCompleted: false } });
    await db.settings.put({ key: 'app', value: { onboardingComplete: 'yes' } as never });
    expect(await getAppSettings(db)).toEqual({ onboardingComplete: false, localProfile: { displayName: null, displayUnit: 'metric' }, tours: { homeCompleted: false, editorCompleted: false } });
  });

  it('adds tour defaults to settings saved before tours without resetting onboarding or profile', async () => {
    const db = makeDatabase();
    await db.settings.put({ key: 'app', value: { onboardingComplete: true, localProfile: { displayName: 'Existing planner', displayUnit: 'imperial' } } as never });
    expect(await getAppSettings(db)).toEqual({
      onboardingComplete: true,
      localProfile: { displayName: 'Existing planner', displayUnit: 'imperial' },
      tours: { homeCompleted: false, editorCompleted: false },
    });
  });

  it('rejects corrupt project-scoped asset row metadata', async () => {
    const db = makeDatabase(); const project = await createProject(db, 'Corrupt asset'); const id = createId();
    const blob = new Blob(['x'], { type: 'image/png' });
    await db.assets.put({ id, projectId: project.id, metadata: { id, fileName: 'x.png', mimeType: 'image/png', byteSize: 2, createdAt: new Date().toISOString() }, blob });
    await expect(getAssetForProject(db, project.id, id)).rejects.toThrow('metadata is invalid');
  });
});
