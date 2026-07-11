import type { PlanItem } from './model';

export interface CatalogItem {
  id: string;
  name: string;
  category: PlanItem['category'];
  primitive: 'box' | 'cylinder' | 'l-shape' | 'stairs';
  width: number;
  depth: number;
  height: number;
}

export const ORIGINAL_CATALOG: readonly CatalogItem[] = [
  { id: 'desk-writing', name: 'Writing desk', category: 'desk', primitive: 'box', width: 1.2, depth: 0.6, height: 0.75 },
  { id: 'chair-dining', name: 'Dining chair', category: 'chair', primitive: 'box', width: 0.48, depth: 0.52, height: 0.9 },
  { id: 'table-dining-4', name: 'Four-seat table', category: 'table', primitive: 'box', width: 1.4, depth: 0.85, height: 0.75 },
  { id: 'sofa-3-seat', name: 'Three-seat sofa', category: 'sofa', primitive: 'box', width: 2.1, depth: 0.9, height: 0.82 },
  { id: 'bed-double', name: 'Double bed', category: 'bed', primitive: 'box', width: 1.4, depth: 2, height: 0.55 },
  { id: 'wardrobe-double', name: 'Double wardrobe', category: 'storage', primitive: 'box', width: 1.2, depth: 0.6, height: 2.1 },
  { id: 'shelf-tall', name: 'Tall shelves', category: 'shelf', primitive: 'box', width: 0.9, depth: 0.3, height: 1.9 },
  { id: 'counter-base', name: 'Kitchen base counter', category: 'kitchen', primitive: 'box', width: 1.2, depth: 0.62, height: 0.9 },
  { id: 'appliance-fridge', name: 'Fridge', category: 'appliance', primitive: 'box', width: 0.7, depth: 0.7, height: 1.85 },
  { id: 'bath-tub', name: 'Bath tub', category: 'bath', primitive: 'box', width: 0.75, depth: 1.7, height: 0.58 },
  { id: 'bath-basin', name: 'Wash basin', category: 'bath', primitive: 'cylinder', width: 0.6, depth: 0.48, height: 0.85 },
  { id: 'plant-floor', name: 'Floor plant', category: 'plant', primitive: 'cylinder', width: 0.55, depth: 0.55, height: 1.2 },
  { id: 'stairs-straight', name: 'Straight stairs', category: 'stairs', primitive: 'stairs', width: 0.9, depth: 3.2, height: 2.7 },
  { id: 'desk-corner', name: 'Corner desk', category: 'desk', primitive: 'l-shape', width: 1.5, depth: 1.2, height: 0.75 },
  { id: 'chair-office', name: 'Office chair', category: 'chair', primitive: 'cylinder', width: 0.62, depth: 0.62, height: 1.05 },
  { id: 'table-side', name: 'Side table', category: 'table', primitive: 'box', width: 0.5, depth: 0.5, height: 0.5 },
  { id: 'bed-single', name: 'Single bed', category: 'bed', primitive: 'box', width: 0.9, depth: 2, height: 0.52 },
  { id: 'kitchen-cooker', name: 'Cooker', category: 'appliance', primitive: 'box', width: 0.6, depth: 0.62, height: 0.9 },
  { id: 'bath-toilet', name: 'Toilet', category: 'bath', primitive: 'cylinder', width: 0.42, depth: 0.7, height: 0.78 },
  { id: 'bath-shower', name: 'Shower', category: 'bath', primitive: 'box', width: 0.9, depth: 0.9, height: 2.1 },
] as const;
