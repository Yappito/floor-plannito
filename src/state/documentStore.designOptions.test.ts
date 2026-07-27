import { describe, expect, it } from 'vitest';
import { createDefaultProject, createId } from '../domain/defaults';
import type { DesignOptionSet } from '../domain/model';
import { createDocumentStore } from './documentStore';

function optionSetFixture(): { store: ReturnType<typeof createDocumentStore>; setId: string; opt1Id: string; opt2Id: string } {
  const document = createDefaultProject('Design option editing test');
  const setId = createId();
  const opt1Id = createId();
  const opt2Id = createId();
  const set: DesignOptionSet = {
    id: setId,
    name: 'Kitchen layout',
    options: [
      { id: opt1Id, name: 'Option A', isActive: true },
      { id: opt2Id, name: 'Option B', isActive: false },
    ],
  };
  document.designOptionSets.push(set);
  return { store: createDocumentStore(document), setId, opt1Id, opt2Id };
}

describe('updateDesignOptionSet', () => {
  it('renames a design option set', () => {
    const { store, setId } = optionSetFixture();
    store.getState().updateDesignOptionSet(setId, { name: 'Renamed set' });
    const set = store.getState().document.designOptionSets.find((s) => s.id === setId)!;
    expect(set.name).toBe('Renamed set');
    expect(store.getState().undoStack.at(-1)?.name).toBe('Update design option set');
  });

  it('renames an option within a set', () => {
    const { store, setId, opt1Id } = optionSetFixture();
    const set = store.getState().document.designOptionSets.find((s) => s.id === setId)!;
    store.getState().updateDesignOptionSet(setId, {
      options: set.options.map((o) => o.id === opt1Id ? { ...o, name: 'Galaxy kitchen' } : o),
    });
    const updated = store.getState().document.designOptionSets.find((s) => s.id === setId)!;
    expect(updated.options.find((o) => o.id === opt1Id)!.name).toBe('Galaxy kitchen');
  });

  it('adds an option to a set', () => {
    const { store, setId } = optionSetFixture();
    const set = store.getState().document.designOptionSets.find((s) => s.id === setId)!;
    store.getState().updateDesignOptionSet(setId, {
      options: [...set.options, { id: createId(), name: 'Option C', isActive: false }],
    });
    const updated = store.getState().document.designOptionSets.find((s) => s.id === setId)!;
    expect(updated.options).toHaveLength(3);
  });

  it('removes an option and reassigns active when the active option is removed', () => {
    const { store, setId, opt1Id } = optionSetFixture();
    const set = store.getState().document.designOptionSets.find((s) => s.id === setId)!;
    // opt1Id is active; removing it should make the first remaining option active.
    const remaining = set.options.filter((o) => o.id !== opt1Id);
    store.getState().updateDesignOptionSet(setId, {
      options: remaining.map((o, i) => ({ ...o, isActive: i === 0 })),
    });
    const updated = store.getState().document.designOptionSets.find((s) => s.id === setId)!;
    expect(updated.options).toHaveLength(1);
    expect(updated.options[0].isActive).toBe(true);
  });

  it('throws when the set is not found', () => {
    const { store } = optionSetFixture();
    expect(() => store.getState().updateDesignOptionSet('nonexistent', { name: 'x' })).toThrow('Design option set not found');
  });

  it('supports undo/redo', () => {
    const { store, setId } = optionSetFixture();
    store.getState().updateDesignOptionSet(setId, { name: 'After rename' });
    expect(store.getState().document.designOptionSets.find((s) => s.id === setId)!.name).toBe('After rename');
    store.getState().undo();
    expect(store.getState().document.designOptionSets.find((s) => s.id === setId)!.name).toBe('Kitchen layout');
    store.getState().redo();
    expect(store.getState().document.designOptionSets.find((s) => s.id === setId)!.name).toBe('After rename');
  });
});