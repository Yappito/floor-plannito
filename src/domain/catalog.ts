import type { PlanItem } from './model';

export interface CatalogItem {
  id: string;
  name: string;
  category: PlanItem['category'];
  primitive: 'box' | 'cylinder' | 'l-shape' | 'stairs' | 'rect' | 'circle';
  width: number;
  depth: number;
  height: number;
}

export const ORIGINAL_CATALOG: readonly CatalogItem[] = [
  // ── desk ──
  { id: 'desk-writing', name: 'Writing desk', category: 'desk', primitive: 'box', width: 1.2, depth: 0.6, height: 0.75 },
  { id: 'desk-corner', name: 'Corner desk', category: 'desk', primitive: 'l-shape', width: 1.5, depth: 1.2, height: 0.75 },
  { id: 'desk-standing', name: 'Standing desk', category: 'desk', primitive: 'box', width: 1.4, depth: 0.7, height: 1.1 },
  { id: 'desk-executive', name: 'Executive desk', category: 'desk', primitive: 'box', width: 1.8, depth: 0.85, height: 0.75 },
  { id: 'desk-computer', name: 'Computer desk', category: 'desk', primitive: 'box', width: 1.2, depth: 0.55, height: 0.72 },
  { id: 'desk-wall-mounted', name: 'Wall-mounted desk', category: 'desk', primitive: 'box', width: 1.0, depth: 0.4, height: 0.75 },

  // ── chair ──
  { id: 'chair-dining', name: 'Dining chair', category: 'chair', primitive: 'box', width: 0.48, depth: 0.52, height: 0.9 },
  { id: 'chair-office', name: 'Office chair', category: 'chair', primitive: 'cylinder', width: 0.62, depth: 0.62, height: 1.05 },
  { id: 'chair-armchair', name: 'Armchair', category: 'chair', primitive: 'box', width: 0.75, depth: 0.8, height: 0.85 },
  { id: 'chair-rocking', name: 'Rocking chair', category: 'chair', primitive: 'box', width: 0.7, depth: 0.9, height: 1.0 },
  { id: 'chair-stool', name: 'Stool', category: 'chair', primitive: 'cylinder', width: 0.38, depth: 0.38, height: 0.65 },
  { id: 'chair-bar', name: 'Bar stool', category: 'chair', primitive: 'cylinder', width: 0.4, depth: 0.4, height: 0.78 },
  { id: 'chair-folding', name: 'Folding chair', category: 'chair', primitive: 'box', width: 0.45, depth: 0.5, height: 0.85 },
  { id: 'chair-lounge', name: 'Lounge chair', category: 'chair', primitive: 'box', width: 0.8, depth: 0.85, height: 0.7 },
  { id: 'chair-recliner', name: 'Recliner', category: 'chair', primitive: 'box', width: 0.85, depth: 0.9, height: 1.0 },
  { id: 'chair-bench', name: 'Bench', category: 'chair', primitive: 'box', width: 1.2, depth: 0.4, height: 0.45 },

  // ── table ──
  { id: 'table-dining-4', name: 'Four-seat table', category: 'table', primitive: 'box', width: 1.4, depth: 0.85, height: 0.75 },
  { id: 'table-side', name: 'Side table', category: 'table', primitive: 'box', width: 0.5, depth: 0.5, height: 0.5 },
  { id: 'table-dining-6', name: 'Six-seat table', category: 'table', primitive: 'box', width: 1.8, depth: 0.9, height: 0.75 },
  { id: 'table-dining-8', name: 'Eight-seat table', category: 'table', primitive: 'box', width: 2.2, depth: 1.0, height: 0.75 },
  { id: 'table-round-4', name: 'Round four-seat table', category: 'table', primitive: 'circle', width: 1.0, depth: 1.0, height: 0.75 },
  { id: 'table-round-6', name: 'Round six-seat table', category: 'table', primitive: 'circle', width: 1.35, depth: 1.35, height: 0.75 },
  { id: 'table-coffee', name: 'Coffee table', category: 'table', primitive: 'box', width: 1.0, depth: 0.55, height: 0.45 },
  { id: 'table-console', name: 'Console table', category: 'table', primitive: 'box', width: 1.2, depth: 0.35, height: 0.75 },
  { id: 'table-nesting', name: 'Nesting tables', category: 'table', primitive: 'box', width: 0.7, depth: 0.45, height: 0.6 },
  { id: 'table-desk', name: 'Desk table', category: 'table', primitive: 'box', width: 1.3, depth: 0.6, height: 0.73 },

  // ── sofa ──
  { id: 'sofa-3-seat', name: 'Three-seat sofa', category: 'sofa', primitive: 'box', width: 2.1, depth: 0.9, height: 0.82 },
  { id: 'sofa-2-seat', name: 'Two-seat sofa', category: 'sofa', primitive: 'box', width: 1.5, depth: 0.9, height: 0.82 },
  { id: 'sofa-sectional-l', name: 'L-shaped sectional', category: 'sofa', primitive: 'l-shape', width: 2.6, depth: 2.0, height: 0.82 },
  { id: 'sofa-settee', name: 'Settee', category: 'sofa', primitive: 'box', width: 1.3, depth: 0.8, height: 0.8 },
  { id: 'sofa-loveseat', name: 'Loveseat', category: 'sofa', primitive: 'box', width: 1.1, depth: 0.85, height: 0.82 },
  { id: 'sofa-sleeper', name: 'Sleeper sofa', category: 'sofa', primitive: 'box', width: 2.0, depth: 0.95, height: 0.85 },
  { id: 'sofa-chaise', name: 'Chaise lounge', category: 'sofa', primitive: 'box', width: 1.6, depth: 0.75, height: 0.7 },
  { id: 'sofa-ottoman', name: 'Ottoman', category: 'sofa', primitive: 'box', width: 0.6, depth: 0.45, height: 0.4 },

  // ── bed ──
  { id: 'bed-double', name: 'Double bed', category: 'bed', primitive: 'box', width: 1.4, depth: 2, height: 0.55 },
  { id: 'bed-single', name: 'Single bed', category: 'bed', primitive: 'box', width: 0.9, depth: 2, height: 0.52 },
  { id: 'bed-king', name: 'King bed', category: 'bed', primitive: 'box', width: 1.6, depth: 2.0, height: 0.55 },
  { id: 'bed-twin', name: 'Twin bed', category: 'bed', primitive: 'box', width: 1.0, depth: 1.95, height: 0.52 },
  { id: 'bed-bunk', name: 'Bunk bed', category: 'bed', primitive: 'box', width: 1.0, depth: 2.0, height: 1.7 },
  { id: 'bed-futon', name: 'Futon', category: 'bed', primitive: 'box', width: 1.3, depth: 1.9, height: 0.4 },
  { id: 'bed-day', name: 'Day bed', category: 'bed', primitive: 'box', width: 0.9, depth: 2.0, height: 0.45 },
  { id: 'bed-mattress', name: 'Mattress only', category: 'bed', primitive: 'box', width: 1.4, depth: 1.9, height: 0.25 },

  // ── storage ──
  { id: 'wardrobe-double', name: 'Double wardrobe', category: 'storage', primitive: 'box', width: 1.2, depth: 0.6, height: 2.1 },
  { id: 'wardrobe-single', name: 'Single wardrobe', category: 'storage', primitive: 'box', width: 0.6, depth: 0.6, height: 2.1 },
  { id: 'cabinet-tall', name: 'Tall cabinet', category: 'storage', primitive: 'box', width: 0.5, depth: 0.55, height: 1.9 },
  { id: 'chest-drawers', name: 'Chest of drawers', category: 'storage', primitive: 'box', width: 0.8, depth: 0.5, height: 1.2 },
  { id: 'cabinet-sideboard', name: 'Sideboard', category: 'storage', primitive: 'box', width: 1.3, depth: 0.45, height: 0.85 },
  { id: 'trunk', name: 'Storage trunk', category: 'storage', primitive: 'box', width: 1.0, depth: 0.55, height: 0.5 },
  { id: 'cabinet-display', name: 'Display cabinet', category: 'storage', primitive: 'box', width: 0.9, depth: 0.4, height: 1.8 },
  { id: 'cabinet-tv', name: 'TV cabinet', category: 'storage', primitive: 'box', width: 1.5, depth: 0.45, height: 0.55 },

  // ── shelf ──
  { id: 'shelf-tall', name: 'Tall shelves', category: 'shelf', primitive: 'box', width: 0.9, depth: 0.3, height: 1.9 },
  { id: 'shelf-wall', name: 'Wall shelf', category: 'shelf', primitive: 'box', width: 1.2, depth: 0.25, height: 0.25 },
  { id: 'shelf-corner', name: 'Corner shelf', category: 'shelf', primitive: 'l-shape', width: 0.8, depth: 0.8, height: 1.8 },
  { id: 'shelf-floating', name: 'Floating shelf', category: 'shelf', primitive: 'box', width: 1.0, depth: 0.22, height: 0.05 },
  { id: 'shelf-bookcase', name: 'Bookcase', category: 'shelf', primitive: 'box', width: 0.7, depth: 0.28, height: 1.8 },
  { id: 'shelf-media', name: 'Media shelf', category: 'shelf', primitive: 'box', width: 1.0, depth: 0.35, height: 0.6 },

  // ── kitchen ──
  { id: 'counter-base', name: 'Kitchen base counter', category: 'kitchen', primitive: 'box', width: 1.2, depth: 0.62, height: 0.9 },
  { id: 'counter-wall', name: 'Wall cabinet', category: 'kitchen', primitive: 'box', width: 1.0, depth: 0.35, height: 0.7 },
  { id: 'counter-island', name: 'Kitchen island', category: 'kitchen', primitive: 'box', width: 1.8, depth: 1.0, height: 0.9 },
  { id: 'counter-peninsula', name: 'Peninsula unit', category: 'kitchen', primitive: 'box', width: 1.5, depth: 0.62, height: 0.9 },
  { id: 'counter-sink', name: 'Sink base cabinet', category: 'kitchen', primitive: 'box', width: 0.9, depth: 0.62, height: 0.9 },
  { id: 'counter-corner', name: 'Corner cabinet', category: 'kitchen', primitive: 'l-shape', width: 1.0, depth: 1.0, height: 0.9 },
  { id: 'counter-tall', name: 'Tall larder unit', category: 'kitchen', primitive: 'box', width: 0.6, depth: 0.62, height: 2.1 },
  { id: 'counter-breakfast', name: 'Breakfast bar', category: 'kitchen', primitive: 'box', width: 1.5, depth: 0.45, height: 1.05 },

  // ── appliance ──
  { id: 'appliance-fridge', name: 'Fridge', category: 'appliance', primitive: 'box', width: 0.7, depth: 0.7, height: 1.85 },
  { id: 'kitchen-cooker', name: 'Cooker', category: 'appliance', primitive: 'box', width: 0.6, depth: 0.62, height: 0.9 },
  { id: 'appliance-fridge-freezer', name: 'Fridge-freezer', category: 'appliance', primitive: 'box', width: 0.7, depth: 0.7, height: 1.85 },
  { id: 'appliance-dishwasher', name: 'Dishwasher', category: 'appliance', primitive: 'box', width: 0.6, depth: 0.6, height: 0.85 },
  { id: 'appliance-washer', name: 'Washing machine', category: 'appliance', primitive: 'box', width: 0.6, depth: 0.6, height: 0.85 },
  { id: 'appliance-dryer', name: 'Tumble dryer', category: 'appliance', primitive: 'box', width: 0.6, depth: 0.6, height: 0.85 },
  { id: 'appliance-microwave', name: 'Microwave', category: 'appliance', primitive: 'box', width: 0.45, depth: 0.4, height: 0.3 },
  { id: 'appliance-kettle', name: 'Kettle', category: 'appliance', primitive: 'cylinder', width: 0.22, depth: 0.22, height: 0.25 },
  { id: 'appliance-toaster', name: 'Toaster', category: 'appliance', primitive: 'box', width: 0.3, depth: 0.2, height: 0.22 },
  { id: 'appliance-coffee', name: 'Coffee machine', category: 'appliance', primitive: 'box', width: 0.3, depth: 0.35, height: 0.35 },

  // ── bath ──
  { id: 'bath-tub', name: 'Bath tub', category: 'bath', primitive: 'box', width: 0.75, depth: 1.7, height: 0.58 },
  { id: 'bath-basin', name: 'Wash basin', category: 'bath', primitive: 'cylinder', width: 0.6, depth: 0.48, height: 0.85 },
  { id: 'bath-toilet', name: 'Toilet', category: 'bath', primitive: 'cylinder', width: 0.42, depth: 0.7, height: 0.78 },
  { id: 'bath-shower', name: 'Shower', category: 'bath', primitive: 'box', width: 0.9, depth: 0.9, height: 2.1 },
  { id: 'bath-shower-tray', name: 'Shower tray', category: 'bath', primitive: 'box', width: 0.8, depth: 0.8, height: 0.05 },
  { id: 'bath-bidet', name: 'Bidet', category: 'bath', primitive: 'cylinder', width: 0.38, depth: 0.55, height: 0.45 },
  { id: 'bath-vanity', name: 'Vanity unit', category: 'bath', primitive: 'box', width: 0.8, depth: 0.5, height: 0.85 },
  { id: 'bath-towel-rail', name: 'Towel rail', category: 'bath', primitive: 'box', width: 0.6, depth: 0.1, height: 0.9 },
  { id: 'bath-heated-rail', name: 'Heated towel rail', category: 'bath', primitive: 'box', width: 0.5, depth: 0.12, height: 0.9 },

  // ── plant ──
  { id: 'plant-floor', name: 'Floor plant', category: 'plant', primitive: 'cylinder', width: 0.55, depth: 0.55, height: 1.2 },
  { id: 'plant-small', name: 'Small pot plant', category: 'plant', primitive: 'cylinder', width: 0.25, depth: 0.25, height: 0.35 },
  { id: 'plant-tall', name: 'Tall plant', category: 'plant', primitive: 'cylinder', width: 0.45, depth: 0.45, height: 1.6 },
  { id: 'plant-hanging', name: 'Hanging plant', category: 'plant', primitive: 'cylinder', width: 0.3, depth: 0.3, height: 0.3 },
  { id: 'plant-bonsai', name: 'Bonsai tree', category: 'plant', primitive: 'cylinder', width: 0.35, depth: 0.35, height: 0.5 },
  { id: 'plant-succulent', name: 'Succulent pot', category: 'plant', primitive: 'cylinder', width: 0.15, depth: 0.15, height: 0.15 },

  // ── stairs ──
  { id: 'stairs-straight', name: 'Straight stairs', category: 'stairs', primitive: 'stairs', width: 0.9, depth: 3.2, height: 2.7 },
  { id: 'stairs-l-shaped', name: 'L-shaped stairs', category: 'stairs', primitive: 'l-shape', width: 2.0, depth: 2.0, height: 2.7 },
  { id: 'stairs-u-shaped', name: 'U-shaped stairs', category: 'stairs', primitive: 'box', width: 2.0, depth: 1.5, height: 2.7 },
  { id: 'stairs-spiral', name: 'Spiral stairs', category: 'stairs', primitive: 'circle', width: 1.4, depth: 1.4, height: 2.7 },
  { id: 'stairs-half-landing', name: 'Half-landing stairs', category: 'stairs', primitive: 'box', width: 2.0, depth: 2.8, height: 2.7 },

  // ── electronics ──
  { id: 'electronics-tv-55', name: '55" TV', category: 'electronics', primitive: 'box', width: 1.23, depth: 0.3, height: 0.77 },
  { id: 'electronics-tv-65', name: '65" TV', category: 'electronics', primitive: 'box', width: 1.46, depth: 0.3, height: 0.85 },
  { id: 'electronics-monitor', name: 'Computer monitor', category: 'electronics', primitive: 'box', width: 0.5, depth: 0.18, height: 0.35 },
  { id: 'electronics-speaker', name: 'Speaker', category: 'electronics', primitive: 'box', width: 0.2, depth: 0.2, height: 0.35 },
  { id: 'electronics-soundbar', name: 'Soundbar', category: 'electronics', primitive: 'box', width: 1.0, depth: 0.1, height: 0.07 },
  { id: 'electronics-subwoofer', name: 'Subwoofer', category: 'electronics', primitive: 'box', width: 0.35, depth: 0.35, height: 0.4 },
  { id: 'electronics-printer', name: 'Printer', category: 'electronics', primitive: 'box', width: 0.4, depth: 0.35, height: 0.25 },
  { id: 'electronics-radio', name: 'Radio', category: 'electronics', primitive: 'box', width: 0.35, depth: 0.15, height: 0.15 },
  { id: 'electronics-game-console', name: 'Game console', category: 'electronics', primitive: 'box', width: 0.3, depth: 0.25, height: 0.06 },
  { id: 'electronics-projector', name: 'Projector', category: 'electronics', primitive: 'box', width: 0.35, depth: 0.25, height: 0.12 },

  // ── lighting ──
  { id: 'lighting-floor-lamp', name: 'Floor lamp', category: 'lighting', primitive: 'cylinder', width: 0.35, depth: 0.35, height: 1.6 },
  { id: 'lighting-desk-lamp', name: 'Desk lamp', category: 'lighting', primitive: 'cylinder', width: 0.2, depth: 0.2, height: 0.45 },
  { id: 'lighting-table-lamp', name: 'Table lamp', category: 'lighting', primitive: 'cylinder', width: 0.25, depth: 0.25, height: 0.5 },
  { id: 'lighting-pendant', name: 'Pendant light', category: 'lighting', primitive: 'circle', width: 0.3, depth: 0.3, height: 0.2 },
  { id: 'lighting-chandelier', name: 'Chandelier', category: 'lighting', primitive: 'circle', width: 0.7, depth: 0.7, height: 0.5 },
  { id: 'lighting-track', name: 'Track light', category: 'lighting', primitive: 'box', width: 0.4, depth: 0.08, height: 0.1 },
  { id: 'lighting-wall-sconce', name: 'Wall sconce', category: 'lighting', primitive: 'cylinder', width: 0.15, depth: 0.15, height: 0.25 },

  // ── office ──
  { id: 'office-bookshelf', name: 'Office bookshelf', category: 'office', primitive: 'box', width: 0.8, depth: 0.3, height: 1.9 },
  { id: 'office-filing-cabinet', name: 'Filing cabinet', category: 'office', primitive: 'box', width: 0.45, depth: 0.6, height: 1.3 },
  { id: 'office-credenza', name: 'Credenza', category: 'office', primitive: 'box', width: 1.5, depth: 0.45, height: 0.75 },
  { id: 'office-whiteboard', name: 'Whiteboard', category: 'office', primitive: 'box', width: 1.2, depth: 0.05, height: 0.9 },
  { id: 'office-corkboard', name: 'Corkboard', category: 'office', primitive: 'box', width: 0.9, depth: 0.05, height: 0.6 },
  { id: 'office-water-cooler', name: 'Water cooler', category: 'office', primitive: 'cylinder', width: 0.3, depth: 0.3, height: 1.0 },
  { id: 'office-divider', name: 'Room divider', category: 'office', primitive: 'box', width: 1.5, depth: 0.04, height: 1.7 },
  { id: 'office-coffee-table', name: 'Office coffee table', category: 'office', primitive: 'box', width: 0.7, depth: 0.45, height: 0.5 },
  { id: 'office-shredder', name: 'Shredder', category: 'office', primitive: 'box', width: 0.3, depth: 0.25, height: 0.5 },

  // ── kids ──
  { id: 'kids-cot', name: 'Cot / crib', category: 'kids', primitive: 'box', width: 0.7, depth: 1.4, height: 0.9 },
  { id: 'kids-bed-single', name: 'Kids single bed', category: 'kids', primitive: 'box', width: 0.9, depth: 1.6, height: 0.5 },
  { id: 'kids-desk', name: 'Kids desk', category: 'kids', primitive: 'box', width: 0.8, depth: 0.5, height: 0.55 },
  { id: 'kids-chair', name: 'Kids chair', category: 'kids', primitive: 'box', width: 0.35, depth: 0.35, height: 0.55 },
  { id: 'kids-toy-box', name: 'Toy box', category: 'kids', primitive: 'box', width: 0.6, depth: 0.4, height: 0.45 },
  { id: 'kids-bookshelf', name: 'Kids bookshelf', category: 'kids', primitive: 'box', width: 0.6, depth: 0.28, height: 0.9 },
  { id: 'kids-changing-table', name: 'Changing table', category: 'kids', primitive: 'box', width: 0.8, depth: 0.5, height: 0.95 },
  { id: 'kids-rocking-horse', name: 'Rocking horse', category: 'kids', primitive: 'box', width: 0.5, depth: 0.3, height: 0.6 },
  { id: 'kids-play-mat', name: 'Play mat', category: 'kids', primitive: 'rect', width: 1.0, depth: 0.8, height: 0.02 },
  { id: 'kids-pram', name: 'Pram', category: 'kids', primitive: 'box', width: 0.55, depth: 0.85, height: 0.9 },

  // ── outdoor ──
  { id: 'outdoor-table', name: 'Outdoor table', category: 'outdoor', primitive: 'box', width: 1.5, depth: 0.85, height: 0.75 },
  { id: 'outdoor-chair', name: 'Outdoor chair', category: 'outdoor', primitive: 'box', width: 0.5, depth: 0.5, height: 0.85 },
  { id: 'outdoor-bench', name: 'Garden bench', category: 'outdoor', primitive: 'box', width: 1.4, depth: 0.45, height: 0.45 },
  { id: 'outdoor-parasol', name: 'Parasol', category: 'outdoor', primitive: 'circle', width: 2.0, depth: 2.0, height: 2.3 },
  { id: 'outdoor-bbq', name: 'BBQ grill', category: 'outdoor', primitive: 'box', width: 1.0, depth: 0.55, height: 0.9 },
  { id: 'outdoor-plant-pot', name: 'Plant pot', category: 'outdoor', primitive: 'cylinder', width: 0.4, depth: 0.4, height: 0.45 },
  { id: 'outdoor-bicycle', name: 'Bicycle', category: 'outdoor', primitive: 'box', width: 1.7, depth: 0.2, height: 1.0 },
  { id: 'outdoor-bin', name: 'Wheelie bin', category: 'outdoor', primitive: 'box', width: 0.6, depth: 0.75, height: 1.1 },
  { id: 'outdoor-drying-rack', name: 'Drying rack', category: 'outdoor', primitive: 'box', width: 0.8, depth: 0.6, height: 1.2 },
  { id: 'outdoor-lounger', name: 'Sun lounger', category: 'outdoor', primitive: 'box', width: 0.65, depth: 1.9, height: 0.35 },
  { id: 'outdoor-swing', name: 'Garden swing', category: 'outdoor', primitive: 'box', width: 1.5, depth: 0.8, height: 1.8 },
  { id: 'outdoor-shed', name: 'Garden shed', category: 'outdoor', primitive: 'box', width: 2.0, depth: 1.5, height: 2.0 },

  // ── MEP Electrical ──
  { id: 'mep-outlet-single', name: 'Single socket outlet', category: 'mep-electrical', primitive: 'circle', width: 0.08, depth: 0.08, height: 0.08 },
  { id: 'mep-outlet-double', name: 'Double socket outlet', category: 'mep-electrical', primitive: 'box', width: 0.14, depth: 0.08, height: 0.08 },
  { id: 'mep-outlet-switched', name: 'Switched socket', category: 'mep-electrical', primitive: 'box', width: 0.1, depth: 0.08, height: 0.08 },
  { id: 'mep-switch-single', name: 'Single light switch', category: 'mep-electrical', primitive: 'box', width: 0.08, depth: 0.08, height: 0.08 },
  { id: 'mep-switch-double', name: 'Double light switch', category: 'mep-electrical', primitive: 'box', width: 0.08, depth: 0.14, height: 0.08 },
  { id: 'mep-switch-dimmer', name: 'Dimmer switch', category: 'mep-electrical', primitive: 'circle', width: 0.08, depth: 0.08, height: 0.08 },
  { id: 'mep-light-ceiling', name: 'Ceiling light', category: 'mep-electrical', primitive: 'circle', width: 0.2, depth: 0.2, height: 0.1 },
  { id: 'mep-light-recessed', name: 'Recessed downlight', category: 'mep-electrical', primitive: 'circle', width: 0.1, depth: 0.1, height: 0.05 },
  { id: 'mep-light-wall', name: 'Wall light', category: 'mep-electrical', primitive: 'circle', width: 0.12, depth: 0.1, height: 0.15 },
  { id: 'mep-light-emergency', name: 'Emergency light', category: 'mep-electrical', primitive: 'box', width: 0.25, depth: 0.1, height: 0.08 },
  { id: 'mep-light-exit', name: 'Exit sign', category: 'mep-electrical', primitive: 'box', width: 0.3, depth: 0.08, height: 0.15 },
  { id: 'mep-smoke-detector', name: 'Smoke detector', category: 'mep-electrical', primitive: 'circle', width: 0.12, depth: 0.12, height: 0.05 },
  { id: 'mep-bell', name: 'Door bell', category: 'mep-electrical', primitive: 'box', width: 0.06, depth: 0.04, height: 0.08 },
  { id: 'mep-intercom', name: 'Intercom', category: 'mep-electrical', primitive: 'box', width: 0.1, depth: 0.04, height: 0.15 },
  { id: 'mep-camera', name: 'CCTV camera', category: 'mep-electrical', primitive: 'circle', width: 0.1, depth: 0.1, height: 0.12 },

  // ── MEP Plumbing ──
  { id: 'mep-radiator', name: 'Radiator', category: 'mep-plumbing', primitive: 'box', width: 0.6, depth: 0.08, height: 0.6 },
  { id: 'mep-radiator-towel', name: 'Towel radiator', category: 'mep-plumbing', primitive: 'box', width: 0.5, depth: 0.08, height: 0.9 },
  { id: 'mep-radiator-vertical', name: 'Vertical radiator', category: 'mep-plumbing', primitive: 'box', width: 0.08, depth: 0.06, height: 1.6 },
  { id: 'mep-boiler', name: 'Boiler', category: 'mep-plumbing', primitive: 'box', width: 0.4, depth: 0.3, height: 0.7 },
  { id: 'mep-water-heater', name: 'Water heater', category: 'mep-plumbing', primitive: 'cylinder', width: 0.5, depth: 0.5, height: 1.2 },
  { id: 'mep-sink', name: 'Sink', category: 'mep-plumbing', primitive: 'box', width: 0.6, depth: 0.5, height: 0.15 },
  { id: 'mep-urinal', name: 'Urinal', category: 'mep-plumbing', primitive: 'box', width: 0.35, depth: 0.3, height: 0.6 },
  { id: 'mep-shower-head', name: 'Shower head', category: 'mep-plumbing', primitive: 'circle', width: 0.2, depth: 0.2, height: 0.05 },
  { id: 'mep-drain', name: 'Floor drain', category: 'mep-plumbing', primitive: 'circle', width: 0.15, depth: 0.15, height: 0.02 },
  { id: 'mep-hose-bib', name: 'Hose bib', category: 'mep-plumbing', primitive: 'circle', width: 0.05, depth: 0.05, height: 0.05 },

  // ── MEP HVAC ──
  { id: 'mep-supply-grille', name: 'Supply air grille', category: 'mep-hvac', primitive: 'box', width: 0.3, depth: 0.1, height: 0.02 },
  { id: 'mep-return-grille', name: 'Return air grille', category: 'mep-hvac', primitive: 'box', width: 0.4, depth: 0.15, height: 0.02 },
  { id: 'mep-diffuser', name: 'Ceiling diffuser', category: 'mep-hvac', primitive: 'circle', width: 0.25, depth: 0.25, height: 0.05 },
  { id: 'mep-vav-box', name: 'VAV box', category: 'mep-hvac', primitive: 'box', width: 0.5, depth: 0.5, height: 0.3 },
  { id: 'mep-fan-coil', name: 'Fan coil unit', category: 'mep-hvac', primitive: 'box', width: 0.6, depth: 0.4, height: 0.25 },
  { id: 'mep-exhaust-fan', name: 'Exhaust fan', category: 'mep-hvac', primitive: 'circle', width: 0.3, depth: 0.3, height: 0.15 },
  { id: 'mep-thermostat', name: 'Thermostat', category: 'mep-hvac', primitive: 'box', width: 0.08, depth: 0.03, height: 0.08 },
] as const;
