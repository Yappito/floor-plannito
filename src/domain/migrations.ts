import { CURRENT_PROJECT_SCHEMA_VERSION, validateProjectDocument, validateProjectDocumentV1, type ProjectDocument } from './model';

export function migrateProjectDocument(input: unknown): ProjectDocument {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new Error('Project schemaVersion is missing or invalid.');
  }
  const schemaVersion = (input as Record<string, unknown>).schemaVersion;
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion)) {
    throw new Error('Project schemaVersion must be an integer.');
  }
  if (schemaVersion === CURRENT_PROJECT_SCHEMA_VERSION) {
    return validateProjectDocument(input);
  }
  if (schemaVersion !== 1) throw new Error(`Project schema version ${schemaVersion} is not supported.`);

  const source = validateProjectDocumentV1(input);
  const migrated: ProjectDocument = {
    ...source,
    schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    openings: source.openings.map((opening) => opening.kind === 'door'
      ? { ...opening, kind: 'door' as const, hingeSide: 'start' as const, swingSide: 'positive' as const, subtype: 'hinged' as const }
      : { ...opening, kind: 'window' as const, subtype: 'fixed' as const }),
  };
  return validateProjectDocument(migrated);
}
