export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  category: 'residential' | 'commercial';
  suggestedName: string;
}

/**
 * Built-in project templates. Each template represents a pre-defined
 * starting point with suggested layers and settings.
 */
export const PROJECT_TEMPLATES: readonly ProjectTemplate[] = [
  {
    id: 'empty',
    name: 'Blank plan',
    description: 'Start from scratch with a single empty ground-floor layer.',
    category: 'residential',
    suggestedName: 'Untitled plan',
  },
  {
    id: 'studio',
    name: 'Studio apartment',
    description: 'One open living/sleeping area with kitchen corner and bathroom.',
    category: 'residential',
    suggestedName: 'Studio apartment',
  },
  {
    id: 'one-bed',
    name: 'One-bedroom flat',
    description: 'Separate bedroom, living room, kitchen, and bathroom.',
    category: 'residential',
    suggestedName: 'One-bedroom flat',
  },
  {
    id: 'two-bed',
    name: 'Two-bedroom house',
    description: 'Two bedrooms, living/dining room, kitchen, bathroom, and hallway.',
    category: 'residential',
    suggestedName: 'Two-bedroom house',
  },
  {
    id: 'office-suite',
    name: 'Office suite',
    description: 'Open-plan office with meeting room, kitchenette, and WC.',
    category: 'commercial',
    suggestedName: 'Office suite',
  },
  {
    id: 'retail',
    name: 'Retail space',
    description: 'Sales floor, back office, storage, and customer WC.',
    category: 'commercial',
    suggestedName: 'Retail space',
  },
] as const;

/** Create a suggested layer structure for a template. */
export function templateLayerNames(templateId: string): string[] {
  switch (templateId) {
    case 'studio':
    case 'one-bed':
    case 'two-bed':
      return ['Ground floor'];
    case 'office-suite':
      return ['Main floor'];
    case 'retail':
      return ['Sales floor'];
    default:
      return ['Ground floor'];
  }
}
