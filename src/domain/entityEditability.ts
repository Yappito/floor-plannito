import type { ProjectDocument } from './model';

const entityCollections = ['vertices', 'walls', 'openings', 'items', 'labels', 'dimensions', 'backgrounds', 'leaders', 'markers', 'revisionClouds', 'columns', 'beams', 'wiringPolylines', 'slabs', 'stairs', 'railings', 'roofs', 'guideLines', 'guidePoints', 'rooms'] as const;

export function entityLayerId(document: ProjectDocument, entityId: string): string | null {
  for (const collection of entityCollections) {
    const entity = document[collection].find((entry) => entry.id === entityId);
    if (entity) return entity.layerId;
  }
  const zone = document.zones.find((entry) => entry.id === entityId);
  if (zone?.geometry) return zone.geometry.layerId;
  return null;
}

export function isEntityEditable(document: ProjectDocument, entityId: string): boolean {
  const layerId = entityLayerId(document, entityId);
  return layerId !== null && document.layers.some((layer) => layer.id === layerId && !layer.locked);
}

export function areEntitiesEditable(document: ProjectDocument, entityIds: readonly string[]): boolean {
  return entityIds.every((entityId) => isEntityEditable(document, entityId));
}

export function assertLockedLayerEntitiesUnchanged(current: ProjectDocument, next: ProjectDocument): void {
  const lockedLayerIds = new Set([
    ...current.layers.filter((layer) => layer.locked).map((layer) => layer.id),
    ...next.layers.filter((layer) => layer.locked).map((layer) => layer.id),
  ]);
  if (!lockedLayerIds.size) return;

  for (const collection of entityCollections) {
    const currentById = new Map(current[collection].map((entity) => [entity.id, entity]));
    const nextById = new Map(next[collection].map((entity) => [entity.id, entity]));
    const protectedIds = new Set([
      ...current[collection].filter((entity) => lockedLayerIds.has(entity.layerId)).map((entity) => entity.id),
      ...next[collection].filter((entity) => lockedLayerIds.has(entity.layerId)).map((entity) => entity.id),
    ]);
    for (const entityId of protectedIds) {
      if (JSON.stringify(currentById.get(entityId)) !== JSON.stringify(nextById.get(entityId))) {
        throw new Error('Unlock the layer before editing its entities.');
      }
    }
  }

  const currentZones = new Map(current.zones.map((zone) => [zone.id, zone]));
  const nextZones = new Map(next.zones.map((zone) => [zone.id, zone]));
  const protectedZoneIds = new Set([
    ...current.zones.filter((zone) => zone.geometry && lockedLayerIds.has(zone.geometry.layerId)).map((zone) => zone.id),
    ...next.zones.filter((zone) => zone.geometry && lockedLayerIds.has(zone.geometry.layerId)).map((zone) => zone.id),
  ]);
  for (const zoneId of protectedZoneIds) {
    if (JSON.stringify(currentZones.get(zoneId)) !== JSON.stringify(nextZones.get(zoneId))) {
      throw new Error('Unlock the layer before editing its entities.');
    }
  }
}
