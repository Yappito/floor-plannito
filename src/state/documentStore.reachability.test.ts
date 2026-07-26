import { cwd } from 'node:process';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { createDefaultProject } from '../domain/defaults';
import { createDocumentStore, type DocumentState } from './documentStore';

type AddOrUpdateMethod = Extract<keyof DocumentState, `add${string}` | `update${string}`>;

const UNREACHABLE_METHOD_REASONS = {
  addBackground: 'Background import writes through execute atomically instead of calling addBackground.',
  addColumn: 'P5.2 is the planned UI workflow for creating columns.',
  addBeam: 'P5.2 is the planned UI workflow for creating beams.',
  addSlab: 'P5.3 is the planned UI workflow for creating slabs.',
  addStair: 'P5.4 is the planned UI workflow for creating stairs.',
  addRailing: 'P5.2 is the planned UI workflow for creating railings.',
  addRoof: 'P5.3 is the planned UI workflow for creating roofs.',
  addWiringPolyline: 'P5.5 is the planned UI workflow for creating wiring polylines.',
  addSectionLine: 'P5.6 is the planned UI workflow for creating section lines.',
  addElevation: 'P5.6 is the planned UI workflow for creating elevations.',
  addSnapshot: 'P5.8 is the planned UI workflow for creating snapshots.',
  addDesignOptionSet: 'P5.8 is the planned UI workflow for creating design option sets.',
  addDesignOptionEntity: 'P5.8 is the planned UI workflow for assigning entities to design options.',
  addDimensionStyle: 'P2.10/P14 de-scopes the dimension-style creation workflow.',
  addLeader: 'P2.10/P14 de-scopes the leader creation workflow.',
  addMarker: 'P2.10/P14 de-scopes the marker creation workflow.',
  updateGuideLine: 'The guide-line property editor does not yet call updateGuideLine.',
  updateGuidePoint: 'The guide-point property editor does not yet call updateGuidePoint.',
  updateSlab: 'P5.3 has not yet shipped the slab property workflow.',
  updateStair: 'P5.4 has not yet shipped the stair property workflow.',
  updateRailing: 'P5.2 has not yet shipped the railing property workflow.',
  updateLevel: 'The level property editor does not yet call updateLevel.',
  updateSheet: 'The sheet property editor does not yet call updateSheet.',
  updateSectionLine: 'P5.6 has not yet shipped the section-line property workflow.',
  updateElevation: 'P5.6 has not yet shipped the elevation property workflow.',
  updateDimensionStyle: 'P2.10/P14 de-scopes the dimension-style editing workflow.',
  updateLeader: 'P2.10/P14 de-scopes the leader editing workflow.',
  updateDesignOptionSet: 'P5.8 has not yet shipped the design-option-set editing workflow.',
} satisfies Partial<Record<AddOrUpdateMethod, string>>;

const productionComponentFiles = Object.keys(import.meta.glob([
  '/src/**/*.tsx',
  '!/src/**/*.test.tsx',
  '!/src/**/*.spec.tsx',
])).sort();

const PROJECT_ROOT = cwd();
const DOCUMENT_STORE_FILE = `${PROJECT_ROOT}/src/state/documentStore.ts`;

function loadCompilerOptions(): ts.CompilerOptions {
  const configPath = `${PROJECT_ROOT}/tsconfig.app.json`;
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, PROJECT_ROOT, undefined, configPath);
  if (parsed.errors.length > 0) {
    throw new Error(parsed.errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, '\n')).join('\n'));
  }
  return parsed.options;
}

const COMPILER_OPTIONS = loadCompilerOptions();

function discoverRuntimeMethods(): AddOrUpdateMethod[] {
  const state = createDocumentStore(createDefaultProject()).getState();
  return Object.keys(state)
    .filter((name): name is AddOrUpdateMethod =>
      (name.startsWith('add') || name.startsWith('update'))
      && typeof state[name as keyof DocumentState] === 'function')
    .sort();
}

const RUNTIME_METHODS = discoverRuntimeMethods();

function createSourceFile(fileName: string, sourceText: string): ts.SourceFile {
  return ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

function projectFilePath(fileName: string): string {
  return fileName.startsWith('/src/') ? `${PROJECT_ROOT}${fileName}` : fileName;
}

function sourceFileName(fileName: string): string {
  return ts.sys.resolvePath(projectFilePath(fileName));
}

function collectDocumentStatePropertyAccesses(
  componentFiles: readonly string[],
  virtualSources: Readonly<Record<string, string>> = {},
): Set<AddOrUpdateMethod> {
  const virtualSourceTexts = new Map(
    Object.entries(virtualSources).map(([fileName, sourceText]) => [sourceFileName(fileName), sourceText]),
  );
  const baseHost = ts.createCompilerHost(COMPILER_OPTIONS, true);
  const host: ts.CompilerHost = {
    ...baseHost,
    fileExists: (fileName) => virtualSourceTexts.has(sourceFileName(fileName)) || baseHost.fileExists(fileName),
    getSourceFile: (fileName, languageVersion, onError, shouldCreateNewSourceFile) => {
      const sourceText = virtualSourceTexts.get(sourceFileName(fileName));
      return sourceText === undefined
        ? baseHost.getSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile)
        : createSourceFile(fileName, sourceText);
    },
    readFile: (fileName) => virtualSourceTexts.get(sourceFileName(fileName)) ?? baseHost.readFile(fileName),
  };
  const componentSourceFiles = componentFiles.map(sourceFileName);
  const program = ts.createProgram({
    rootNames: [...new Set([...componentSourceFiles, DOCUMENT_STORE_FILE])],
    options: COMPILER_OPTIONS,
    host,
  });
  const checker = program.getTypeChecker();
  const documentStoreFile = program.getSourceFile(DOCUMENT_STORE_FILE);
  const documentStoreSymbol = documentStoreFile && checker.getSymbolAtLocation(documentStoreFile);
  const documentStateSymbol = documentStoreSymbol
    && checker.getExportsOfModule(documentStoreSymbol).find((symbol) => symbol.name === 'DocumentState');
  if (!documentStateSymbol) throw new Error('Unable to resolve the exported DocumentState interface.');
  const documentStateType = checker.getDeclaredTypeOfSymbol(documentStateSymbol);
  const documentStateMethods = new Map<AddOrUpdateMethod, ts.Symbol>();
  for (const method of RUNTIME_METHODS) {
    const symbol = checker.getPropertyOfType(documentStateType, method);
    if (!symbol) throw new Error(`Runtime method ${method} is not declared on DocumentState.`);
    documentStateMethods.set(method, symbol);
  }

  const referencedMethods = new Set<AddOrUpdateMethod>();
  const runtimeMethodSet = new Set(RUNTIME_METHODS);
  const recordReference = (receiverType: ts.Type, propertyName: string): void => {
    if (!runtimeMethodSet.has(propertyName as AddOrUpdateMethod)) return;
    const receiverProperty = checker.getPropertyOfType(receiverType, propertyName);
    const documentStateProperty = documentStateMethods.get(propertyName as AddOrUpdateMethod);
    if (receiverProperty === documentStateProperty) referencedMethods.add(propertyName as AddOrUpdateMethod);
  };
  for (const fileName of componentSourceFiles) {
    if (!program.getSourceFile(fileName)) throw new Error(`Unable to load ${fileName} for reachability analysis.`);
  }
  const reachableProductionSourceFiles = program.getSourceFiles().filter((sourceFile) => {
    const fileName = sourceFileName(sourceFile.fileName);
    return fileName.startsWith(`${PROJECT_ROOT}/src/`)
      && fileName !== sourceFileName(DOCUMENT_STORE_FILE)
      && !sourceFile.isDeclarationFile
      && !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(fileName);
  });
  for (const sourceFile of reachableProductionSourceFiles) {
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node)) {
        recordReference(checker.getTypeAtLocation(node.expression), node.name.text);
      } else if (ts.isElementAccessExpression(node) && node.argumentExpression && ts.isStringLiteral(node.argumentExpression)) {
        recordReference(checker.getTypeAtLocation(node.expression), node.argumentExpression.text);
      } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
        const propertyNameNode = node.propertyName ?? node.name;
        if (ts.isIdentifier(propertyNameNode) || ts.isStringLiteral(propertyNameNode)) {
          const declaration = node.parent.parent;
          const receiverType = ts.isVariableDeclaration(declaration) && declaration.initializer
            ? checker.getTypeAtLocation(declaration.initializer)
            : checker.getTypeAtLocation(node.parent);
          recordReference(receiverType, propertyNameNode.text);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }

  return referencedMethods;
}

describe('document store UI reachability', () => {
  it('handles indirect and destructured references without counting unrelated receivers', () => {
    const fixtureSources = {
      '/src/reachability-fixture.tsx': `
        import type { StoreApi } from 'zustand';
        import { createDocumentStore, type DocumentState } from './state/documentStore';
        import { stateFromContext } from './reachability-store';
        import { editFromHelper } from './reachability-helper';

        const draftTools = { addSlab: () => undefined };
        const other = { updateLevel: () => undefined };
        const createdStore = createDocumentStore({} as never);
        createdStore.getState().addWall({} as never);
        const { addSlab } = stateFromContext();
        const { updateLevel } = other;

        function edit(store: StoreApi<DocumentState>) {
          const state = store.getState();
          state['updateWall']('', {});
        }

        draftTools.addSlab();
        addSlab({} as never);
        updateLevel();
        editFromHelper(stateFromContext(), { addBeam: () => undefined });
      `,
      '/src/reachability-store.ts': `
        import type { DocumentState } from './state/documentStore';
        export function stateFromContext(): DocumentState {
          return {} as DocumentState;
        }
      `,
      '/src/reachability-helper.ts': `
        import type { DocumentState } from './state/documentStore';
        export function editFromHelper(state: DocumentState, unrelated: { addBeam: () => void }) {
          state.addColumn({} as never);
          unrelated.addBeam();
        }
      `,
    };
    const references = collectDocumentStatePropertyAccesses(
      ['/src/reachability-fixture.tsx'],
      fixtureSources,
    );

    expect([...references].sort()).toEqual(['addColumn', 'addSlab', 'addWall', 'updateWall']);
  }, 15_000);

  it('keeps every add/update API TSX-referenced or explicitly allowlisted', () => {
    const runtimeMethodSet = new Set<AddOrUpdateMethod>(RUNTIME_METHODS);
    const referencedProperties = collectDocumentStatePropertyAccesses(productionComponentFiles);
    const allowlistedMethods = Object.keys(UNREACHABLE_METHOD_REASONS) as AddOrUpdateMethod[];
    const allowlistedMethodSet = new Set<AddOrUpdateMethod>(allowlistedMethods);

    expect(allowlistedMethods.filter((method) => !runtimeMethodSet.has(method)).sort()).toEqual([]);
    expect(Object.entries(UNREACHABLE_METHOD_REASONS)
      .filter(([, reason]) => reason.trim().length === 0)
      .map(([method]) => method)
      .sort()).toEqual([]);
    expect(allowlistedMethods.filter((method) => referencedProperties.has(method)).sort()).toEqual([]);
    expect(RUNTIME_METHODS
      .filter((method) => !referencedProperties.has(method) && !allowlistedMethodSet.has(method))
      .sort()).toEqual([]);
  }, 15_000);
});
