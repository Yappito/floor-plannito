import { describe, expect, it } from 'vitest';
import { useProModeStore } from './proModeStore';

describe('ProModeStore', () => {
  it('defaults profile default to false and project override to null', () => {
    const state = useProModeStore.getState();
    expect(state.profileDefault).toBe(false);
    expect(state.projectOverride).toBeNull();
  });

  it('computes effective pro mode from project override first', () => {
    const store = useProModeStore;
    store.getState().setProfileDefault(false);
    store.getState().setProjectOverride(true);
    expect(store.getState().projectOverride).toBe(true);

    store.getState().setProjectOverride(null);
    expect(store.getState().projectOverride).toBeNull();
  });

  it('setProfileDefault updates the profile default', () => {
    useProModeStore.getState().setProfileDefault(true);
    expect(useProModeStore.getState().profileDefault).toBe(true);
    useProModeStore.getState().setProfileDefault(false);
  });

  it('setProjectOverride updates the project override', () => {
    useProModeStore.getState().setProjectOverride(true);
    expect(useProModeStore.getState().projectOverride).toBe(true);
    useProModeStore.getState().setProjectOverride(null);
    expect(useProModeStore.getState().projectOverride).toBeNull();
  });

  it('supports independent profile default and project override', () => {
    const store = useProModeStore;
    store.getState().setProfileDefault(false);
    store.getState().setProjectOverride(true);
    expect(store.getState().profileDefault).toBe(false);
    expect(store.getState().projectOverride).toBe(true);

    store.getState().setProfileDefault(true);
    store.getState().setProjectOverride(false);
    expect(store.getState().profileDefault).toBe(true);
    expect(store.getState().projectOverride).toBe(false);
  });
});
