import { describe, it, expect } from 'vitest';
import { createDefaultProject } from '../domain/defaults';
import { createId } from '../domain/defaults';
import { createSnapshot, compareSnapshots, entityCountDiff } from './snapshots';
import type { ProjectDocument } from '../domain/model';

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
    doc.walls.push({
      id: createId(), layerId, startVertexId: createId(), endVertexId: createId(),
      thickness: 0.2, height: 3,
    });
    doc.vertices.push(
      { id: createId(), layerId, x: 0, y: 0 },
      { id: createId(), layerId, x: 5, y: 0 },
    );
    const b = createSnapshot(doc, 'B');
    const diff = compareSnapshots(a, b);
    expect(diff.totalAdded).toBeGreaterThan(0);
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
