import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from './defaults';
import { migrateProjectDocument } from './migrations';
import { CURRENT_PROJECT_SCHEMA_VERSION, PROJECT_COLLECTION_LIMITS, validateProjectDocumentV1 } from './model';

function legacyProject(): Record<string, unknown> {
  const document = structuredClone(createDefaultProject()) as unknown as Record<string, unknown>;
  document.schemaVersion = 1;
  return document;
}

describe('project document migrations', () => {
  it('migrates V1 doors and normalizes parsed values without mutating or changing unrelated values', () => {
    const source = legacyProject();
    const layerId = (source.layers as { id: string }[])[0].id;
    const startVertexId = createId(); const endVertexId = createId(); const wallId = createId();
    (source.metadata as Record<string, unknown>).name = ' Preserve spacing ';
    (source.metadata as Record<string, unknown>).description = 'Preserve this';
    (source.assets as unknown[]).push({ id: createId(), fileName: ' background.png ', mimeType: 'image/png', byteSize: 10, createdAt: (source.metadata as Record<string, unknown>).createdAt });
    (source.vertices as unknown[]).push({ id: startVertexId, layerId, x: 0, y: 0 }, { id: endVertexId, layerId, x: 5, y: 0 });
    (source.walls as unknown[]).push({ id: wallId, layerId, startVertexId, endVertexId, thickness: .2, height: 2.7 });
    (source.openings as unknown[]).push(
      { id: createId(), layerId, wallId, kind: 'door', offset: 1, width: .9, sillHeight: 0, height: 2.1 },
      { id: createId(), layerId, wallId, kind: 'window', offset: 3, width: 1, sillHeight: 1, height: 1 },
    );
    validateProjectDocumentV1(source);
    const before = structuredClone(source);

    const migrated = migrateProjectDocument(source);

    expect(source).toEqual(before);
    const expected = structuredClone(before);
    expected.schemaVersion = CURRENT_PROJECT_SCHEMA_VERSION;
    (expected.metadata as Record<string, unknown>).name = 'Preserve spacing';
    (expected.assets as Record<string, unknown>[])[0].fileName = 'background.png';
    expected.openings = (expected.openings as Record<string, unknown>[]).map((opening) => opening.kind === 'door'
      ? { ...opening, hingeSide: 'start', swingSide: 'positive', subtype: 'hinged' }
      : { ...opening, subtype: 'fixed' });
    expect(migrated).toEqual(expected);
    expect(migrateProjectDocument(migrated)).toEqual(migrated);
  });

  it('returns normalized parsed V2 values without mutation and is value-idempotent', () => {
    const source = createDefaultProject(' Current ');
    source.assets.push({ id: createId(), fileName: ' plan.webp ', mimeType: 'image/webp', byteSize: 0, createdAt: source.metadata.createdAt });
    const before = structuredClone(source);

    const migrated = migrateProjectDocument(source);

    expect(source).toEqual(before);
    expect(migrated.metadata.name).toBe('Current');
    expect(migrated.assets[0].fileName).toBe('plan.webp');
    expect({ ...migrated, metadata: { ...migrated.metadata, name: before.metadata.name }, assets: before.assets }).toEqual(before);
    expect(migrateProjectDocument(migrated)).toEqual(migrated);
  });

  it.each([
    ['missing', undefined],
    ['string', '1'],
    ['fractional', 1.5],
    ['zero', 0],
    ['future', 3],
  ])('rejects a %s schema version', (_label, schemaVersion) => {
    const source = legacyProject();
    if (schemaVersion === undefined) delete source.schemaVersion;
    else source.schemaVersion = schemaVersion;
    expect(() => migrateProjectDocument(source)).toThrow(/schema/i);
  });

  it('rejects malformed recognized versions without repair', () => {
    const legacy = legacyProject(); legacy.unexpected = true;
    expect(() => migrateProjectDocument(legacy)).toThrow();
    const current = createDefaultProject() as unknown as Record<string, unknown>; current.unexpected = true;
    expect(() => migrateProjectDocument(current)).toThrow();
  });

  it('runs collection bounds preflight before parsing V1 elements', () => {
    const source = legacyProject();
    source.vertices = new Proxy(new Array(PROJECT_COLLECTION_LIMITS.vertices + 1), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) throw new Error('element accessed');
        return Reflect.get(target, property, receiver);
      },
    });
    expect(() => migrateProjectDocument(source)).toThrow(/vertices limit/);
  });
});
