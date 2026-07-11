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
});
