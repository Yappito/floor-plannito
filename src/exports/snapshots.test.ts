import { describe, it, expect } from 'vitest';
import { createDefaultProject } from '../domain/defaults';
import { createId } from '../domain/defaults';
import { createSnapshot, compareSnapshots, entityCountDiff, normalizeSnapshotJson, MAX_SNAPSHOT_PAYLOAD_BYTES } from './snapshots';

describe('createSnapshot', () => {
  it('creates a snapshot with the given name', () => {
    const doc = createDefaultProject('Test', 'metric');
    const snapshot = createSnapshot(doc, 'Milestone 1');
    expect(snapshot.name).toBe('Milestone 1');
    expect(snapshot.id).toBeTruthy();
    expect(snapshot.createdAt).toBeTruthy();
    expect(JSON.parse(snapshot.documentJson).metadata.name).toBe('Test');
  });

  it('deep clones the document as JSON string', () => {
    const doc = createDefaultProject('Test', 'metric');
    const snapshot = createSnapshot(doc, 'Before changes');
    doc.metadata.name = 'Changed';
    expect(JSON.parse(snapshot.documentJson).metadata.name).toBe('Test');
  });

  it('excludes the snapshot collection from the payload', () => {
    const doc = createDefaultProject('Test', 'metric') as Record<string, unknown>;
    doc.snapshots = [{ id: 'nested', name: 'Nested', createdAt: '2026-01-01', description: '', documentJson: '{}' }];
    const snapshot = createSnapshot(doc as never, 'Test snapshot');
    const parsed = JSON.parse(snapshot.documentJson);
    expect(parsed.snapshots).toBeUndefined();
  });

  it('rejects oversized payloads', () => {
    const doc = createDefaultProject('Test', 'metric');
    // Add enough data to exceed the limit
    const bigStr = 'x'.repeat(MAX_SNAPSHOT_PAYLOAD_BYTES + 1);
    doc.metadata.description = bigStr;
    expect(() => createSnapshot(doc, 'Oversized')).toThrow('exceeds');
  });
});

describe('normalizeSnapshotJson', () => {
  it('strips embedded snapshots from legacy payloads', () => {
    const doc = createDefaultProject('Test', 'metric');
    const withSnapshots = { ...doc, snapshots: [{ id: 's1', name: 'Legacy', createdAt: '', description: '', documentJson: '{}' }] };
    const json = JSON.stringify(withSnapshots);
    const normalized = normalizeSnapshotJson(json);
    const parsed = JSON.parse(normalized);
    expect(parsed.snapshots).toBeUndefined();
    expect(parsed.metadata.name).toBe('Test');
  });

  it('returns original JSON when no snapshots are embedded', () => {
    const doc = createDefaultProject('Test', 'metric');
    const json = JSON.stringify(doc);
    expect(normalizeSnapshotJson(json)).toBe(json);
  });

  it('handles invalid JSON gracefully', () => {
    expect(normalizeSnapshotJson('not json')).toBe('not json');
  });
});

describe('compareSnapshots', () => {
  it('reports no changes for identical snapshots', () => {
    const doc = createDefaultProject('Test', 'metric');
    const a = createSnapshot(doc, 'A');
    const b = createSnapshot(doc, 'B');
    const diff = compareSnapshots(a, b);
    expect(diff.totalAdded).toBe(0);
    expect(diff.totalRemoved).toBe(0);
  });

  it('reports added entities', () => {
    const doc = createDefaultProject('Test', 'metric');
    const a = createSnapshot(doc, 'A');
    const layerId = doc.layers[0].id;
    const startId = createId();
    const endId = createId();
    doc.walls.push({
      id: createId(), layerId, startVertexId: startId, endVertexId: endId,
      thickness: 0.2, height: 3,
    });
    doc.vertices.push(
      { id: startId, layerId, x: 0, y: 0 },
      { id: endId, layerId, x: 5, y: 0 },
    );
    const b = createSnapshot(doc, 'B');
    const diff = compareSnapshots(a, b);
    expect(diff.totalAdded).toBeGreaterThan(0);
  });

  it('counts zones in the explicit snapshot entity list', () => {
    const doc = createDefaultProject('Test', 'metric');
    const before = createSnapshot(doc, 'Before');
    doc.zones.push({
      id: createId(), name: 'Added zone', color: '#335577',
      geometry: { layerId: doc.layers[0].id, vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }] },
    });
    const after = createSnapshot(doc, 'After');

    expect(compareSnapshots(before, after)).toMatchObject({
      totalAdded: 1,
      added: [{ entityType: 'zones', count: 1 }],
    });
  });
});

describe('entityCountDiff', () => {
  it('returns text diff', () => {
    const doc = createDefaultProject('Test', 'metric');
    const a = createSnapshot(doc, 'Before');
    const b = createSnapshot(doc, 'After');
    const text = entityCountDiff(a, b);
    expect(text).toContain('Before vs After');
  });
});
