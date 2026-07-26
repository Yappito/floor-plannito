import { create } from 'zustand';

interface WorkspaceState {
  activeLayerId: string | null;
  selectedIds: string[];
  tool: 'select' | 'wall' | 'rectangle-room' | 'door' | 'window' | 'item' | 'column' | 'beam' | 'railing' | 'stair' | 'slab' | 'slab-opening' | 'zone' | 'roof' | 'site-pad' | 'wiring' | 'dimension' | 'label' | 'measure' | 'calibrate' | 'split' | 'guide-line' | 'guide-point' | 'offset' | 'trim' | 'extend' | 'fillet' | 'chamfer' | 'array' | 'leader' | 'north-arrow' | 'scale-bar' | 'section-mark' | 'elevation-marker' | 'revision-cloud';
  setActiveLayer: (id: string) => void;
  select: (ids: string[]) => void;
  setTool: (tool: WorkspaceState['tool']) => void;
  reset: () => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  activeLayerId: null,
  selectedIds: [],
  tool: 'select',
  setActiveLayer: (activeLayerId) => set({ activeLayerId, selectedIds: [] }),
  select: (selectedIds) => set({ selectedIds }),
  setTool: (tool) => set({ tool }),
  reset: () => set({ activeLayerId: null, selectedIds: [], tool: 'select' }),
}));
