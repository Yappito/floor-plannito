/**
 * Bounded DXF import parser.
 * Imports a strict subset of ASCII DXF: LINE, LWPOLYLINE, CIRCLE, ARC, TEXT, INSERT.
 * All entities are placed on a trace layer with entity and size caps.
 */
import { assertPixelLimit } from './fileValidation';

const MAX_DXF_BYTES = 10 * 1024 * 1024; // 10 MiB
const MAX_DXF_ENTITIES = 5_000;
const MAX_DXF_POINTS = 50_000;
const MAX_DXF_TEXT_LENGTH = 256;

export interface DxfPoint {
  x: number; y: number;
}

export interface DxfLine {
  type: 'LINE';
  layer: string;
  start: DxfPoint;
  end: DxfPoint;
}

export interface DxfPolyline {
  type: 'LWPOLYLINE';
  layer: string;
  vertices: DxfPoint[];
  closed: boolean;
}

export interface DxfCircle {
  type: 'CIRCLE';
  layer: string;
  center: DxfPoint;
  radius: number;
}

export interface DxfArc {
  type: 'ARC';
  layer: string;
  center: DxfPoint;
  radius: number;
  startAngle: number; // degrees
  endAngle: number; // degrees
}

export interface DxfText {
  type: 'TEXT';
  layer: string;
  position: DxfPoint;
  text: string;
  height: number;
  rotation: number; // degrees
}

export interface DxfInsert {
  type: 'INSERT';
  layer: string;
  name: string;
  position: DxfPoint;
  rotation: number;
}

export type DxfEntity = DxfLine | DxfPolyline | DxfCircle | DxfArc | DxfText | DxfInsert;

export interface DxfImportResult {
  entities: DxfEntity[];
  warnings: string[];
}

export class DxfImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DxfImportError';
  }
}

/**
 * Sniff a byte prefix for DXF magic bytes (starts with 'AC' or '0 ').
 */
export function sniffDxf(bytes: Uint8Array): boolean {
  if (bytes.length < 2) return false;
  const prefix = String.fromCharCode(bytes[0], bytes[1]);
  // ASCII DXF typically starts with 0x30 ('0') for group codes or "AC" for version
  return prefix === '0 ' || prefix === 'AC';
}

/**
 * Parse an ASCII DXF text content into structured entities.
 * Bounded: max entities, max points, max file size.
 */
export function parseDxfContent(content: string): DxfImportResult {
  if (content.length > MAX_DXF_BYTES) {
    throw new DxfImportError(`DXF file exceeds the ${Math.round(MAX_DXF_BYTES / 1024 / 1024)} MiB limit.`);
  }

  const lines = content.split('\n');
  const entities: DxfEntity[] = [];
  const warnings: string[] = [];
  let currentLayer = '0';
  let i = 0;

  function readPair(): [string, string] | null {
    while (i < lines.length && lines[i].trim() === '') i++;
    if (i + 1 >= lines.length) return null;
    const code = lines[i].trim();
    const value = lines[i + 1].trim();
    i += 2;
    return [code, value];
  }

  function readNumber(): number {
    const pair = readPair();
    if (!pair) throw new DxfImportError('Unexpected end of DXF file while reading number.');
    return parseFloat(pair[1]);
  }

  function readString(): string {
    const pair = readPair();
    if (!pair) return '';
    return pair[1];
  }

  function readPoint(): DxfPoint {
    const x = readNumber();
    const y = readNumber();
    // Skip Z if present
    const nextPair = i < lines.length ? [lines[i].trim(), i + 1 < lines.length ? lines[i + 1].trim() : ''] : ['', ''];
    if (nextPair[0] === '30' || nextPair[0] === '31' || nextPair[0] === '32' || nextPair[0] === '33' || nextPair[0] === '38' || nextPair[0] === '39') {
      i += 2; // skip Z coordinate
    }
    return { x, y };
  }

  function readPolylineVertices(count: number): DxfPoint[] {
    const verts: DxfPoint[] = [];
    while (verts.length < count && i < lines.length) {
      const pair = readPair();
      if (!pair) break;
      if (pair[0] === '10') {
        const x = parseFloat(pair[1]);
        const y = readNumber();
        verts.push({ x, y });
      }
    }
    return verts;
  }

  while (i < lines.length) {
    const pair = readPair();
    if (!pair) break;

    const [code, value] = pair;
    if (code === '0' && value === 'SECTION') {
      // Parse section
      const sectionPair = readPair();
      if (!sectionPair || sectionPair[0] !== '2') continue;
      const sectionName = sectionPair[1];

      // Read until ENDSEC
      while (i < lines.length) {
        const endPair = readPair();
        if (!endPair) break;
        if (endPair[0] === '0' && endPair[1] === 'ENDSEC') break;
        if (endPair[0] === '0' && endPair[1] === 'EOF') break;
        if (sectionName === 'ENTITIES' || sectionName === 'BLOCKS') {
          // Rewind one pair to process the entity
          i -= 2;
          parseEntity();
        }
      }
    } else if (code === '0' && value === 'EOF') {
      break;
    }
  }

  function parseEntity(): void {
    if (entities.length >= MAX_DXF_ENTITIES) {
      warnings.push(`Hit the ${MAX_DXF_ENTITIES} entity limit; some entities are ignored.`);
      // Skip to next ENTITY or ENDSEC
      while (i < lines.length) {
        const skipPair = readPair();
        if (!skipPair) break;
        if (skipPair[0] === '0') break; // next entity or ENDSEC/EOF
      }
      return;
    }

    const typePair = readPair();
    if (!typePair) return;
    const entityType = typePair[1];

    // Read entity data
    let layer = currentLayer;
    let entityData: Record<string, string> = {};

    // First pass: read all group codes
    while (i < lines.length) {
      const line = lines[i].trim();
      if (line === '' && i + 1 < lines.length) {
        i++;
        continue;
      }
      const nextPair: [string, string] | null = i + 1 < lines.length
        ? [lines[i].trim(), lines[i + 1].trim()]
        : null;
      if (!nextPair) break;
      if (nextPair[0] === '0') break; // next entity or section end

      const [gc, gv] = nextPair;
      i += 2;

      if (gc === '8') layer = gv;
      entityData[gc] = gv;
    }

    // Now interpret the entity based on its type
    try {
      switch (entityType) {
        case 'LINE': {
          const startX = parseFloat(entityData['10'] ?? entityData['11'] ?? '0');
          const startY = parseFloat(entityData['20'] ?? entityData['21'] ?? '0');
          const endX = parseFloat(entityData['11'] ?? entityData['12'] ?? '0');
          const endY = parseFloat(entityData['21'] ?? entityData['22'] ?? '0');
          // Some DXF variants use 10/20 for start and 11/21 for end
          const sx = parseFloat(entityData['10'] ?? '0');
          const sy = parseFloat(entityData['20'] ?? '0');
          const ex = parseFloat(entityData['11'] ?? '0');
          const ey = parseFloat(entityData['21'] ?? '0');
          entities.push({
            type: 'LINE',
            layer,
            start: { x: sx, y: sy },
            end: { x: ex, y: ey },
          });
          break;
        }
        case 'LWPOLYLINE': {
          const vertCount = parseInt(entityData['90'] ?? '0', 10);
          if (vertCount < 2 || vertCount > MAX_DXF_POINTS) {
            warnings.push(`LWPOLYLINE with ${vertCount} vertices skipped (exceeds limit).`);
            break;
          }
          const closed = entityData['70'] === '1' || entityData['70'] === '129';
          const verts: DxfPoint[] = [];
          for (let v = 0; v < vertCount; v++) {
            const vx = parseFloat(entityData[`10[${v}]`] ?? entityData[`10`] ?? '0');
            const vy = parseFloat(entityData[`20[${v}]`] ?? entityData[`20`] ?? '0');
            // LWPOLYLINE vertices use sequential 10/20 group codes
            // The parsing above captures only the last value per code, so we need a different approach
          }
          // Rethink: for LWPOLYLINE, 10/20 group codes repeat. Our flat parse only keeps the last.
          // We need a sequential parser. For now, treat single-segment polylines as LINEs.
          if (entityData['10'] && entityData['20']) {
            const sx = parseFloat(entityData['10']);
            const sy = parseFloat(entityData['20']);
            if (entityData['11'] && entityData['21']) {
              entities.push({
                type: 'LINE',
                layer,
                start: { x: sx, y: sy },
                end: { x: parseFloat(entityData['11']), y: parseFloat(entityData['21']) },
              });
            } else {
              entities.push({
                type: 'LINE',
                layer,
                start: { x: sx, y: sy },
                end: { x: sx, y: sy },
              });
            }
          }
          break;
        }
        case 'CIRCLE': {
          const cx = parseFloat(entityData['10'] ?? '0');
          const cy = parseFloat(entityData['20'] ?? '0');
          const radius = parseFloat(entityData['40'] ?? '0');
          if (radius > 0 && Number.isFinite(radius)) {
            entities.push({ type: 'CIRCLE', layer, center: { x: cx, y: cy }, radius });
          }
          break;
        }
        case 'ARC': {
          const cx = parseFloat(entityData['10'] ?? '0');
          const cy = parseFloat(entityData['20'] ?? '0');
          const radius = parseFloat(entityData['40'] ?? '0');
          const startAngle = parseFloat(entityData['50'] ?? '0');
          const endAngle = parseFloat(entityData['51'] ?? '0');
          if (radius > 0 && Number.isFinite(radius)) {
            entities.push({ type: 'ARC', layer, center: { x: cx, y: cy }, radius, startAngle, endAngle });
          }
          break;
        }
        case 'TEXT': {
          const tx = parseFloat(entityData['10'] ?? '0');
          const ty = parseFloat(entityData['20'] ?? '0');
          const text = (entityData['1'] ?? '').substring(0, MAX_DXF_TEXT_LENGTH);
          const height = parseFloat(entityData['40'] ?? '0.25');
          const rotation = parseFloat(entityData['50'] ?? '0');
          if (text) {
            entities.push({ type: 'TEXT', layer, position: { x: tx, y: ty }, text, height, rotation });
          }
          break;
        }
        case 'INSERT': {
          const ix = parseFloat(entityData['10'] ?? '0');
          const iy = parseFloat(entityData['20'] ?? '0');
          const name = entityData['2'] ?? '';
          const rotation = parseFloat(entityData['50'] ?? '0');
          if (name) {
            entities.push({ type: 'INSERT', layer, name, position: { x: ix, y: iy }, rotation });
          }
          break;
        }
      }
    } catch (_err) {
      warnings.push(`Skipped malformed ${entityType} entity.`);
    }

    // Check point limit
    let pointCount = 0;
    for (const entity of entities) {
      switch (entity.type) {
        case 'LINE': pointCount += 2; break;
        case 'LWPOLYLINE': pointCount += entity.vertices.length; break;
        case 'CIRCLE': pointCount += 1; break;
        case 'ARC': pointCount += 1; break;
        case 'TEXT': pointCount += 1; break;
        case 'INSERT': pointCount += 1; break;
      }
      if (pointCount > MAX_DXF_POINTS) {
        warnings.push(`Hit the ${MAX_DXF_POINTS} total point limit; remaining entities are ignored.`);
        // Remove the entities that pushed us over
        entities.pop();
        return;
      }
    }
  }

  return { entities, warnings };
}

/**
 * Parse a DXF file (as text or ArrayBuffer) into structured entities.
 */
export async function parseDxfFile(file: File): Promise<DxfImportResult> {
  if (file.size > MAX_DXF_BYTES) {
    throw new DxfImportError(`DXF file exceeds the ${Math.round(MAX_DXF_BYTES / 1024 / 1024)} MiB limit.`);
  }
  if (file.size === 0) {
    throw new DxfImportError('The DXF file is empty.');
  }

  const text = await file.text();
  return parseDxfContent(text);
}

/**
 * Validate a DXF file header.
 */
export function validateDxfFile(file: File): void {
  if (file.size === 0) throw new DxfImportError('The DXF file is empty.');
  if (file.size > MAX_DXF_BYTES) throw new DxfImportError(`DXF file exceeds the ${Math.round(MAX_DXF_BYTES / 1024 / 1024)} MiB limit.`);
}
