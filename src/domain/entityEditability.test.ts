import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from './defaults';
import { areEntitiesEditable, entityLayerId, isEntityEditable } from './entityEditability';

describe('entity editability', () => {
  it('resolves entity layers and rejects locked or mixed selections', () => {
    const document = createDefaultProject();
    const unlockedLayer = document.layers[0];
    const lockedLayer = { ...unlockedLayer, id: createId(), levelId: createId(), name: 'Locked', locked: true };
    document.layers.push(lockedLayer);
    const unlockedLabel = { id: createId(), layerId: unlockedLayer.id, text: 'open', position: { x: 0, y: 0 }, rotation: 0, fontSize: .2 };
    const lockedLabel = { ...unlockedLabel, id: createId(), layerId: lockedLayer.id, text: 'locked' };
    document.labels.push(unlockedLabel, lockedLabel);

    expect(entityLayerId(document, lockedLabel.id)).toBe(lockedLayer.id);
    expect(isEntityEditable(document, unlockedLabel.id)).toBe(true);
    expect(isEntityEditable(document, lockedLabel.id)).toBe(false);
    expect(areEntitiesEditable(document, [unlockedLabel.id, lockedLabel.id])).toBe(false);
  });

  it('resolves room layer and editability', () => {
    const document = createDefaultProject();
    const unlockedLayer = document.layers[0];
    const lockedLayer = { ...unlockedLayer, id: createId(), levelId: createId(), name: 'Locked', locked: true };
    document.layers.push(lockedLayer);
    const unlockedRoom = { id: createId(), layerId: unlockedLayer.id, name: 'Room', wallIds: [], labelPosition: { x: 0, y: 0 }, fill: null, materialTag: null, ceilingHeight: null, hatchPattern: 'none' as const, hatchScale: 1, hatchColor: null };
    const lockedRoom = { ...unlockedRoom, id: createId(), layerId: lockedLayer.id, name: 'Locked Room' };
    document.rooms.push(unlockedRoom, lockedRoom);

    expect(entityLayerId(document, unlockedRoom.id)).toBe(unlockedLayer.id);
    expect(entityLayerId(document, lockedRoom.id)).toBe(lockedLayer.id);
    expect(isEntityEditable(document, unlockedRoom.id)).toBe(true);
    expect(isEntityEditable(document, lockedRoom.id)).toBe(false);
    expect(areEntitiesEditable(document, [unlockedRoom.id, lockedRoom.id])).toBe(false);
  });

  it('resolves placed zone geometry while metadata-only zones remain project-global', () => {
    const document = createDefaultProject();
    document.layers[0].locked = true;
    const placedId = createId();
    const metadataId = createId();
    document.zones.push(
      { id: placedId, name: 'Placed', color: '#335577', geometry: { layerId: document.layers[0].id, vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }] } },
      { id: metadataId, name: 'Metadata', color: '#775533', geometry: null },
    );

    expect(entityLayerId(document, placedId)).toBe(document.layers[0].id);
    expect(isEntityEditable(document, placedId)).toBe(false);
    expect(entityLayerId(document, metadataId)).toBeNull();
  });
});
