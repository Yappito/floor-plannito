import { create } from 'zustand';

interface ProModeState {
  profileDefault: boolean;
  projectOverride: boolean | null;
  setProfileDefault: (value: boolean) => void;
  setProjectOverride: (value: boolean | null) => void;
}

export const useProModeStore = create<ProModeState>((set) => ({
  profileDefault: false,
  projectOverride: null,
  setProfileDefault: (profileDefault) => set({ profileDefault }),
  setProjectOverride: (projectOverride) => set({ projectOverride }),
}));

/**
 * Returns the effective pro mode for the current editing context:
 * project override if explicitly set, otherwise the profile default.
 */
export function useEffectiveProMode(): boolean {
  const profileDefault = useProModeStore((s) => s.profileDefault);
  const projectOverride = useProModeStore((s) => s.projectOverride);
  return projectOverride ?? profileDefault;
}
