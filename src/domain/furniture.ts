import type { CustomFurnitureDefinition, DisplayUnit, FurnitureCategory } from './model';
import { parseLength } from '../geometry/units';

export const MAX_CUSTOM_FURNITURE_NAME_LENGTH = 120;

export interface CustomFurnitureInput {
  name: string;
  category: FurnitureCategory;
  width: string;
  depth: string;
  height: string;
  color?: string;
}

export function validateCustomFurnitureInput(input: CustomFurnitureInput, displayUnit: DisplayUnit): Omit<CustomFurnitureDefinition, 'id'> {
  const name = input.name.trim();
  if (!name) throw new RangeError('Enter a furniture name.');
  if (name.length > MAX_CUSTOM_FURNITURE_NAME_LENGTH) throw new RangeError(`Furniture names may not exceed ${MAX_CUSTOM_FURNITURE_NAME_LENGTH} characters.`);
  const dimensions = [input.width, input.depth, input.height].map((value) => parseLength(value, displayUnit));
  if (dimensions.some((value) => value === null || !Number.isFinite(value) || value <= 0)) {
    throw new RangeError('Width, depth, and height must be positive lengths.');
  }
  const color = input.color?.trim() || null;
  if (color && !/^#[0-9a-f]{6}$/i.test(color)) throw new RangeError('Choose a valid furniture color.');
  return { name, category: input.category, width: dimensions[0]!, depth: dimensions[1]!, height: dimensions[2]!, color };
}

export function furnitureName(item: { catalogItemId: string | null; customItemId: string | null; category: FurnitureCategory }, definitions: readonly CustomFurnitureDefinition[], catalog: readonly { id: string; name: string }[]): string {
  return catalog.find((entry) => entry.id === item.catalogItemId)?.name
    ?? definitions.find((entry) => entry.id === item.customItemId)?.name
    ?? item.category[0].toUpperCase() + item.category.slice(1);
}
