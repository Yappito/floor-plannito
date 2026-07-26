/**
 * Rule-based auto-furnish.
 *
 * Pure local logic — no ML, no network. Suggests furniture items for a room
 * based on its name/type, then returns an updated document with the items
 * added at the room's centroid.
 */
import type { CatalogItem } from './catalog';
import { createId } from './defaults';
import type { FurnitureCategory, PlanItem, ProjectDocument, Room } from './model';
import { computeRoomGeometry, roomCentroid } from './rooms';

// ── Types ────────────────────────────────────────────────────────────────────

export interface AutoFurnishSuggestion {
  catalogItemId: string;
  category: FurnitureCategory;
  label: string;
  width: number;
  depth: number;
  height: number;
}

// ── Room classification ─────────────────────────────────────────────────────

type RoomKind = 'living' | 'bedroom' | 'kitchen' | 'office' | 'bathroom' | 'dining' | 'default';

function classifyRoom(name: string): RoomKind {
  const lower = name.toLowerCase();
  if (/living|family|great.?room|lounge|sitting/i.test(lower)) return 'living';
  if (/bed|master|guest|sleep/i.test(lower)) return 'bedroom';
  if (/kitchen|kitchenette|galley|cook/i.test(lower)) return 'kitchen';
  if (/office|study|den|work|studio/i.test(lower)) return 'office';
  if (/bath|washroom|powder|ensuite|shower|restroom|water.?closet|wc/i.test(lower)) return 'bathroom';
  if (/dining|breakfast|dinette/i.test(lower)) return 'dining';
  return 'default';
}

// ── Rule definitions ────────────────────────────────────────────────────────

type RuleEntry = { catalogId: string; offsetX: number; offsetY: number; rotation: number };

const RULES: Record<RoomKind, RuleEntry[]> = {
  living: [
    { catalogId: 'sofa-3-seat', offsetX: -0.6, offsetY: 0, rotation: 0 },
    { catalogId: 'table-coffee', offsetX: 0.6, offsetY: 0.3, rotation: 0 },
    { catalogId: 'cabinet-tv', offsetX: 0, offsetY: -0.8, rotation: 0 },
  ],
  bedroom: [
    { catalogId: 'bed-double', offsetX: 0, offsetY: 0, rotation: 0 },
    { catalogId: 'chest-drawers', offsetX: 1.2, offsetY: 0.4, rotation: 0 },
  ],
  kitchen: [
    { catalogId: 'counter-base', offsetX: -0.6, offsetY: 0, rotation: 0 },
    { catalogId: 'appliance-fridge', offsetX: 0.6, offsetY: 0, rotation: 0 },
    { catalogId: 'kitchen-cooker', offsetX: 0, offsetY: 0.7, rotation: 0 },
  ],
  office: [
    { catalogId: 'desk-writing', offsetX: 0, offsetY: 0, rotation: 0 },
    { catalogId: 'chair-office', offsetX: 0, offsetY: -0.4, rotation: 0 },
  ],
  bathroom: [
    { catalogId: 'bath-toilet', offsetX: -0.3, offsetY: 0, rotation: 0 },
    { catalogId: 'bath-basin', offsetX: 0.3, offsetY: 0.2, rotation: 0 },
    { catalogId: 'bath-shower', offsetX: 0, offsetY: -0.6, rotation: 0 },
  ],
  dining: [
    { catalogId: 'table-dining-4', offsetX: 0, offsetY: 0, rotation: 0 },
    { catalogId: 'chair-dining', offsetX: 0.7, offsetY: 0.3, rotation: 0 },
    { catalogId: 'chair-dining', offsetX: -0.7, offsetY: -0.3, rotation: Math.PI },
  ],
  default: [
    { catalogId: 'desk-writing', offsetX: 0, offsetY: 0, rotation: 0 },
    { catalogId: 'chair-office', offsetX: 0, offsetY: -0.4, rotation: 0 },
  ],
};

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Suggest furniture items for a room based on its name/type.
 * Returns an array of suggestions referencing catalog items.
 */
export function autoFurnishRoom(
  room: Pick<Room, 'name' | 'wallIds'>,
  catalog: readonly CatalogItem[],
): AutoFurnishSuggestion[] {
  const kind = classifyRoom(room.name);
  const entries = RULES[kind];

  const suggestions: AutoFurnishSuggestion[] = [];

  for (const rule of entries) {
    const catalogItem = catalog.find((item) => item.id === rule.catalogId);
    if (!catalogItem) continue;

    suggestions.push({
      catalogItemId: catalogItem.id,
      category: catalogItem.category,
      label: catalogItem.name,
      width: catalogItem.width,
      depth: catalogItem.depth,
      height: catalogItem.height,
    });
  }

  return suggestions;
}

/**
 * Apply auto-furnish to a whole document. Returns a new document with
 * furniture items added for every room (skipping rooms that already have
 * items placed within their bounds).
 *
 * Items are positioned at the room centroid with per-rule offsets.
 */
export function applyAutoFurnish(
  document: Pick<ProjectDocument, 'rooms' | 'walls' | 'vertices' | 'items' | 'layers'>,
  catalog: readonly CatalogItem[],
): { items: PlanItem[] } {
  const newItems: PlanItem[] = [];

  for (const room of document.rooms) {
    const geometry = computeRoomGeometry(room, document as Parameters<typeof computeRoomGeometry>[1]);
    if (!geometry) continue;

    // Skip rooms that already have items inside their bounds.
    const existingInRoom = document.items.filter((item) => {
      const dx = item.transform.x - geometry.points.reduce((s, p) => s + p.x, 0) / geometry.points.length;
      const dy = item.transform.y - geometry.points.reduce((s, p) => s + p.y, 0) / geometry.points.length;
      return Math.hypot(dx, dy) < geometry.perimeter * 0.3;
    });
    if (existingInRoom.length > 0) continue;

    const centroid = roomCentroid(geometry.points);
    const suggestions = autoFurnishRoom(room, catalog);

    for (const s of suggestions) {
      const rule = RULES[classifyRoom(room.name)].find((r) => r.catalogId === s.catalogItemId);
      const offsetX = rule?.offsetX ?? 0;
      const offsetY = rule?.offsetY ?? 0;
      const rotation = rule?.rotation ?? 0;

      newItems.push({
        id: createId(),
        layerId: room.layerId,
        category: s.category,
        catalogItemId: s.catalogItemId,
        customItemId: null,
        transform: {
          x: centroid.x + offsetX,
          y: centroid.y + offsetY,
          elevation: 0,
          rotation,
        },
        width: s.width,
        depth: s.depth,
        height: s.height,
        locked: false,
        color: null,
        materialTag: null,
      });
    }
  }

  return { items: newItems };
}
