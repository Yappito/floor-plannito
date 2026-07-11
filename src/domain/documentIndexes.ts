import type { Opening, ProjectDocument, Vertex, Wall } from './model';

export interface ProjectDocumentIndexes {
  verticesById: Map<string, Vertex>;
  wallsById: Map<string, Wall>;
  openingsByWallId: Map<string, Opening[]>;
}

export function indexProjectDocument(document: Pick<ProjectDocument, 'vertices' | 'walls' | 'openings'>): ProjectDocumentIndexes {
  const openingsByWallId = new Map<string, Opening[]>();
  for (const opening of document.openings) {
    const openings = openingsByWallId.get(opening.wallId);
    if (openings) openings.push(opening);
    else openingsByWallId.set(opening.wallId, [opening]);
  }
  return {
    verticesById: new Map(document.vertices.map((vertex) => [vertex.id, vertex])),
    wallsById: new Map(document.walls.map((wall) => [wall.id, wall])),
    openingsByWallId,
  };
}
