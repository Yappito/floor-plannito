import { describe, it, expect } from 'vitest';
import { createDefaultProject } from '../domain/defaults';
import { createId } from '../domain/defaults';
import { filterDocumentByActiveOptions, optionsForCompare } from './designOptions';
import type { ProjectDocument } from '../domain/model';

function makeTestDoc(): ProjectDocument {
  const doc = createDefaultProject('Test', 'metric');
  const layerId = doc.layers[0].id;
  const wallId = createId();
  return {
    ...doc,
    walls: [{ id: wallId, layerId, startVertexId: createId(), endVertexId: createId(), thickness: 0.2, height: 3 }],
    designOptionSets: [
      {
        id: 'set-1',
        name: 'Kitchen Layout',
        options: [
          { id: 'opt-a', name: 'Layout A', isActive: true },
          { id: 'opt-b', name: 'Layout B', isActive: false },
        ],
      },
      {
        id: 'set-2',
        name: 'Finishes',
        options: [
          { id: 'opt-1', name: 'Standard', isActive: false },
          { id: 'opt-2', name: 'Premium', isActive: false },
        ],
      },
    ],
    designOptionEntities: [
      { entityId: wallId, optionSetId: 'set-1', optionId: 'opt-a' },
    ],
  };
}

describe('filterDocumentByActiveOptions', () => {
  it('keeps entities assigned to active option', () => {
    const doc = makeTestDoc();
    const filtered = filterDocumentByActiveOptions(doc);
    expect(filtered.walls).toHaveLength(1);
  });

  it('excludes entities assigned to non-active option', () => {
    const doc = makeTestDoc();
    doc.designOptionSets[0].options[0].isActive = false;
    doc.designOptionSets[0].options[1].isActive = true;
    const filtered = filterDocumentByActiveOptions(doc);
    expect(filtered.walls).toHaveLength(0);
  });

  it('returns unchanged document when no option sets exist', () => {
    const doc = createDefaultProject('Test', 'metric');
    const filtered = filterDocumentByActiveOptions(doc);
    expect(filtered.walls).toEqual(doc.walls);
  });

  it('returns unchanged document when no entities are assigned', () => {
    const doc = makeTestDoc();
    doc.designOptionEntities = [];
    const filtered = filterDocumentByActiveOptions(doc);
    expect(filtered.walls).toHaveLength(1);
  });

  it('returns unchanged document when no active option in set', () => {
    const doc = makeTestDoc();
    doc.designOptionSets[0].options[0].isActive = false;
    doc.designOptionSets[0].options[1].isActive = false;
    const filtered = filterDocumentByActiveOptions(doc);
    expect(filtered.walls).toHaveLength(1);
  });

  it('filters geometric zones through the explicit entity collection list', () => {
    const doc = makeTestDoc();
    const zoneId = createId();
    doc.zones.push({
      id: zoneId, name: 'Option zone', color: '#335577',
      geometry: { layerId: doc.layers[0].id, vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }] },
    });
    doc.designOptionEntities.push({ entityId: zoneId, optionSetId: 'set-1', optionId: 'opt-a' });

    expect(filterDocumentByActiveOptions(doc).zones).toHaveLength(1);
    doc.designOptionSets[0].options[0].isActive = false;
    doc.designOptionSets[0].options[1].isActive = true;
    expect(filterDocumentByActiveOptions(doc).zones).toHaveLength(0);
  });
});

describe('optionsForCompare', () => {
  it('returns two filtered documents for side-by-side', () => {
    const doc = makeTestDoc();
    const result = optionsForCompare(doc, 'set-1', 'opt-a', 'opt-b');
    expect(result.docA.walls).toHaveLength(1);
    expect(result.docB.walls).toHaveLength(0);
  });

  it('handles case where both options have entities', () => {
    const doc = makeTestDoc();
    const wallId2 = createId();
    doc.walls.push({ id: wallId2, layerId: doc.layers[0].id, startVertexId: createId(), endVertexId: createId(), thickness: 0.2, height: 3 });
    doc.designOptionEntities.push({ entityId: wallId2, optionSetId: 'set-1', optionId: 'opt-b' });
    const result = optionsForCompare(doc, 'set-1', 'opt-a', 'opt-b');
    expect(result.docA.walls).toHaveLength(1);
    expect(result.docB.walls).toHaveLength(1);
  });

  it('preserves the matching geometric zone in option comparisons', () => {
    const doc = makeTestDoc();
    const zoneId = createId();
    doc.zones.push({ id: zoneId, name: 'Option zone', color: '#335577', geometry: { layerId: doc.layers[0].id, vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }] } });
    doc.designOptionEntities.push({ entityId: zoneId, optionSetId: 'set-1', optionId: 'opt-a' });

    const result = optionsForCompare(doc, 'set-1', 'opt-a', 'opt-b');

    expect(result.docA.zones).toHaveLength(1);
    expect(result.docB.zones).toHaveLength(0);
  });
});
