/**
 * Bounded DXF import parser.
 * Imports a strict subset of ASCII DXF: LINE, LWPOLYLINE, CIRCLE, ARC, TEXT.
 * INSERT entities are reported as unsupported. BLOCKS section entities are
 * skipped (they are not top-level geometry).
 *
 * Enforced limits: 10 MiB source, 500 000 group pairs, 5 000 entities,
 * 50 000 points, coordinates / span ≤ 100 km.
 */


const MAX_DXF_BYTES = 10 * 1024 * 1024; // 10 MiB
const MAX_DXF_PAIRS = 500_000;
const MAX_DXF_ENTITIES = 5_000;
const MAX_DXF_POINTS = 50_000;
const MAX_DXF_TEXT_LENGTH = 256;
const MAX_COORD = 100_000; // 100 km in metres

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

export type DxfEntity = DxfLine | DxfPolyline | DxfCircle | DxfArc | DxfText;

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

/** Supported $INSUNITS values and their metre conversion factor. */
const INSUNITS_TO_METRES: Record<number, number> = {
  1: 0.0254,       // Inches
  2: 0.3048,       // Feet
  3: 1609.344,     // Miles
  4: 0.001,        // Millimetres
  5: 0.01,         // Centimetres
  6: 1,            // Metres
  7: 1000,         // Kilometres
  8: 0.0254e-6,    // Microinches
  9: 0.001,        // Mils
  10: 0.9144,      // Yards
  11: 1.0e-10,     // Angstroms
  12: 1.0e-9,      // Nanometres
  13: 1.0e-6,      // Microns
  14: 0.01,        // Decimetres
  15: 100,         // Decametres
  16: 1000,        // Hectometres
  17: 1e6,         // Gigametres
  18: 0.201168,    // US Survey Feet (≈ 1200/3937 m)
  19: 0.02540005,  // Inches (US)
  20: 0.30480061,  // Feet (US)
};

/**
 * Sniff a byte prefix for DXF magic bytes (starts with 'AC' or '0 ').
 */
export function sniffDxf(bytes: Uint8Array): boolean {
  if (bytes.length < 2) return false;
  const prefix = String.fromCharCode(bytes[0], bytes[1]);
  return prefix === '0 ' || prefix === 'AC';
}

/**
 * Check a single coordinate value for NaN, Infinity, or exceeding the 100 km bound.
 */
function validateCoord(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new DxfImportError(`Invalid coordinate (${label}): ${value}`);
  }
  if (Math.abs(value) > MAX_COORD) {
    throw new DxfImportError(`Coordinate out of range (${label}): ${value} exceeds ±${MAX_COORD}`);
  }
}

/**
 * Compute the bounding span of all coordinates in an entity set and enforce the 100 km limit.
 */
function validateSpan(entities: DxfEntity[]): void {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const e of entities) {
    const visit = (pt: DxfPoint) => {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    };
    switch (e.type) {
      case 'LINE': visit(e.start); visit(e.end); break;
      case 'LWPOLYLINE': e.vertices.forEach(visit); break;
      case 'CIRCLE': visit(e.center); break;
      case 'ARC': visit(e.center); break;
      case 'TEXT': visit(e.position); break;
    }
  }
  if (maxX - minX > MAX_COORD || maxY - minY > MAX_COORD) {
    throw new DxfImportError(
      `Drawing span exceeds the ${MAX_COORD / 1000} km limit (${(maxX - minX).toFixed(1)} × ${(maxY - minY).toFixed(1)})`,
    );
  }
}

/**
 * Parse an ASCII DXF text content into structured entities.
 * Bounded: max entities, max points, max file size, max pairs, max coordinate span.
 */
export function parseDxfContent(content: string): DxfImportResult {
  if (content.length > MAX_DXF_BYTES) {
    throw new DxfImportError(`DXF file exceeds the ${Math.round(MAX_DXF_BYTES / 1024 / 1024)} MiB limit.`);
  }

  // ── Tokenise into ordered group-code/value pairs ─────────────
  // Split on newlines; blank lines and \r are ignored.
  const tokens = content.split(/\r?\n/);
  const pairs: [number, string][] = [];
  let i = 0;
  while (i < tokens.length) {
    const line = tokens[i].trim();
    i++;
    if (line === '') continue;
    const code = parseInt(line, 10);
    if (isNaN(code)) continue; // skip unparseable group codes
    if (i >= tokens.length) break;
    const value = tokens[i];
    i++;
    pairs.push([code, value]);

    if (pairs.length > MAX_DXF_PAIRS) {
      throw new DxfImportError(`DXF file exceeds the ${MAX_DXF_PAIRS.toLocaleString('en-US')} group pair limit.`);
    }
  }

  // ── Parse into sections / entities ───────────────────────────
  const entities: DxfEntity[] = [];
  const warnings: string[] = [];

  let scaleFactor = 1; // unit conversion factor
  const currentLayer = '0';
  let pos = 0;

  function peek(): [number, string] | undefined {
    return pos < pairs.length ? pairs[pos] : undefined;
  }

  function advance(): [number, string] | undefined {
    return pos < pairs.length ? pairs[pos++] : undefined;
  }

  // Parse known header variables for unit conversion
  function parseHeader(): void {
    while (pos < pairs.length) {
      const p = peek();
      if (!p) break;
      if (p[0] === 0 && p[1] === 'ENDSEC') { advance(); break; }
      if (p[0] === 0 && (p[1] === 'TABLE' || p[1] === 'BLOCKS' || p[1] === 'ENTITIES' || p[1] === 'EOF')) break;

      if (p[0] === 9) {
        advance(); // variable name
        const varName = p[1];
        if (varName === '$INSUNITS') {
          // Next pair should be 70 (short) with the value
          const next = peek();
          if (next && next[0] === 70) {
            advance();
            const unitCode = parseInt(next[1], 10);
            const factor = INSUNITS_TO_METRES[unitCode];
            if (factor !== undefined) {
              scaleFactor = factor;
            } else {
              warnings.push(`Unrecognised $INSUNITS value ${unitCode}; assuming metres.`);
            }
          }
        } else {
          // Skip pairs until next 9 or 0
          while (pos < pairs.length) {
            const n = peek();
            if (!n || n[0] === 9 || n[0] === 0) break;
            advance();
          }
        }
      } else {
        advance();
      }
    }
  }

  function parseTables(): void {
    while (pos < pairs.length) {
      const p = peek();
      if (!p) break;
      if (p[0] === 0 && p[1] === 'ENDSEC') { advance(); break; }
      if (p[0] === 0 && (p[1] === 'TABLE' || p[1] === 'BLOCKS' || p[1] === 'ENTITIES' || p[1] === 'EOF')) break;
      advance();
    }
  }

  function parseBlockSection(): void {
    // Skip all BLOCKS section content — we do not import block definitions as top-level geometry.
    while (pos < pairs.length) {
      const p = peek();
      if (!p) break;
      if (p[0] === 0 && p[1] === 'ENDSEC') { advance(); break; }
      if (p[0] === 0 && (p[1] === 'TABLE' || p[1] === 'ENTITIES' || p[1] === 'EOF')) break;
      advance();
    }
  }

  // Supported entity types set
  const SUPPORTED_ENTITIES = new Set(['LINE', 'LWPOLYLINE', 'CIRCLE', 'ARC', 'TEXT', 'INSERT']);

  function parseEntity(): void {
    if (entities.length >= MAX_DXF_ENTITIES) {
      warnings.push(`Hit the ${MAX_DXF_ENTITIES.toLocaleString('en-US')} entity limit; some entities are ignored.`);
      // Skip until next 0 (entity type) or section boundary
      while (pos < pairs.length) {
        const p = peek();
        if (!p) break;
        if (p[0] === 0) break; // next entity type, ENDSEC, or EOF
        advance();
      }
      return;
    }

    // Read entity type
    const typePair = advance();
    if (!typePair) return;
    const entityType = typePair[1];

    // Not a supported entity type — skip it
    if (!SUPPORTED_ENTITIES.has(entityType) && !entityType.startsWith('ENDSEC') && entityType !== 'EOF') {
      // Skip until next 0
      while (pos < pairs.length) {
        const p = peek();
        if (!p) break;
        if (p[0] === 0) break;
        advance();
      }
      return;
    }

    // Collect ordered group pairs for this entity
    const gcPairs: [number, string][] = [];
    while (pos < pairs.length) {
      const p = peek();
      if (!p || p[0] === 0) break; // next entity or section boundary
      advance();
      gcPairs.push(p);
    }

    // Now interpret the collected pairs
    try {
      switch (entityType) {
        case 'LINE': {
          let layer = currentLayer;
          let sx = NaN, sy = NaN, ex = NaN, ey = NaN;
          for (const [code, val] of gcPairs) {
            if (code === 8) layer = val;
            else if (code === 10) sx = parseFloat(val);
            else if (code === 20) sy = parseFloat(val);
            else if (code === 11) ex = parseFloat(val);
            else if (code === 21) ey = parseFloat(val);
          }
          if (!isFinite(sx) || !isFinite(sy) || !isFinite(ex) || !isFinite(ey)) {
            warnings.push('Skipped LINE entity with missing or non-finite coordinates.');
            break;
          }
          validateCoord(sx, 'LINE start.x'); validateCoord(sy, 'LINE start.y');
          validateCoord(ex, 'LINE end.x'); validateCoord(ey, 'LINE end.y');
          entities.push({ type: 'LINE', layer, start: { x: sx, y: sy }, end: { x: ex, y: ey } });
          break;
        }
        case 'LWPOLYLINE': {
          let layer = currentLayer;
          let vertCount = 0;
          let closed = false;
          for (const [code, val] of gcPairs) {
            if (code === 8) layer = val;
            else if (code === 90) vertCount = parseInt(val, 10);
            else if (code === 70) closed = val === '1' || val === '129';
          }
          if (vertCount < 2 || vertCount > MAX_DXF_POINTS) {
            if (vertCount > MAX_DXF_POINTS) warnings.push(`LWPOLYLINE with ${vertCount} vertices skipped (exceeds limit).`);
            break;
          }
          // Parse vertices from sequential 10/20 group codes
          const verts: DxfPoint[] = [];
          let pendingX: number | undefined;
          for (const [code, val] of gcPairs) {
            if (code === 10) {
              pendingX = parseFloat(val);
            } else if (code === 20 && pendingX !== undefined) {
              const cy = parseFloat(val);
              validateCoord(pendingX, 'LWPOLYLINE x');
              validateCoord(cy, 'LWPOLYLINE y');
              verts.push({ x: pendingX, y: cy });
              pendingX = undefined;
            }
          }
          if (verts.length < 2) break;
          if (verts.length > MAX_DXF_POINTS) {
            warnings.push(`LWPOLYLINE vertex count ${verts.length} exceeds limit.`);
            break;
          }
          entities.push({ type: 'LWPOLYLINE', layer, vertices: verts, closed });
          break;
        }
        case 'CIRCLE': {
          let layer = currentLayer;
          let cx = NaN, cy = NaN, radius = NaN;
          for (const [code, val] of gcPairs) {
            if (code === 8) layer = val;
            else if (code === 10) cx = parseFloat(val);
            else if (code === 20) cy = parseFloat(val);
            else if (code === 40) radius = parseFloat(val);
          }
          if (!isFinite(radius) || radius <= 0 || !isFinite(cx) || !isFinite(cy)) break;
          validateCoord(cx, 'CIRCLE cx'); validateCoord(cy, 'CIRCLE cy');
          entities.push({ type: 'CIRCLE', layer, center: { x: cx, y: cy }, radius });
          break;
        }
        case 'ARC': {
          let layer = currentLayer;
          let cx = NaN, cy = NaN, radius = NaN, startAngle = NaN, endAngle = NaN;
          for (const [code, val] of gcPairs) {
            if (code === 8) layer = val;
            else if (code === 10) cx = parseFloat(val);
            else if (code === 20) cy = parseFloat(val);
            else if (code === 40) radius = parseFloat(val);
            else if (code === 50) startAngle = parseFloat(val);
            else if (code === 51) endAngle = parseFloat(val);
          }
          if (!isFinite(radius) || radius <= 0 || !isFinite(cx) || !isFinite(cy)) break;
          validateCoord(cx, 'ARC cx'); validateCoord(cy, 'ARC cy');
          entities.push({ type: 'ARC', layer, center: { x: cx, y: cy }, radius, startAngle: isFinite(startAngle) ? startAngle : 0, endAngle: isFinite(endAngle) ? endAngle : 0 });
          break;
        }
        case 'TEXT': {
          let layer = currentLayer;
          let tx = NaN, ty = NaN, height = NaN, rotation = NaN;
          let text = '';
          for (const [code, val] of gcPairs) {
            if (code === 8) layer = val;
            else if (code === 10) tx = parseFloat(val);
            else if (code === 20) ty = parseFloat(val);
            else if (code === 40) height = parseFloat(val);
            else if (code === 1) text = val.substring(0, MAX_DXF_TEXT_LENGTH);
            else if (code === 50) rotation = parseFloat(val);
          }
          if (!text || !isFinite(tx) || !isFinite(ty)) break;
          validateCoord(tx, 'TEXT x'); validateCoord(ty, 'TEXT y');
          entities.push({
            type: 'TEXT', layer, position: { x: tx, y: ty },
            text, height: isFinite(height) ? height : 0.25, rotation: isFinite(rotation) ? rotation : 0,
          });
          break;
        }
        case 'INSERT': {
          let ix = NaN, iy = NaN;
          let name = '';
          for (const [code, val] of gcPairs) {
            if (code === 10) ix = parseFloat(val);
            else if (code === 20) iy = parseFloat(val);
            else if (code === 2) name = val;
          }
          warnings.push(`INSERT reference "${name || '(unnamed)'}" at (${isFinite(ix) ? ix : '?'}, ${isFinite(iy) ? iy : '?'}) is not expanded — block expansion is unsupported.`);
          break;
        }
      }
    } catch {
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
      }
    }
    if (pointCount > MAX_DXF_POINTS) {
      warnings.push(`Hit the ${MAX_DXF_POINTS.toLocaleString('en-US')} total point limit; remaining entities are ignored.`);
      entities.pop();
    }
  }

  // ── Main parse loop ──────────────────────────────────────────

  function parseSection(): void {
    while (pos < pairs.length) {
      const p = peek();
      if (!p) break;
      if (p[0] === 0 && p[1] === 'ENDSEC') { advance(); break; }
      if (p[0] === 0 && (p[1] === 'TABLE' || p[1] === 'BLOCKS' || p[1] === 'ENTITIES' || p[1] === 'EOF')) break;
      advance();
    }
  }

  while (pos < pairs.length) {
    const sectionStart = peek();
    if (!sectionStart) break;
    if (sectionStart[0] !== 0) { advance(); continue; }

    const sectionType = sectionStart[1];
    if (sectionType === 'EOF') break;
    if (sectionType === 'ENDSEC') { advance(); continue; }

    // Expect SECTION
    advance(); // consume the 0/SECTION pair
    const maybeSec = advance(); // 2/<section-name>
    if (!maybeSec || maybeSec[0] !== 2) continue;

    const sectionName = maybeSec[1];
    switch (sectionName) {
      case 'HEADER':
        parseHeader();
        break;
      case 'TABLES':
        parseTables();
        break;
      case 'BLOCKS':
        parseBlockSection();
        break;
      case 'ENTITIES':
        while (pos < pairs.length) {
          const p = peek();
          if (!p) break;
          if (p[0] === 0 && p[1] === 'ENDSEC') { advance(); break; }
          if (p[0] !== 0) { advance(); continue; }
          // p[0] === 0 → this pair's value is the entity type
          parseEntity();
        }
        break;
      default:
        // Unknown section — skip until ENDSEC
        parseSection();
        break;
    }
  }

  // ── Apply unit scaling (convert to metres) ───────────────────
  if (scaleFactor !== 1) {
    for (const entity of entities) {
      switch (entity.type) {
        case 'LINE':
          entity.start.x *= scaleFactor;
          entity.start.y *= scaleFactor;
          entity.end.x *= scaleFactor;
          entity.end.y *= scaleFactor;
          break;
        case 'LWPOLYLINE':
          for (const v of entity.vertices) { v.x *= scaleFactor; v.y *= scaleFactor; }
          break;
        case 'CIRCLE':
          entity.center.x *= scaleFactor;
          entity.center.y *= scaleFactor;
          entity.radius *= scaleFactor;
          break;
        case 'ARC':
          entity.center.x *= scaleFactor;
          entity.center.y *= scaleFactor;
          entity.radius *= scaleFactor;
          break;
        case 'TEXT':
          entity.position.x *= scaleFactor;
          entity.position.y *= scaleFactor;
          entity.height *= scaleFactor;
          break;
      }
    }
  }

  // ── Validate coordinate span ─────────────────────────────────
  if (entities.length > 0) {
    validateSpan(entities);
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
