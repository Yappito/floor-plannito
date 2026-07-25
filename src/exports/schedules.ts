import type { ProjectDocument } from '../domain/model';
import { formatLength, formatArea } from '../geometry/units';
import { indexProjectDocument } from '../domain/documentIndexes';
import { isCurvedWall, signedArcLength } from '../geometry/arc';
import { computeRoomGeometry } from '../domain/rooms';

/** A single row in a schedule table. */
export interface ScheduleRow {
  [column: string]: string | number;
}

/** A complete schedule definition. */
export interface Schedule {
  name: string;
  columns: { key: string; label: string }[];
  rows: ScheduleRow[];
}

/** Generate a door schedule from the document. */
export function doorSchedule(document: ProjectDocument): Schedule {
  const doors = document.openings.filter((o) => o.kind === 'door') as Extract<typeof document.openings[number], { kind: 'door' }>[];
  const columns = [
    { key: 'mark', label: 'Mark' },
    { key: 'type', label: 'Type' },
    { key: 'width', label: 'Width' },
    { key: 'height', label: 'Height' },
    { key: 'count', label: 'Count' },
  ];

  // Group by type + width + height
  const groups = new Map<string, { type: string; width: number; height: number; count: number }>();
  for (const door of doors) {
    const key = `${door.subtype}_${door.width}_${door.height}`;
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      groups.set(key, { type: door.subtype, width: door.width, height: door.height, count: 1 });
    }
  }

  let markIndex = 0;
  const rows: ScheduleRow[] = [];
  for (const [, group] of groups) {
    markIndex += 1;
    rows.push({
      mark: `D${String(markIndex).padStart(2, '0')}`,
      type: group.type.charAt(0).toUpperCase() + group.type.slice(1),
      width: formatLength(group.width, document.settings.displayUnit),
      height: formatLength(group.height, document.settings.displayUnit),
      count: group.count,
    });
  }

  return { name: 'Door Schedule', columns, rows };
}

/** Generate a window schedule from the document. */
export function windowSchedule(document: ProjectDocument): Schedule {
  const windows = document.openings.filter((o) => o.kind === 'window') as Extract<typeof document.openings[number], { kind: 'window' }>[];
  const columns = [
    { key: 'mark', label: 'Mark' },
    { key: 'type', label: 'Type' },
    { key: 'width', label: 'Width' },
    { key: 'height', label: 'Height' },
    { key: 'sillHeight', label: 'Sill Height' },
    { key: 'count', label: 'Count' },
  ];

  const groups = new Map<string, { type: string; width: number; height: number; sillHeight: number; count: number }>();
  for (const win of windows) {
    const key = `${win.subtype}_${win.width}_${win.height}_${win.sillHeight}`;
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      groups.set(key, { type: win.subtype, width: win.width, height: win.height, sillHeight: win.sillHeight, count: 1 });
    }
  }

  let markIndex = 0;
  const rows: ScheduleRow[] = [];
  for (const [, group] of groups) {
    markIndex += 1;
    rows.push({
      mark: `W${String(markIndex).padStart(2, '0')}`,
      type: group.type.charAt(0).toUpperCase() + group.type.slice(1),
      width: formatLength(group.width, document.settings.displayUnit),
      height: formatLength(group.height, document.settings.displayUnit),
      sillHeight: formatLength(group.sillHeight, document.settings.displayUnit),
      count: group.count,
    });
  }

  return { name: 'Window Schedule', columns, rows };
}

/** Generate a furniture/equipment schedule from the document. */
export function furnitureSchedule(document: ProjectDocument): Schedule {
  const columns = [
    { key: 'name', label: 'Name' },
    { key: 'category', label: 'Category' },
    { key: 'width', label: 'Width' },
    { key: 'depth', label: 'Depth' },
    { key: 'count', label: 'Count' },
  ];

  const groups = new Map<string, { category: string; width: number; depth: number; count: number }>();
  for (const item of document.items) {
    const key = `${item.category}_${item.width}_${item.depth}`;
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      groups.set(key, { category: item.category, width: item.width, depth: item.depth, count: 1 });
    }
  }

  const rows: ScheduleRow[] = [];
  for (const [, group] of groups) {
    rows.push({
      name: group.category.charAt(0).toUpperCase() + group.category.slice(1).replace('-', ' '),
      category: group.category,
      width: formatLength(group.width, document.settings.displayUnit),
      depth: formatLength(group.depth, document.settings.displayUnit),
      count: group.count,
    });
  }
  rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));

  return { name: 'Furniture Schedule', columns, rows };
}

/** Quantity takeoff: wall, slab, and room finish areas. */
export function quantityTakeoff(document: ProjectDocument): Schedule[] {
  const schedules: Schedule[] = [];

  // Wall takeoff by type
  const wallTypes = new Map(document.wallTypes.map((wt) => [wt.id, wt]));
  const wallByType = new Map<string, { typeName: string; length: number; area: number; count: number }>();
  const indexes = indexProjectDocument(document);
  for (const wall of document.walls) {
    const start = indexes.verticesById.get(wall.startVertexId);
    const end = indexes.verticesById.get(wall.endVertexId);
    if (!start || !end) continue;
    const length = isCurvedWall(wall) ? signedArcLength(wall.curve, start, end) : Math.hypot(end.x - start.x, end.y - start.y);
    const area = length * wall.height;
    const wallType = wall.typeId ? wallTypes.get(wall.typeId) : undefined;
    const typeName = wallType?.name ?? 'Generic';
    const existing = wallByType.get(typeName);
    if (existing) {
      existing.length += length;
      existing.area += area;
      existing.count += 1;
    } else {
      wallByType.set(typeName, { typeName, length, area, count: 1 });
    }
  }

  schedules.push({
    name: 'Wall Takeoff',
    columns: [
      { key: 'type', label: 'Wall Type' },
      { key: 'length', label: 'Total Length' },
      { key: 'area', label: 'Total Area' },
      { key: 'count', label: 'Count' },
    ],
    rows: [...wallByType.values()].map((entry) => ({
      type: entry.typeName,
      length: formatLength(entry.length, document.settings.displayUnit),
      area: formatArea(entry.area, document.settings.displayUnit),
      count: entry.count,
    })),
  });

  // Slab takeoff
  if (document.slabs.length > 0) {
    let totalArea = 0;
    const totalCount = document.slabs.length;
    for (const slab of document.slabs) {
      // Simple polygon area
      let area = 0;
      const n = slab.vertices.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        area += slab.vertices[i].x * slab.vertices[j].y;
        area -= slab.vertices[j].x * slab.vertices[i].y;
      }
      totalArea += Math.abs(area) / 2;
    }

    schedules.push({
      name: 'Slab Takeoff',
      columns: [
        { key: 'totalArea', label: 'Total Area' },
        { key: 'count', label: 'Count' },
      ],
      rows: [{
        totalArea: formatArea(totalArea, document.settings.displayUnit),
        count: totalCount,
      }],
    });
  }

  // Roof takeoff
  if (document.roofs.length > 0) {
    let totalArea = 0;
    const totalCount = document.roofs.length;
    for (const roof of document.roofs) {
      // Simple polygon area
      let area = 0;
      const n = roof.vertices.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        area += roof.vertices[i].x * roof.vertices[j].y;
        area -= roof.vertices[j].x * roof.vertices[i].y;
      }
      totalArea += Math.abs(area) / 2;
    }

    schedules.push({
      name: 'Roof Takeoff',
      columns: [
        { key: 'totalArea', label: 'Total Footprint Area' },
        { key: 'count', label: 'Count' },
      ],
      rows: [{
        totalArea: formatArea(totalArea, document.settings.displayUnit),
        count: totalCount,
      }],
    });
  }

  // Room finish areas — uses canonical measured geometry, never targetArea
  if (document.rooms.length > 0) {
    let totalFloorArea = 0;
    let totalWallArea = 0;
    for (const room of document.rooms) {
      const geom = computeRoomGeometry(room, document);
      if (geom) {
        totalFloorArea += geom.area;
        const height = document.layers.find((l) => l.id === room.layerId)?.height ?? 2.7;
        totalWallArea += geom.perimeter * height;
      }
    }

    schedules.push({
      name: 'Room Finishes',
      columns: [
        { key: 'finish', label: 'Finish Type' },
        { key: 'totalArea', label: 'Total Area' },
      ],
      rows: [
        { finish: 'Floor', totalArea: formatArea(totalFloorArea, document.settings.displayUnit) },
        { finish: 'Wall', totalArea: formatArea(totalWallArea, document.settings.displayUnit) },
      ],
    });
  }

  return schedules;
}

/** Convert a schedule to CSV text. */
export function scheduleToCsv(schedule: Schedule): string {
  const header = schedule.columns.map((c) => escapeCsv(c.label)).join(',');
  const rows = schedule.rows.map((row) =>
    schedule.columns.map((c) => escapeCsv(String(row[c.key] ?? ''))).join(','),
  );
  return [header, ...rows].join('\n');
}

function escapeCsv(value: string): string {
  // Preserve genuinely numeric values (integer or decimal, optionally negative)
  const trimmed = value.trim();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    // Numeric — no quoting needed; safe from formula injection
    if (value.includes(',') || value.includes('"') || value.includes('\n')) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }

  // Neutralize formula injection: cells beginning (after optional whitespace)
  // with = + - @ tab CR or LF
  if (/^[=+\-@\t\r\n]/.test(trimmed)) {
    value = "'" + value;
  }

  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Render a schedule as SVG table markup. */
export function scheduleToSvg(schedule: Schedule, xMm: number, yMm: number): string {
  const colW = 40;
  const rowH = 6;
  const headerH = 8;
  const totalW = schedule.columns.length * colW;
  const totalH = headerH + schedule.rows.length * rowH;

  const headerCells = schedule.columns.map((col, i) =>
    `<text x="${n(xMm + i * colW + 2)}" y="${n(yMm + headerH - 2)}" font-weight="bold" font-size="3">${escapeXml(col.label)}</text>`,
  ).join('\n      ');

  const rowCells = schedule.rows.map((row, ri) =>
    schedule.columns.map((col, ci) =>
      `<text x="${n(xMm + ci * colW + 2)}" y="${n(yMm + headerH + ri * rowH + rowH - 2)}" font-size="2.5">${escapeXml(String(row[col.key] ?? ''))}</text>`,
    ).join('\n        '),
  ).join('\n      ');

  const horizLines = [];
  horizLines.push(`<line x1="${n(xMm)}" y1="${n(yMm)}" x2="${n(xMm + totalW)}" y2="${n(yMm)}" stroke="black" stroke-width="0.3"/>`);
  horizLines.push(`<line x1="${n(xMm)}" y1="${n(yMm + headerH)}" x2="${n(xMm + totalW)}" y2="${n(yMm + headerH)}" stroke="black" stroke-width="0.2"/>`);
  for (let ri = 1; ri <= schedule.rows.length; ri++) {
    const yy = yMm + headerH + ri * rowH;
    horizLines.push(`<line x1="${n(xMm)}" y1="${n(yy)}" x2="${n(xMm + totalW)}" y2="${n(yy)}" stroke="black" stroke-width="0.1"/>`);
  }

  const vertLines = schedule.columns.map((_, ci) =>
    `<line x1="${n(xMm + ci * colW)}" y1="${n(yMm)}" x2="${n(xMm + ci * colW)}" y2="${n(yMm + totalH)}" stroke="black" stroke-width="0.1"/>`,
  );

  return `<g class="schedule" transform="translate(0, 0)">
    <text x="${n(xMm)}" y="${n(yMm - 2)}" font-weight="bold" font-size="3.5">${escapeXml(schedule.name)}</text>
    ${horizLines.join('\n      ')}
    ${vertLines.join('\n      ')}
    ${headerCells}
    ${rowCells}
  </g>`;
}

function n(value: number): string {
  return String(Number(value.toFixed(5)));
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]!,
  );
}

/** Generate all standard schedules for a document. */
export function generateAllSchedules(document: ProjectDocument): Schedule[] {
  const schedules: Schedule[] = [];
  schedules.push(doorSchedule(document));
  schedules.push(windowSchedule(document));
  schedules.push(furnitureSchedule(document));
  schedules.push(...quantityTakeoff(document));
  return schedules;
}

/** Generate CSV string for all schedules, separated by blank lines. */
export function allSchedulesToCsv(document: ProjectDocument): string {
  return generateAllSchedules(document).map((s) => `${s.name}\n${scheduleToCsv(s)}`).join('\n\n\n');
}
