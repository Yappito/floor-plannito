import type { ProjectDocument } from '../domain/model';

/**
 * Filter the document to show only entities that are either unassigned
 * or assigned to the currently active option within each option set.
 * Entities assigned to a non-active option in an active set are excluded.
 * If an option set has no active option, all entities are shown.
 */
export function filterDocumentByActiveOptions(
  document: ProjectDocument,
): ProjectDocument {
  // Build a map: optionSetId → active option id
  const activeSetOptionIds = new Map<string, string>();
  for (const set of document.designOptionSets) {
    for (const option of set.options) {
      if (option.isActive) {
        activeSetOptionIds.set(set.id, option.id);
        break;
      }
    }
  }

  if (activeSetOptionIds.size === 0) return document;

  // Find entity IDs assigned to options that are NOT active in their set
  const excludedEntityIds = new Set<string>();
  for (const mapping of document.designOptionEntities) {
    const activeOptionId = activeSetOptionIds.get(mapping.optionSetId);
    if (activeOptionId && mapping.optionId !== activeOptionId) {
      excludedEntityIds.add(mapping.entityId);
    }
  }

  if (excludedEntityIds.size === 0) return document;

  const keepId = (id: string) => !excludedEntityIds.has(id);

  return {
    ...document,
    walls: document.walls.filter((w) => keepId(w.id)),
    openings: document.openings.filter((o) => keepId(o.id)),
    items: document.items.filter((i) => keepId(i.id)),
    rooms: document.rooms.filter((r) => keepId(r.id)),
    labels: document.labels.filter((l) => keepId(l.id)),
    dimensions: document.dimensions.filter((d) => keepId(d.id)),
    slabs: document.slabs.filter((s) => keepId(s.id)),
    stairs: document.stairs.filter((s) => keepId(s.id)),
    columns: document.columns.filter((c) => keepId(c.id)),
    beams: document.beams.filter((b) => keepId(b.id)),
    wiringPolylines: document.wiringPolylines.filter((w) => keepId(w.id)),
    railings: document.railings.filter((r) => keepId(r.id)),
    roofs: document.roofs.filter((r) => keepId(r.id)),
    zones: document.zones.filter((z) => keepId(z.id)),
    leaders: document.leaders.filter((l) => keepId(l.id)),
    markers: document.markers.filter((m) => keepId(m.id)),
    revisionClouds: document.revisionClouds.filter((r) => keepId(r.id)),
  };
}

/**
 * Filter a document to only include entities that are either unassigned
 * or assigned to the given option within the given option set.
 * Entities assigned to a different option in the same set are excluded.
 */
function filterDocumentByOption(
  document: ProjectDocument,
  optionSetId: string,
  optionId: string,
): ProjectDocument {
  const assignedToOther = new Set(
    document.designOptionEntities
      .filter((e) => e.optionSetId === optionSetId && e.optionId !== optionId)
      .map((e) => e.entityId),
  );

  if (assignedToOther.size === 0) return document;

  const keepId = (id: string) => !assignedToOther.has(id);

  return {
    ...document,
    walls: document.walls.filter((w) => keepId(w.id)),
    openings: document.openings.filter((o) => keepId(o.id)),
    items: document.items.filter((i) => keepId(i.id)),
    rooms: document.rooms.filter((r) => keepId(r.id)),
    labels: document.labels.filter((l) => keepId(l.id)),
    dimensions: document.dimensions.filter((d) => keepId(d.id)),
    slabs: document.slabs.filter((s) => keepId(s.id)),
    stairs: document.stairs.filter((s) => keepId(s.id)),
    columns: document.columns.filter((c) => keepId(c.id)),
    beams: document.beams.filter((b) => keepId(b.id)),
    wiringPolylines: document.wiringPolylines.filter((w) => keepId(w.id)),
    railings: document.railings.filter((r) => keepId(r.id)),
    roofs: document.roofs.filter((r) => keepId(r.id)),
    zones: document.zones.filter((z) => keepId(z.id)),
    leaders: document.leaders.filter((l) => keepId(l.id)),
    markers: document.markers.filter((m) => keepId(m.id)),
    revisionClouds: document.revisionClouds.filter((r) => keepId(r.id)),
  };
}

/**
 * Create two filtered documents for side-by-side comparison of two options
 * within the same option set.
 */
export function optionsForCompare(
  document: ProjectDocument,
  optionSetId: string,
  optionIdA: string,
  optionIdB: string,
): { docA: ProjectDocument; docB: ProjectDocument } {
  const docA = filterDocumentByOption(document, optionSetId, optionIdA);
  const docB = filterDocumentByOption(document, optionSetId, optionIdB);
  return { docA, docB };
}
