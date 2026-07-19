import { create } from 'zustand';

export type RenderTheme = 'light' | 'dark' | 'blueprint' | 'sketch';

interface ThemeState {
  theme: RenderTheme;
  setTheme: (theme: RenderTheme) => void;
}

export const useThemeStore = create<ThemeState>((set) => ({
  theme: 'light',
  setTheme: (theme) => set({ theme }),
}));
