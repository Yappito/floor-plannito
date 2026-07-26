import { z } from 'zod';
import { validateSimpleNonzeroRing, validateSlabOpening } from '../geometry/regionGeometry';

const id = z.string().uuid();
const finite = z.number().finite();
const positive = finite.positive();
const nonNegative = finite.nonnegative();
const point = z.object({ x: finite, y: finite }).strict();

export const MAX_PROJECT_ENTITIES = 25_000;
export const MAX_SLAB_OPENING_POINTS = 1_000;
export const MAX_PROJECT_SLAB_OPENING_POINTS = 50_000;
export const CURRENT_PROJECT_SCHEMA_VERSION = 2;

export const phaseSchema = z.enum(['existing', 'demolition', 'new']).optional();
export type Phase = z.infer<typeof phaseSchema>;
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
  guideLines: 500,
  guidePoints: 500,
  wallTypes: 100,
  columns: 500,
  beams: 500,
  wiringPolylines: 500,
  slabs: 200,
  stairs: 200,
  railings: 500,
  designOptionSets: 20,
  designOptionEntities: 500,
  snapshots: 20,
  zones: 50,
  levels: 50,
  dimensionStyles: 50,
  leaders: 500,
  markers: 200,
  revisionClouds: 100,
  sheets: 50,
  sectionLines: 50,
  elevations: 50,
  roofs: 200,
  constraints: 2_000,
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
  'electronics',
  'lighting',
  'office',
  'kids',
  'outdoor',
  'custom',
  'mep-electrical',
  'mep-plumbing',
  'mep-hvac',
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

export const doorSubtypeSchema = z.enum(['hinged', 'sliding', 'pocket', 'double', 'folding', 'cased']);
export type DoorSubtype = z.infer<typeof doorSubtypeSchema>;

export const windowSubtypeSchema = z.enum(['fixed', 'casement', 'sliding']);
export type WindowSubtype = z.infer<typeof windowSubtypeSchema>;

const doorOpeningSchema = z.object({
  ...openingBaseShape,
  kind: z.literal('door'),
  hingeSide: z.enum(['start', 'end']),
  swingSide: z.enum(['positive', 'negative']),
  subtype: doorSubtypeSchema.default('hinged'),
  phase: phaseSchema,
}).strict();

const windowOpeningSchema = z.object({
  ...openingBaseShape,
  kind: z.literal('window'),
  subtype: windowSubtypeSchema.default('fixed'),
  phase: phaseSchema,
}).strict();

const openingSchema = z.discriminatedUnion('kind', [doorOpeningSchema, windowOpeningSchema]);

const roomSchema = z.object({
  id,
  layerId: id,
  name: z.string().trim().min(1).max(80),
  roomNumber: z.string().max(20).nullable().optional(),
  fill: z.string().regex(/^#[0-9a-f]{6}$/i).nullable(),
  materialTag: z.string().max(80).nullable(),
  useTag: z.string().max(60).nullable().optional(),
  finishFloor: z.string().max(80).nullable().optional(),
  finishWall: z.string().max(80).nullable().optional(),
  finishCeiling: z.string().max(80).nullable().optional(),
  targetArea: positive.nullable().optional(),
  wallIds: z.array(z.string()).max(200),
  labelPosition: point.nullable(),
  ceilingHeight: positive.nullable().optional(),
  zoneId: z.string().max(80).nullable().optional(),
  hatchPattern: z.enum(['none', 'solid', 'crosshatch', 'diagonal', 'dots', 'brick']).default('none'),
  hatchScale: positive.default(1),
  hatchColor: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().default(null),
}).strict();

const zoneGeometrySchema = z.object({
  layerId: id,
  vertices: z.array(point).min(3).max(200),
}).strict().superRefine((geometry, context) => {
  const validation = validateSimpleNonzeroRing(geometry.vertices);
  if (!validation.valid) context.addIssue({ code: 'custom', path: ['vertices'], message: validation.reason });
});

const zoneSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  geometry: zoneGeometrySchema.nullable().default(null),
}).strict();

const levelTypeSchema = z.enum(['foundation', 'floor', 'roof', 'site']);
export type LevelType = z.infer<typeof levelTypeSchema>;

const levelSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  datumElevation: finite,
  type: levelTypeSchema.default('floor'),
  aboveLevelId: z.string().nullable().default(null),
  backgroundColor: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().default(null),
  underlayOpacity: finite.min(0).max(1).default(0.2),
}).strict();

export const wallTypeLayerSchema = z.object({
  thickness: positive,
  material: z.string().max(60).nullable(),
  hatchPattern: z.enum(['none', 'solid', 'crosshatch', 'diagonal', 'dots', 'brick']).default('none'),
  hatchScale: positive.default(1),
}).strict();

export const wallTypeSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  layers: z.array(wallTypeLayerSchema).min(1).max(10),
  priority: z.number().int().nonnegative().default(0),
}).strict();

export const guideLineSchema = z.object({
  id,
  layerId: id,
  x: finite,
  y: finite,
  dx: finite,
  dy: finite,
  locked: z.boolean(),
}).strict();

export const guidePointSchema = z.object({
  id,
  layerId: id,
  x: finite,
  y: finite,
  locked: z.boolean(),
}).strict();

export const dimensionKindSchema = z.enum(['linear', 'angular', 'radius']);

export const dimensionSchema = z.object({
  id,
  layerId: id,
  kind: dimensionKindSchema.default('linear'),
  start: point,
  end: point,
  offset: finite.default(0),
  labelOverride: z.string().max(100).nullable().default(null),
  refStartId: z.string().nullable().default(null),
  refEndId: z.string().nullable().default(null),
  refStartKind: z.enum(['wall', 'vertex']).nullable().default(null),
  refEndKind: z.enum(['wall', 'vertex']).nullable().default(null),
  refStartParam: finite.nullable().default(null),
  refEndParam: finite.nullable().default(null),
  styleId: z.string().nullable().default(null),
}).strict();

export const dimensionStyleSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  fontFamily: z.enum(['sans-serif', 'serif']).default('sans-serif'),
  fontSize: positive.default(0.16),
  textColor: z.string().regex(/^#[0-9a-f]{6}$/i).default('#345245'),
  lineColor: z.string().regex(/^#[0-9a-f]{6}$/i).default('#46715e'),
  lineWeight: positive.default(0.015),
  arrowStyle: z.enum(['none', 'arrow', 'dot', 'tick']).default('arrow'),
  arrowSize: positive.default(0.08),
  unitDisplay: z.enum(['auto', 'metric', 'imperial']).default('auto'),
  precision: z.number().int().min(0).max(6).default(2),
  prefix: z.string().max(20).default(''),
  suffix: z.string().max(20).default(''),
}).strict();

export const leaderSchema = z.object({
  id,
  layerId: id,
  points: z.array(point).min(2).max(50),
  text: z.string().max(500).nullable().default(null),
  textPosition: point.nullable().default(null),
  textRotation: finite.default(0),
  styleId: z.string().nullable().default(null),
}).strict();

export const markerKindSchema = z.enum(['north-arrow', 'scale-bar', 'section-mark', 'elevation-marker']);

const northArrowMarkerSchema = z.object({
  id, layerId: id,
  kind: z.literal('north-arrow'),
  position: point,
  rotation: finite.default(0),
  size: positive.default(0.3),
  styleId: z.string().nullable().default(null),
}).strict();

const scaleBarMarkerSchema = z.object({
  id, layerId: id,
  kind: z.literal('scale-bar'),
  position: point,
  rotation: finite.default(0),
  length: positive,
  segments: z.number().int().min(1).max(10).default(4),
  styleId: z.string().nullable().default(null),
}).strict();

const sectionMarkSchema = z.object({
  id, layerId: id,
  kind: z.literal('section-mark'),
  position: point,
  rotation: finite.default(0),
  sectionId: z.string().max(20),
  label: z.string().max(20).nullable().default(null),
  styleId: z.string().nullable().default(null),
}).strict();

const elevationMarkerSchema = z.object({
  id, layerId: id,
  kind: z.literal('elevation-marker'),
  position: point,
  rotation: finite.default(0),
  elevation: finite,
  label: z.string().max(40).nullable().default(null),
  styleId: z.string().nullable().default(null),
}).strict();

export const markerSchema = z.discriminatedUnion('kind', [
  northArrowMarkerSchema, scaleBarMarkerSchema, sectionMarkSchema, elevationMarkerSchema,
]);

export const revisionCloudSchema = z.object({
  id,
  layerId: id,
  vertices: z.array(point).min(3).max(200),
  arcRadius: positive.default(0.3),
  revision: z.string().max(40).default(''),
  date: z.string().max(20).default(''),
  description: z.string().max(200).default(''),
}).strict();

const columnShapeSchema = z.enum(['rectangular', 'circular']);

const rectangularColumnSchema = z.object({
  id,
  layerId: id,
  shape: z.literal('rectangular'),
  x: finite,
  y: finite,
  rotation: finite,
  width: positive,
  depth: positive,
  height: positive,
}).strict();

const circularColumnSchema = z.object({
  id,
  layerId: id,
  shape: z.literal('circular'),
  x: finite,
  y: finite,
  radius: positive,
  height: positive,
}).strict();

const columnSchema = z.discriminatedUnion('shape', [rectangularColumnSchema, circularColumnSchema]);

const beamSchema = z.object({
  id,
  layerId: id,
  startX: finite,
  startY: finite,
  endX: finite,
  endY: finite,
  width: positive,
  depth: positive,
  elevation: finite,
}).strict();

const wiringPolylineSchema = z.object({
  id,
  layerId: id,
  points: z.array(z.object({ x: finite, y: finite }).strict()).min(2).max(200),
  routed: z.boolean().default(true),
  counts: z.number().int().nonnegative().default(1),
}).strict();

const polygonRingSchema = z.array(point).min(3).max(200);

const slabSchema = z.object({
  id,
  layerId: id,
  vertices: z.array(point).min(3).max(200),
  openings: z.array(polygonRingSchema).max(50).default([]),
  thickness: positive,
  elevation: finite,
}).strict().superRefine((slab, context) => {
  const openingPointCount = slab.openings.reduce((total, ring) => total + ring.length, 0);
  if (openingPointCount > MAX_SLAB_OPENING_POINTS) {
    context.addIssue({ code: 'custom', path: ['openings'], message: `Slab openings cannot exceed ${MAX_SLAB_OPENING_POINTS.toLocaleString('en-US')} total points` });
  }
  if (slab.openings.length === 0) return;
  const outerValidation = validateSimpleNonzeroRing(slab.vertices);
  if (!outerValidation.valid) {
    context.addIssue({ code: 'custom', path: ['vertices'], message: outerValidation.reason });
    return;
  }
  for (let index = 0; index < slab.openings.length; index += 1) {
    const validation = validateSlabOpening(slab.vertices, slab.openings.slice(0, index), slab.openings[index]);
    if (!validation.valid) context.addIssue({ code: 'custom', path: ['openings', index], message: validation.reason });
  }
});

const stairTypeSchema = z.enum(['straight', 'l-shaped', 'u-shaped', 'winder', 'spiral']);

const stairSchema = z.object({
  id,
  layerId: id,
  stairType: stairTypeSchema,
  startX: finite,
  startY: finite,
  endX: finite,
  endY: finite,
  width: positive,
  totalRise: positive,
  numRisers: z.number().int().min(1).max(200),
  landingFraction: finite.min(0).max(1).default(0.5),
}).strict();

const railingSchema = z.object({
  id,
  layerId: id,
  vertices: z.array(point).min(2).max(200),
  height: positive,
  offset: nonNegative.default(0),
}).strict();

const roofTypeSchema = z.enum(['flat', 'shed', 'gable', 'hip']);

const roofSchema = z.object({
  id,
  layerId: id,
  roofType: roofTypeSchema,
  vertices: z.array(point).min(3).max(200),
  pitch: finite.min(0).max(89).default(0), // degrees from horizontal; 0 = flat
  overhang: nonNegative.default(0.3),
  fasciaDepth: nonNegative.default(0.15),
  elevation: finite,
  thickness: positive.default(0.2),
  ridgeDirection: finite.default(0), // direction of ridge in radians (for shed/gable/hip)
}).strict();

const sectionLineSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80).default('Section A'),
  startX: finite,
  startY: finite,
  endX: finite,
  endY: finite,
  cutDepth: positive.max(20).default(5),
  showBackground: z.boolean().default(true),
}).strict();

const elevationSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80).default('Elevation A'),
  viewpointX: finite,
  viewpointY: finite,
  direction: finite,
  viewWidth: positive.max(100).default(20),
  viewHeight: positive.max(10).default(5),
}).strict();

const designOptionSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  isActive: z.boolean().default(false),
}).strict();

const designOptionSetSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  options: z.array(designOptionSchema).min(1).max(20).default([]),
}).strict();

const designOptionEntitySchema = z.object({
  entityId: id,
  optionSetId: id,
  optionId: id,
}).strict();

export const sheetSizeSchema = z.enum(['a4', 'a3', 'a2', 'a1', 'a0', 'letter', 'legal', 'tabloid']);

export const sheetOrientationSchema = z.enum(['portrait', 'landscape']);

export const viewportSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  cameraX: finite,
  cameraY: finite,
  cameraWidth: positive,
  cameraHeight: positive,
  scale: positive,
  layerIds: z.array(id).max(50).default([]),
  sheetX: nonNegative,
  sheetY: nonNegative,
  sheetWidth: positive,
  sheetHeight: positive,
  viewType: z.enum(['plan', 'section', 'elevation']).default('plan'),
  sectionLineId: z.string().nullable().default(null),
  elevationId: z.string().nullable().default(null),
}).strict();

export const titleBlockSchema = z.object({
  projectName: z.string().max(200).default(''),
  projectAddress: z.string().max(500).default(''),
  sheetNumber: z.string().max(20).default(''),
  sheetTitle: z.string().max(200).default(''),
  date: z.string().max(20).default(''),
  revision: z.string().max(20).default(''),
  designedBy: z.string().max(100).default(''),
  checkedBy: z.string().max(100).default(''),
  logoAssetId: z.string().nullable().default(null),
}).strict();

export const revisionEntrySchema = z.object({
  id,
  revision: z.string().max(20),
  date: z.string().max(20).default(''),
  description: z.string().max(500).default(''),
}).strict();

export const sheetSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  sheetSize: sheetSizeSchema.default('a4'),
  orientation: sheetOrientationSchema.default('landscape'),
  viewports: z.array(viewportSchema).max(20).default([]),
  titleBlock: titleBlockSchema.default({
    projectName: '', projectAddress: '', sheetNumber: '', sheetTitle: '', date: '', revision: '', designedBy: '', checkedBy: '', logoAssetId: null,
  }),
  revisionTable: z.array(revisionEntrySchema).max(50).default([]),
  plotStamp: z.string().max(500).nullable().default(null),
}).strict();

const sitePadSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80).default('Pad'),
  elevation: finite,
  vertices: z.array(point).min(3).max(200),
});

const constraintKindSchema = z.enum([
  'horizontal', 'vertical', 'fixedLength', 'fixedAngle',
  'parallel', 'perpendicular', 'coincident', 'equalLength',
  'collinear', 'midpoint',
]);
export type ConstraintKind = z.infer<typeof constraintKindSchema>;

const constraintSchema = z.object({
  id,
  name: z.string().max(80).default(''),
  kind: constraintKindSchema,
  // References to geometric entities
  entityIdA: z.string(),
  entityIdB: z.string().nullable().default(null), // null for unary constraints (horizontal, vertical)
  entityIdC: z.string().nullable().default(null), // optional third reference
  // Parameters
  value: finite.nullable().default(null), // length in m, angle in radians, etc.
  layerId: id.nullable().default(null), // optional layer association
}).strict();

export type Constraint = z.infer<typeof constraintSchema>;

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
        displayPrecision: z
          .object({
            metricDecimals: z.number().int().min(0).max(6).default(2),
            imperialDenominator: z.number().int().min(2).max(128).default(16),
          })
          .strict()
          .default({ metricDecimals: 2, imperialDenominator: 16 }),
        grid: z
          .object({
            enabled: z.boolean(), spacing: positive, subdivisions: z.number().int().min(1).max(20),
            rotation: finite.default(0), originX: finite.default(0), originY: finite.default(0),
            showAxes: z.boolean().default(false), axesLabels: z.boolean().default(true),
          })
          .strict(),
        snap: z
          .object({ enabled: z.boolean(), grid: z.boolean(), vertices: z.boolean(), walls: z.boolean(), tolerance: positive })
          .strict(),
        proMode: z.boolean().optional(),
        plotPreview: z.boolean().default(false),
        phaseFilter: z.enum(['all', 'existing', 'demolition', 'new']).default('all'),
        site: z.object({
          boundary: z.array(point).min(0).max(200).default([]),
          setbackDistances: z.object({
            front: nonNegative.default(0),
            back: nonNegative.default(0),
            left: nonNegative.default(0),
            right: nonNegative.default(0),
          }).strict().default({ front: 0, back: 0, left: 0, right: 0 }),
          flatPads: z.array(sitePadSchema).max(50).default([]),
        }).strict().default({ boundary: [], setbackDistances: { front: 0, back: 0, left: 0, right: 0 }, flatPads: [] }),
        lineWeights: z.object({
          wall: positive.default(0.02),
          dimension: positive.default(0.015),
          leader: positive.default(0.015),
          hatch: positive.default(0.01),
          marker: positive.default(0.02),
          revisionCloud: positive.default(0.015),
          annotation: positive.default(0.015),
        }).strict().default({ wall: 0.02, dimension: 0.015, leader: 0.015, hatch: 0.01, marker: 0.02, revisionCloud: 0.015, annotation: 0.015 }),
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
        .object({
          id, layerId: id, startVertexId: id, endVertexId: id, thickness: positive, height: positive,
          typeId: z.string().uuid().optional(),
          curve: z.object({
            centerX: finite,
            centerY: finite,
            sweep: z.union([z.literal(1), z.literal(-1)]),
          }).strict().optional(),
          phase: phaseSchema,
        })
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
          locked: z.boolean().default(false),
          color: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().default(null),
          materialTag: z.string().max(80).nullable().default(null),
          phase: phaseSchema,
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
    dimensions: z.array(dimensionSchema).max(PROJECT_COLLECTION_LIMITS.dimensions),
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
    wallTypes: z.array(wallTypeSchema).max(PROJECT_COLLECTION_LIMITS.wallTypes).default([]),
    guideLines: z.array(guideLineSchema).max(PROJECT_COLLECTION_LIMITS.guideLines).default([]),
    guidePoints: z.array(guidePointSchema).max(PROJECT_COLLECTION_LIMITS.guidePoints).default([]),
    columns: z.array(columnSchema).max(PROJECT_COLLECTION_LIMITS.columns).default([]),
    beams: z.array(beamSchema).max(PROJECT_COLLECTION_LIMITS.beams).default([]),
    wiringPolylines: z.array(wiringPolylineSchema).max(PROJECT_COLLECTION_LIMITS.wiringPolylines).default([]),
    slabs: z.array(slabSchema).max(PROJECT_COLLECTION_LIMITS.slabs).default([]),
    stairs: z.array(stairSchema).max(PROJECT_COLLECTION_LIMITS.stairs).default([]),
    railings: z.array(railingSchema).max(PROJECT_COLLECTION_LIMITS.railings).default([]),
    zones: z.array(zoneSchema).max(PROJECT_COLLECTION_LIMITS.zones).default([]),
    levels: z.array(levelSchema).max(PROJECT_COLLECTION_LIMITS.levels).default([]),
    dimensionStyles: z.array(dimensionStyleSchema).max(PROJECT_COLLECTION_LIMITS.dimensionStyles).default([]),
    leaders: z.array(leaderSchema).max(PROJECT_COLLECTION_LIMITS.leaders).default([]),
    markers: z.array(markerSchema).max(PROJECT_COLLECTION_LIMITS.markers).default([]),
    revisionClouds: z.array(revisionCloudSchema).max(PROJECT_COLLECTION_LIMITS.revisionClouds).default([]),
    sheets: z.array(sheetSchema).max(PROJECT_COLLECTION_LIMITS.sheets).default([]),
    sectionLines: z.array(sectionLineSchema).max(PROJECT_COLLECTION_LIMITS.sectionLines).default([]),
    elevations: z.array(elevationSchema).max(PROJECT_COLLECTION_LIMITS.elevations).default([]),
    roofs: z.array(roofSchema).max(PROJECT_COLLECTION_LIMITS.roofs).default([]),
    designOptionSets: z.array(designOptionSetSchema).max(PROJECT_COLLECTION_LIMITS.designOptionSets).default([]),
    designOptionEntities: z.array(designOptionEntitySchema).max(PROJECT_COLLECTION_LIMITS.designOptionEntities).default([]),
    snapshots: z.array(z.lazy(() => snapshotSchema)).max(PROJECT_COLLECTION_LIMITS.snapshots).default([]),
    constraints: z.array(constraintSchema).max(PROJECT_COLLECTION_LIMITS.constraints).default([]),
  })
  .strict()
  .superRefine((document, context) => {
    const totalEntities = document.layers.length + document.vertices.length + document.walls.length + document.openings.length + document.items.length
      + document.customFurnitureDefinitions.length + document.labels.length + document.dimensions.length + document.backgrounds.length + document.assets.length + document.rooms.length
      + document.guideLines.length + document.guidePoints.length + document.wallTypes.length + document.columns.length + document.beams.length + document.wiringPolylines.length
      + document.slabs.length + document.stairs.length + document.railings.length + document.zones.length
      + document.levels.length
      + document.dimensionStyles.length + document.leaders.length + document.markers.length + document.revisionClouds.length
      + document.sheets.length + document.sectionLines.length + document.elevations.length + document.roofs.length
      + document.designOptionSets.length + document.designOptionEntities.length + document.snapshots.length
      + document.constraints.length;
    if (totalEntities > MAX_PROJECT_ENTITIES) {
      context.addIssue({ code: 'custom', message: `Project exceeds the ${MAX_PROJECT_ENTITIES.toLocaleString('en-US')} total entity limit` });
      return;
    }
    const slabOpeningPointCount = document.slabs.reduce((total, slab) => total + slab.openings.reduce((slabTotal, opening) => slabTotal + opening.length, 0), 0);
    if (slabOpeningPointCount > MAX_PROJECT_SLAB_OPENING_POINTS) {
      context.addIssue({ code: 'custom', path: ['slabs'], message: `Project slab openings cannot exceed ${MAX_PROJECT_SLAB_OPENING_POINTS.toLocaleString('en-US')} total points` });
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
      ['guide line', document.guideLines],
      ['guide point', document.guidePoints],
      ['wall type', document.wallTypes],
      ['column', document.columns],
      ['beam', document.beams],
      ['wiring polyline', document.wiringPolylines],
      ['slab', document.slabs],
      ['stair', document.stairs],
      ['railing', document.railings],
      ['zone', document.zones],
      ['level', document.levels],
      ['dimension style', document.dimensionStyles],
      ['leader', document.leaders],
      ['marker', document.markers],
      ['revision cloud', document.revisionClouds],
      ['sheet', document.sheets],
      ['section line', document.sectionLines],
      ['elevation', document.elevations],
      ['roof', document.roofs],
      ['design option set', document.designOptionSets],
      ['snapshot', document.snapshots],
      ['constraint', document.constraints],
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
    const layerEntries = [document.vertices, document.walls, document.openings, document.items, document.labels, document.dimensions, document.backgrounds, document.rooms, document.guideLines, document.guidePoints, document.columns, document.beams, document.wiringPolylines, document.slabs, document.stairs, document.railings, document.roofs, document.leaders, document.markers, document.revisionClouds];

    for (const entries of layerEntries) {
      for (const entry of entries) {
        if (!layers.has(entry.layerId)) {
          context.addIssue({ code: 'custom', message: `Missing layer reference: ${entry.layerId}` });
        }
      }
    }
    for (const zone of document.zones) {
      if (zone.geometry && !layers.has(zone.geometry.layerId)) {
        context.addIssue({ code: 'custom', message: `Missing layer reference: ${zone.geometry.layerId}` });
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
      } else if (wall.curve) {
        // Validate arc curve: center must be finite, start/end must not coincide with center,
        // radius must be finite positive, and endpoint radii must be equal within tolerance.
        const dxc = start.x - wall.curve.centerX;
        const dyc = start.y - wall.curve.centerY;
        const dxc2 = end.x - wall.curve.centerX;
        const dyc2 = end.y - wall.curve.centerY;
        const r1 = Math.hypot(dxc, dyc);
        const r2 = Math.hypot(dxc2, dyc2);
        if (!Number.isFinite(r1) || !Number.isFinite(r2) || r1 < 1e-9 || r2 < 1e-9) {
          context.addIssue({ code: 'custom', message: `Wall ${wall.id} arc center must not coincide with an endpoint` });
        }
        // Scale-aware tolerance: use POINT_EPSILON * 100 relative to the larger radius
        const ARC_RADIUS_TOLERANCE = 1e-7;
        const maxR = Math.max(r1, r2);
        if (maxR > 0 && Math.abs(r1 - r2) > ARC_RADIUS_TOLERANCE * Math.max(1, maxR)) {
          context.addIssue({ code: 'custom', message: `Wall ${wall.id} arc endpoint radii must be equal within tolerance` });
        }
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
        const ws = vertices.get(wall.startVertexId);
        const we = vertices.get(wall.endVertexId);
        if (ws && we) {
          let wLen = Math.hypot(we.x - ws.x, we.y - ws.y);
          if (wall.curve) {
            const dx1 = ws.x - wall.curve.centerX;
            const dy1 = ws.y - wall.curve.centerY;
            const dx2 = we.x - wall.curve.centerX;
            const dy2 = we.y - wall.curve.centerY;
            const r1 = Math.hypot(dx1, dy1);
            const r2 = Math.hypot(dx2, dy2);
            if (r1 >= 1e-9 && r2 >= 1e-9) {
              const a1 = Math.atan2(dy1, dx1);
              const a2 = Math.atan2(dy2, dx2);
              let delta = a2 - a1;
              if (wall.curve.sweep === 1 && delta < 0) delta += Math.PI * 2;
              else if (wall.curve.sweep === -1 && delta > 0) delta -= Math.PI * 2;
              wLen = Math.abs(delta * (r1 + r2) / 2);
            }
          }
          if (opening.offset + opening.width > wLen) {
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
    for (const mapping of document.designOptionEntities) {
      const set = document.designOptionSets.find((s) => s.id === mapping.optionSetId);
      if (!set) {
        context.addIssue({ code: 'custom', message: `Design option entity references missing option set: ${mapping.optionSetId}` });
      } else if (!set.options.some((o) => o.id === mapping.optionId)) {
        context.addIssue({ code: 'custom', message: `Design option entity references missing option: ${mapping.optionId} in set ${mapping.optionSetId}` });
      }
    }
  });
}

export const projectDocumentV1Schema = z.object({
  schemaVersion: z.literal(1),
  id,
  metadata: z.object({
    name: z.string().trim().min(1).max(120),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    description: z.string().max(1000),
  }).strict(),
  settings: z.object({
    displayUnit: displayUnitSchema,
    grid: z.object({
      enabled: z.boolean(), spacing: positive, subdivisions: z.number().int().min(1).max(20),
    }).strict(),
    snap: z.object({
      enabled: z.boolean(), grid: z.boolean(), vertices: z.boolean(), walls: z.boolean(), tolerance: positive,
    }).strict(),
  }).strict(),
  layers: z.array(
    z.object({
      id,
      name: z.string().trim().min(1).max(80),
      elevation: finite,
      height: positive,
      visible: z.boolean(),
      locked: z.boolean(),
    }).strict(),
  ).min(1).max(PROJECT_COLLECTION_LIMITS.layers),
  vertices: z.array(z.object({ id, layerId: id, x: finite, y: finite }).strict()).max(PROJECT_COLLECTION_LIMITS.vertices),
  walls: z.array(
    z.object({
      id, layerId: id, startVertexId: id, endVertexId: id, thickness: positive, height: positive,
    }).strict(),
  ).max(PROJECT_COLLECTION_LIMITS.walls),
  openings: z.array(projectOpeningV1Schema).max(PROJECT_COLLECTION_LIMITS.openings),
  items: z.array(
    z.object({
      id,
      layerId: id,
      category: furnitureCategorySchema,
      catalogItemId: z.string().min(1).nullable(),
      customItemId: z.string().min(1).nullable(),
      transform: z.object({ x: finite, y: finite, elevation: finite, rotation: finite }).strict(),
      width: positive,
      depth: positive,
      height: positive,
    }).strict()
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
  ).max(PROJECT_COLLECTION_LIMITS.customFurnitureDefinitions),
  labels: z.array(
    z.object({ id, layerId: id, text: z.string().max(500), position: point, rotation: finite, fontSize: positive }).strict(),
  ).max(PROJECT_COLLECTION_LIMITS.labels),
  dimensions: z.array(dimensionSchema).max(PROJECT_COLLECTION_LIMITS.dimensions),
  backgrounds: z.array(
    z.object({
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
    }).strict()
    .refine((background) => (background.kind === 'pdf-page') === (background.pageNumber !== null), {
      message: 'PDF page backgrounds require a page number',
    })
    .refine((background) => background.pixelWidth <= Math.floor(50_000_000 / background.pixelHeight), {
      message: 'Background exceeds the 50 megapixel limit',
    }),
  ).max(PROJECT_COLLECTION_LIMITS.backgrounds),
  assets: z.array(assetMetadataSchema).max(PROJECT_COLLECTION_LIMITS.assets),
}).strict()
  .superRefine((document, context) => {
    const idOwners = new Map<string, string>();
    const collections: readonly (readonly [string, readonly { id: string }[]])[] = [
      ['layer', document.layers],
      ['vertex', document.vertices],
      ['wall', document.walls],
      ['opening', document.openings],
      ['item', document.items],
      ['custom furniture definition', document.customFurnitureDefinitions],
      ['label', document.labels],
      ['dimension', document.dimensions],
      ['background', document.backgrounds],
      ['asset', document.assets],
    ];
    for (const [name, entries] of collections) {
      for (const entry of entries) {
        const owner = idOwners.get(entry.id);
        if (owner) {
          context.addIssue({ code: 'custom', message: `Duplicate global ID used by ${owner} and ${name}: ${entry.id}` });
        }
        idOwners.set(entry.id, name);
      }
    }
    const layers = new Set(document.layers.map((l) => l.id));
    const layerEntries: (readonly { layerId: string }[])[] = [
      document.vertices, document.walls, document.openings, document.items,
      document.labels, document.dimensions, document.backgrounds,
    ];
    for (const entries of layerEntries) {
      for (const entry of entries) {
        if (!layers.has(entry.layerId)) {
          context.addIssue({ code: 'custom', message: `Missing layer reference: ${entry.layerId}` });
        }
      }
    }
    const vertices = new Map(document.vertices.map((v) => [v.id, v]));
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
    const walls = new Map(document.walls.map((w) => [w.id, w]));
    for (const opening of document.openings) {
      const wall = walls.get(opening.wallId);
      if (!wall) {
        context.addIssue({ code: 'custom', message: `Opening ${opening.id} has a missing wall` });
      } else if (wall.layerId !== opening.layerId) {
        context.addIssue({ code: 'custom', message: `Opening ${opening.id} must be on its wall's layer` });
      } else {
        const ws = vertices.get(wall.startVertexId);
        const we = vertices.get(wall.endVertexId);
        if (ws && we) {
          const wLen = Math.hypot(we.x - ws.x, we.y - ws.y);
          if (opening.offset + opening.width > wLen) {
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
    for (const background of document.backgrounds) {
      const assets = new Set(document.assets.map((a) => a.id));
      if (!assets.has(background.assetId)) {
        context.addIssue({ code: 'custom', message: `Background ${background.id} has a missing asset` });
      }
    }
    const customFurnitureDefinitions = new Set(document.customFurnitureDefinitions.map((d) => d.id));
    for (const item of document.items) {
      if (item.customItemId !== null && !customFurnitureDefinitions.has(item.customItemId)) {
        context.addIssue({ code: 'custom', message: `Item ${item.id} has a missing custom furniture definition: ${item.customItemId}` });
      }
    }
  });
export const projectDocumentSchema = createProjectDocumentSchema(CURRENT_PROJECT_SCHEMA_VERSION, openingSchema);

const snapshotSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  createdAt: z.string().datetime(),
  description: z.string().max(500).default(''),
  documentJson: z.string(), // JSON-serialized document (avoids circular reference)
}).strict();

export type Snapshot = z.infer<typeof snapshotSchema>;
export { snapshotSchema };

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
export type GuideLine = z.infer<typeof guideLineSchema>;
export type GuidePoint = z.infer<typeof guidePointSchema>;
export type WallType = z.infer<typeof wallTypeSchema>;
export type WallTypeLayer = z.infer<typeof wallTypeLayerSchema>;
export type ColumnShape = 'rectangular' | 'circular';
export type Column = z.infer<typeof columnSchema>;
export type RectangularColumn = z.infer<typeof rectangularColumnSchema>;
export type CircularColumn = z.infer<typeof circularColumnSchema>;
export type Beam = z.infer<typeof beamSchema>;
export type WiringPolyline = z.infer<typeof wiringPolylineSchema>;
export type Slab = z.infer<typeof slabSchema>;
export type StairType = z.infer<typeof stairTypeSchema>;
export type Stair = z.infer<typeof stairSchema>;
export type Railing = z.infer<typeof railingSchema>;
export type RoofType = z.infer<typeof roofTypeSchema>;
export type Roof = z.infer<typeof roofSchema>;
export type Zone = z.infer<typeof zoneSchema>;
export type SitePad = z.infer<typeof sitePadSchema>;
export type Level = z.infer<typeof levelSchema>;
export type DimensionKind = z.infer<typeof dimensionKindSchema>;
export type DimensionStyle = z.infer<typeof dimensionStyleSchema>;
export type Leader = z.infer<typeof leaderSchema>;
export type Marker = z.infer<typeof markerSchema>;
export type RevisionCloud = z.infer<typeof revisionCloudSchema>;
export type SheetSize = z.infer<typeof sheetSizeSchema>;
export type Sheet = z.infer<typeof sheetSchema>;
export type Viewport = z.infer<typeof viewportSchema>;
export type TitleBlock = z.infer<typeof titleBlockSchema>;
export type RevisionEntry = z.infer<typeof revisionEntrySchema>;
export type SectionLine = z.infer<typeof sectionLineSchema>;
export type Elevation = z.infer<typeof elevationSchema>;
export type DesignOptionSet = z.infer<typeof designOptionSetSchema>;
export type DesignOption = z.infer<typeof designOptionSchema>;
export type DesignOptionEntity = z.infer<typeof designOptionEntitySchema>;
export { sectionLineSchema, elevationSchema, columnShapeSchema, columnSchema, beamSchema, wiringPolylineSchema, slabSchema, stairSchema, stairTypeSchema, railingSchema, roofSchema, roofTypeSchema, zoneSchema, zoneGeometrySchema, sitePadSchema, levelSchema, levelTypeSchema, designOptionSetSchema, designOptionSchema, designOptionEntitySchema, constraintKindSchema, constraintSchema };

export function assertProjectCollectionLimits(input: unknown): void {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error('Project document collections are invalid.');
  const candidate = input as Record<string, unknown>;
  // Collections added in schema v3 may be absent in v1/v2 documents before migration.
  // guideLines and guidePoints were added as optional (default []) collections in schema v2.
  // columns, beams, and wiringPolylines were added as optional (default []) collections in schema v2.
    const v3Collections = new Set(['rooms', 'guideLines', 'guidePoints', 'wallTypes', 'columns', 'beams', 'wiringPolylines', 'slabs', 'stairs', 'railings', 'roofs', 'zones', 'levels', 'dimensionStyles', 'leaders', 'markers', 'revisionClouds', 'sheets', 'sectionLines', 'elevations', 'designOptionSets', 'designOptionEntities', 'snapshots', 'constraints']);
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

  // Preflight raw slab-opening point counts before expensive quadratic semantic validation.
  const slabs = candidate.slabs;
  if (Array.isArray(slabs)) {
    let projectOpeningPoints = 0;
    for (const slab of slabs) {
      if (typeof slab !== 'object' || slab === null) continue;
      const openings = (slab as Record<string, unknown>).openings;
      if (!Array.isArray(openings)) continue;
      let slabOpeningPoints = 0;
      for (const opening of openings) {
        if (Array.isArray(opening)) slabOpeningPoints += opening.length;
      }
      if (slabOpeningPoints > MAX_SLAB_OPENING_POINTS) {
        throw new Error(`Slab openings cannot exceed ${MAX_SLAB_OPENING_POINTS.toLocaleString('en-US')} total points per slab.`);
      }
      projectOpeningPoints += slabOpeningPoints;
    }
    if (projectOpeningPoints > MAX_PROJECT_SLAB_OPENING_POINTS) {
      throw new Error(`Project slab openings cannot exceed ${MAX_PROJECT_SLAB_OPENING_POINTS.toLocaleString('en-US')} total points.`);
    }
  }
}

export function validateProjectDocument(input: unknown): ProjectDocument {
  assertProjectCollectionLimits(input);
  return projectDocumentSchema.parse(input);
}

export function validateProjectDocumentV1(input: unknown): ProjectDocumentV1 {
  assertProjectCollectionLimits(input);
  return projectDocumentV1Schema.parse(input);
}
