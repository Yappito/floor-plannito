import { z } from 'zod';

const id = z.string().uuid();
const finite = z.number().finite();
const positive = finite.positive();
const nonNegative = finite.nonnegative();
const point = z.object({ x: finite, y: finite }).strict();

export const MAX_PROJECT_ENTITIES = 25_000;
export const CURRENT_PROJECT_SCHEMA_VERSION = 2;
export const PROJECT_COLLECTION_LIMITS = {
  layers: 100,
  vertices: 8_000,
  walls: 5_000,
  openings: 5_000,
  items: 3_000,
  customFurnitureDefinitions: 1_000,
  labels: 2_000,
  dimensions: 2_000,
  backgrounds: 250,
  assets: 250,
  rooms: 200,
} as const;

export const displayUnitSchema = z.enum(['metric', 'imperial']);
export type DisplayUnit = z.infer<typeof displayUnitSchema>;

export const furnitureCategorySchema = z.enum([
  'desk',
  'chair',
  'table',
  'sofa',
  'bed',
  'storage',
  'shelf',
  'kitchen',
  'appliance',
  'bath',
  'plant',
  'stairs',
  'custom',
]);

export const assetMimeTypeSchema = z.enum(['image/png', 'image/jpeg', 'image/webp']);

export const assetMetadataSchema = z.object({
  id,
  fileName: z.string().trim().min(1).max(255),
  mimeType: assetMimeTypeSchema,
  byteSize: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
}).strict();

const openingBaseShape = {
  id,
  layerId: id,
  wallId: id,
  offset: nonNegative,
  width: positive,
  sillHeight: nonNegative,
  height: positive,
};

const projectOpeningV1Schema = z.object({
  ...openingBaseShape,
  kind: z.enum(['door', 'window']),
}).strict();

const doorOpeningSchema = z.object({
  ...openingBaseShape,
  kind: z.literal('door'),
  hingeSide: z.enum(['start', 'end']),
  swingSide: z.enum(['positive', 'negative']),
}).strict();

const windowOpeningSchema = z.object({
  ...openingBaseShape,
  kind: z.literal('window'),
}).strict();

const openingSchema = z.discriminatedUnion('kind', [doorOpeningSchema, windowOpeningSchema]);

const roomSchema = z.object({
  id,
  layerId: id,
  name: z.string().trim().min(1).max(80),
  fill: z.string().regex(/^#[0-9a-f]{6}$/i).nullable(),
  materialTag: z.string().max(80).nullable(),
  wallIds: z.array(z.string()).max(200),
  labelPosition: point.nullable(),
}).strict();

function createProjectDocumentSchema<Version extends 1 | 2 | 3, OpeningSchema extends z.ZodType<z.infer<typeof projectOpeningV1Schema>>>(
  schemaVersion: Version,
  projectOpeningSchema: OpeningSchema,
) {
  return z
  .object({
    schemaVersion: z.literal(schemaVersion),
    id,
    metadata: z
      .object({
        name: z.string().trim().min(1).max(120),
        createdAt: z.string().datetime(),
        updatedAt: z.string().datetime(),
        description: z.string().max(1000),
      })
      .strict(),
    settings: z
      .object({
        displayUnit: displayUnitSchema,
        grid: z
          .object({ enabled: z.boolean(), spacing: positive, subdivisions: z.number().int().min(1).max(20) })
          .strict(),
        snap: z
          .object({ enabled: z.boolean(), grid: z.boolean(), vertices: z.boolean(), walls: z.boolean(), tolerance: positive })
          .strict(),
      })
      .strict(),
    layers: z.array(
      z
        .object({
          id,
          levelId: id,
          name: z.string().trim().min(1).max(80),
          elevation: finite,
          height: positive,
          visible: z.boolean(),
          locked: z.boolean(),
        })
        .strict(),
    ).min(1).max(PROJECT_COLLECTION_LIMITS.layers),
    vertices: z.array(z.object({ id, layerId: id, x: finite, y: finite }).strict()).max(PROJECT_COLLECTION_LIMITS.vertices),
    walls: z.array(
      z
        .object({ id, layerId: id, startVertexId: id, endVertexId: id, thickness: positive, height: positive })
        .strict(),
    ).max(PROJECT_COLLECTION_LIMITS.walls),
    openings: z.array(projectOpeningSchema).max(PROJECT_COLLECTION_LIMITS.openings),
    items: z.array(
      z
        .object({
          id,
          layerId: id,
          category: furnitureCategorySchema,
          catalogItemId: z.string().min(1).nullable(),
          customItemId: z.string().min(1).nullable(),
          transform: z.object({ x: finite, y: finite, elevation: finite, rotation: finite }).strict(),
          width: positive,
          depth: positive,
          height: positive,
        })
        .strict()
        .refine((item) => (item.catalogItemId === null) !== (item.customItemId === null), {
          message: 'An item must have either a catalog item ID or a custom item ID',
        }),
    ).max(PROJECT_COLLECTION_LIMITS.items),
    customFurnitureDefinitions: z.array(
      z.object({
        id,
        name: z.string().trim().min(1).max(120),
        category: furnitureCategorySchema,
        width: positive,
        depth: positive,
        height: positive,
        color: z.string().regex(/^#[0-9a-f]{6}$/i).nullable(),
      }).strict(),
    ).max(PROJECT_COLLECTION_LIMITS.customFurnitureDefinitions).default([]),
    labels: z.array(
      z
        .object({ id, layerId: id, text: z.string().max(500), position: point, rotation: finite, fontSize: positive })
        .strict(),
    ).max(PROJECT_COLLECTION_LIMITS.labels),
    dimensions: z.array(
      z
        .object({ id, layerId: id, start: point, end: point, offset: finite, labelOverride: z.string().max(100).nullable() })
        .strict(),
    ).max(PROJECT_COLLECTION_LIMITS.dimensions),
    backgrounds: z.array(
      z
        .object({
          id,
          layerId: id,
          assetId: id,
          kind: z.enum(['image', 'pdf-page']),
          pageNumber: z.number().int().positive().nullable(),
          pixelWidth: z.number().int().positive().max(16_384),
          pixelHeight: z.number().int().positive().max(16_384),
          opacity: finite.min(0).max(1),
          transform: z.object({ x: finite, y: finite, rotation: finite, scaleX: positive, scaleY: positive }).strict(),
          metresPerPixel: positive,
          calibrated: z.boolean().optional(),
        })
        .strict()
        .refine((background) => (background.kind === 'pdf-page') === (background.pageNumber !== null), {
          message: 'PDF page backgrounds require a page number',
        })
        .refine((background) => background.pixelWidth <= Math.floor(50_000_000 / background.pixelHeight), {
          message: 'Background exceeds the 50 megapixel limit',
        }),
    ).max(PROJECT_COLLECTION_LIMITS.backgrounds),
    assets: z.array(assetMetadataSchema).max(PROJECT_COLLECTION_LIMITS.assets),
    rooms: z.array(roomSchema).max(PROJECT_COLLECTION_LIMITS.rooms).default([]),
  })
  .strict()
  .superRefine((document, context) => {
    const totalEntities = document.layers.length + document.vertices.length + document.walls.length + document.openings.length + document.items.length
      + document.customFurnitureDefinitions.length + document.labels.length + document.dimensions.length + document.backgrounds.length + document.assets.length + document.rooms.length;
    if (totalEntities > MAX_PROJECT_ENTITIES) {
      context.addIssue({ code: 'custom', message: `Project exceeds the ${MAX_PROJECT_ENTITIES.toLocaleString('en-US')} total entity limit` });
      return;
    }
    const globallyUniqueCollections = [
      ['layer', document.layers],
      ['vertex', document.vertices],
      ['wall', document.walls],
      ['opening', document.openings],
      ['item', document.items],
      ['custom furniture definition', document.customFurnitureDefinitions],
      ['label', document.labels],
      ['dimension', document.dimensions],
      ['background', document.backgrounds],
      ['room', document.rooms],
      ['asset', document.assets],
    ] as const;

    const idOwners = new Map<string, string>();
    for (const [name, entries] of globallyUniqueCollections) {
      for (const entry of entries) {
        const owner = idOwners.get(entry.id);
        if (owner) {
          context.addIssue({ code: 'custom', message: `Duplicate global ID used by ${owner} and ${name}: ${entry.id}` });
        }
        idOwners.set(entry.id, name);
      }
    }

    const layers = new Set(document.layers.map((layer) => layer.id));
    const vertices = new Map(document.vertices.map((vertex) => [vertex.id, vertex]));
    const walls = new Map(document.walls.map((wall) => [wall.id, wall]));
    const assets = new Set(document.assets.map((asset) => asset.id));
    const customFurnitureDefinitions = new Set(document.customFurnitureDefinitions.map((definition) => definition.id));
    const layerEntries = [document.vertices, document.walls, document.openings, document.items, document.labels, document.dimensions, document.backgrounds, document.rooms];

    for (const entries of layerEntries) {
      for (const entry of entries) {
        if (!layers.has(entry.layerId)) {
          context.addIssue({ code: 'custom', message: `Missing layer reference: ${entry.layerId}` });
        }
      }
    }
    for (const wall of document.walls) {
      const start = vertices.get(wall.startVertexId);
      const end = vertices.get(wall.endVertexId);
      if (!start || !end) {
        context.addIssue({ code: 'custom', message: `Wall ${wall.id} has a missing endpoint` });
      } else if (start.layerId !== wall.layerId || end.layerId !== wall.layerId) {
        context.addIssue({ code: 'custom', message: `Wall ${wall.id} endpoints must be on its layer` });
      } else if (wall.startVertexId === wall.endVertexId) {
        context.addIssue({ code: 'custom', message: `Wall ${wall.id} endpoints must differ` });
      } else if (start.x === end.x && start.y === end.y) {
        context.addIssue({ code: 'custom', message: `Wall ${wall.id} must have a positive length` });
      }
    }
    const openingsByWall = new Map<string, typeof document.openings>();
    for (const opening of document.openings) {
      const groupedOpenings = openingsByWall.get(opening.wallId);
      if (groupedOpenings) groupedOpenings.push(opening);
      else openingsByWall.set(opening.wallId, [opening]);
      const wall = walls.get(opening.wallId);
      if (!wall) {
        context.addIssue({ code: 'custom', message: `Opening ${opening.id} has a missing wall` });
      } else if (wall.layerId !== opening.layerId) {
        context.addIssue({ code: 'custom', message: `Opening ${opening.id} must be on its wall's layer` });
      } else {
        const start = vertices.get(wall.startVertexId);
        const end = vertices.get(wall.endVertexId);
        if (start && end) {
          const wallLength = Math.hypot(end.x - start.x, end.y - start.y);
          if (opening.offset + opening.width > wallLength) {
            context.addIssue({ code: 'custom', message: `Opening ${opening.id} extends beyond the wall` });
          }
          if (opening.sillHeight + opening.height > wall.height) {
            context.addIssue({ code: 'custom', message: `Opening ${opening.id} extends above the wall` });
          }
          if (opening.kind === 'door' && opening.sillHeight !== 0) {
            context.addIssue({ code: 'custom', message: `Door ${opening.id} must start at floor level` });
          }
        }
      }
    }
    for (const openings of openingsByWall.values()) {
      openings.sort((a, b) => a.offset - b.offset);
      for (let index = 1; index < openings.length; index += 1) {
        if (openings[index].offset < openings[index - 1].offset + openings[index - 1].width) {
          context.addIssue({ code: 'custom', message: `Openings ${openings[index - 1].id} and ${openings[index].id} overlap` });
        }
      }
    }
    for (const background of document.backgrounds) {
      if (!assets.has(background.assetId)) {
        context.addIssue({ code: 'custom', message: `Background ${background.id} has a missing asset` });
      }
    }
    for (const item of document.items) {
      if (item.customItemId !== null && !customFurnitureDefinitions.has(item.customItemId)) {
        context.addIssue({ code: 'custom', message: `Item ${item.id} has a missing custom furniture definition: ${item.customItemId}` });
      }
    }
  });
}

export const projectDocumentV1Schema = createProjectDocumentSchema(1, projectOpeningV1Schema);
export const projectDocumentSchema = createProjectDocumentSchema(CURRENT_PROJECT_SCHEMA_VERSION, openingSchema);

export type ProjectDocumentV1 = z.infer<typeof projectDocumentV1Schema>;
export type ProjectDocument = z.infer<typeof projectDocumentSchema>;
export type Layer = ProjectDocument['layers'][number];
export type Vertex = ProjectDocument['vertices'][number];
export type Wall = ProjectDocument['walls'][number];
export type Opening = ProjectDocument['openings'][number];
export type DoorOpening = Extract<Opening, { kind: 'door' }>;
export type WindowOpening = Extract<Opening, { kind: 'window' }>;
export type PlanItem = ProjectDocument['items'][number];
export type FurnitureCategory = PlanItem['category'];
export type CustomFurnitureDefinition = ProjectDocument['customFurnitureDefinitions'][number];
export type Label = ProjectDocument['labels'][number];
export type Room = ProjectDocument['rooms'][number];
export type Dimension = ProjectDocument['dimensions'][number];
export type Background = ProjectDocument['backgrounds'][number];
export type AssetMetadata = ProjectDocument['assets'][number];

export function assertProjectCollectionLimits(input: unknown): void {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error('Project document collections are invalid.');
  const candidate = input as Record<string, unknown>;
  // Collections added in schema v3 may be absent in v1/v2 documents before migration.
  const v3Collections = new Set(['rooms']);
  let totalEntities = 0;
  for (const [name, limit] of Object.entries(PROJECT_COLLECTION_LIMITS)) {
    const collection = candidate[name];
    if (collection === undefined) {
      if (v3Collections.has(name)) continue; // Absent in older schema versions before migration
      throw new Error('Project document collections are invalid.');
    }
    if (!Array.isArray(collection)) throw new Error('Project document collections are invalid.');
    if (collection.length > limit) throw new Error(`Project collection exceeds the ${limit.toLocaleString('en-US')} ${name} limit.`);
    totalEntities += collection.length;
  }
  if (totalEntities > MAX_PROJECT_ENTITIES) throw new Error(`Project exceeds the ${MAX_PROJECT_ENTITIES.toLocaleString('en-US')} total entity limit.`);
}

export function validateProjectDocument(input: unknown): ProjectDocument {
  assertProjectCollectionLimits(input);
  return projectDocumentSchema.parse(input);
}

export function validateProjectDocumentV1(input: unknown): ProjectDocumentV1 {
  assertProjectCollectionLimits(input);
  return projectDocumentV1Schema.parse(input);
}
