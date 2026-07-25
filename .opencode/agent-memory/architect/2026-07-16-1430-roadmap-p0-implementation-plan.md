---
agent: architect
created: 2026-07-16T14:30:00Z
scope: floor-plannito
type: roadmap-implementation-plan
confidence: high
---

# Floor Plannito — P0 Roadmap Implementation Plan

## Summary
ROADMAP.md defines 5 phases (P0–P4). P0 = foundations (schema v2, spatial index,
workerized geometry, canvas/WebGL viewport, command palette, undo hardening) plus
first user-visible modeling wins (room face extraction, rectangle tool, wall verbs,
door swing sides, numeric entry). Current codebase is a clean React 19 + Vite 7 +
Zustand 5 + Immer + Zod 4 + Dexie 4 + Three.js SPA, browser-local, CSP-strict,
no backend. Single strict v1 schema is the central coupling point; everything
funnels through `validateProjectDocument`. Migration risk concentrated in 3 files.

## Evidence (current-state map)
- Schema: `src/domain/model.ts` — `projectDocumentSchema` with `schemaVersion: z.literal(1)`,
  `PROJECT_COLLECTION_LIMITS` (walls 5k, total 25k), `superRefine` cross-refs.
  `validateProjectDocument` called on every store command and on load/import.
- Store: `src/state/documentStore.ts` — Zustand vanilla + Immer `produceWithPatches`,
  named `HistoryItem` (forward/inverse patches), `MAX_HISTORY=100`, per-command
  `validateProjectDocument(nextDocument)` + `assertLockedLayerEntitiesUnchanged`.
- Persistence: `src/persistence/database.ts` — Dexie `version(1)` stores
  projects/assets/settings; revision-based optimistic concurrency (`ProjectConflictError`);
  `loadProject` re-validates on read.
- Autosave: `src/persistence/autosave.ts` — debounced `AutosaveController`, conflict-aware.
- Archive: `src/portable/projectArchive.ts` — fflate STORE-only ZIP, manifest with
  `formatVersion: z.literal(1)` AND `projectSchemaVersion: z.literal(1)`, SHA-256
  asset integrity, strict path/CRC/size preflight. Import rejects `projectSchemaVersion !== 1`.
- Geometry: `src/geometry/rooms.ts` — `deriveClosedRooms` uses degree-2-loop walk
  (the README "current simplification"); `cameraSideHiddenWallIds` depends on it
  for 3D cutaway. `src/geometry/walls.ts` — `deriveWallSolidBlocks` for 3D.
- Editor2D: `src/editor2d/PlanEditor.tsx` (537 lines, monolithic) — SVG DOM render,
  `snapPoint` O(n) per pointer event via `useMemo(indexProjectDocument)`,
  `viewport.ts` camera, `snapping.ts` vertex/wall/grid only.
- Editor3D: `src/editor3d/ThreeDView.tsx` — Three.js, consumes `deriveClosedRooms`.
- Workspace: `src/state/workspaceStore.ts` — tool enum, selectedIds, activeLayerId.
- Tests: vitest unit (co-located `*.test.ts`) + playwright e2e (`tests/e2e/app.spec.ts`).
  `npm run verify` = typecheck + lint + unit + build.
- Deps: dexie, fflate, immer, pdfjs-dist, react 19, three, zod 4, zustand 5.
  No RBush, no worker lib, no pdf-lib, no command palette lib.

## Details

### Decision-relevant constraints
1. **Schema v2 is the keystone.** `schemaVersion: z.literal(1)` is hardcoded in
   model.ts, defaults.ts, projectArchive.ts manifest (both `formatVersion` and
   `projectSchemaVersion`). All three must move together or imports break.
2. **One document format, pro entities harmless in standard mode** (ROADMAP §5).
   Schema v2 must be a superset: new collections optional with defaults so v1
   docs migrate cleanly and standard mode ignores pro fields.
3. **No backend, CSP-safe, bounded import** — rules out RBush from CDN (must
   bundle), rules out arbitrary worker scripts fetched at runtime (worker must
   be same-origin bundled module), keeps DXF/SVG import posture.
4. **Dexie v1 schema** — adding collections requires a Dexie `version(2).stores(...)`
   upgrade; existing project rows need migration of embedded `document` field.
5. **Per-command validation** in store means any new entity type must pass
   `projectDocumentSchema` or every edit throws. Schema additions must be
   non-breaking (`.default([])`).
6. **Undo/redo** uses Immer patches — new collections automatically participate
   as long as they live in the document draft. History panel is mostly UI.
7. **3D cutaway** depends on `deriveClosedRooms` output (`wallIds` per room).
  Replacing room detection with DCEL must preserve `DerivedRoom` shape or
  update `cameraSideHiddenWallIds` + `ThreeDView` together.

### Recommended approach (smallest reversible design)
**Schema v2 as additive superset + single migration function on load.** Keep
`projectDocumentSchema` as the v2 shape; add `migrateDocument(input) → v2` that
upgrades v1→v2 (fills defaults for new collections). Version detection by
`input.schemaVersion`. Archive manifest bumps `projectSchemaVersion` to 2 and
`formatVersion` to 2, but reader accepts both 1 and 2 (rejects >2). This avoids
a big-bang and keeps old archives importable.

**Spatial index as a new `src/geometry/spatialIndex.ts` module** (RBush bundled
same-origin) built per-layer, memoized in PlanEditor like `indexProjectDocument`
is today. Hit-testing/snapping switch to index queries above an entity-count
threshold; below threshold keep linear path (avoids regressing small plans).

**Geometry worker as `src/geometry/worker/geometryWorker.ts`** (Vite worker
import, same-origin bundled). Owns room derivation + heavy boolean ops. Main
thread sends document slices, worker returns `DerivedRoom[]`. Keep synchronous
fallback for small plans and for tests (jsdom has no worker).

**Canvas/WebGL viewport**: defer the full canvas renderer past first shippable
slice. SVG stays for P0; add an entity-count threshold gate that switches to a
canvas overlay only when walls > ~3k. Full WebGL 2D renderer is P1+ risk.

**Command palette + shortcut editor**: pure UI, no schema impact; new
`src/ui/CommandPalette.tsx` + shortcut map in workspaceStore.

### First shippable slice (P0 minimal viable)
Ship in this dependency order, each independently revertible:
1. **Schema v2 + migration** (unblocks all later). No new entity types yet —
   just bump version, add empty optional collections with defaults, wire
   `migrateDocument` into `loadProject`, `createDefaultProject`, archive
   import/export. Dexie v2 upgrade.
2. **Room face extraction (DCEL)** replacing degree-2 loop. Preserves
   `DerivedRoom` interface; updates `cameraSideHiddenWallIds` + 3D view.
3. **Rectangle room tool** (4 walls in one drag) — pure editor verb, no schema.
4. **Door swing side/direction** — add `swingSide`/`swingDirection` optional
   fields to opening schema (v2 superset), render in `OpeningSymbol` + 3D.
5. **Command palette + shortcut map** — UI only, ships anytime after step 1.

Spatial index, worker, canvas viewport, wall verbs (split/merge/T-join),
numeric entry — schedule as P0 follow-ons (see Next steps).

### Migration/rollout risks
- **Archive compatibility**: old v1 archives must still import. Reader must
  accept `projectSchemaVersion: 1` and run `migrateDocument`. Writer emits v2.
  Risk: users exchanging archives between app versions. Mitigation: reader
  accepts 1 and 2, rejects >2; document this in SECURITY/release notes.
- **Dexie upgrade**: `version(2).stores(...)` must declare all stores (Dexie
  requires cumulative store defs). Existing rows' embedded `document` need
  `migrateDocument` on read. Risk: a v1 row read by new code without migration
  throws in `validateProjectDocument`. Mitigation: migrate in `loadProject`
  before validate; add a one-time `upgrade()` hook.
- **DCEL regression**: new room detection could miss nested rooms or change
  `wallIds` ordering, breaking 3D cutaway. Mitigation: golden snapshot tests
  of `deriveClosedRooms` on known plans before swap; keep old algo behind a
  flag for one release.
- **Per-command validation cost**: adding collections increases
  `superRefine` work. At 25k entities this is already O(n²) in places (id
  uniqueness). Mitigation: keep new collections out of the global-uniqueness
  set unless they truly need global IDs (rooms likely do not).
- **Worker in tests**: jsdom lacks workers. Mitigation: geometry worker calls
  must have a synchronous in-thread fallback path used by unit tests; e2e
  (playwright, real browser) exercises the worker.
- **CSP**: Vite worker must be `new Worker(new URL(...), { type: 'module' })`
  and bundled same-origin; no `eval`. RBush has no eval. Verify `npm run build`
  output has no runtime network fetches.

### Test strategy
- Unit (vitest): `migrateDocument` round-trip (v1→v2→validate), DCEL room
  extraction golden cases (shared walls, branching, nested, degenerate),
  rectangle tool produces 4 valid walls, door swing field validation,
  command palette action dispatch, archive import of v1 manifest.
- Schema property tests: random v1 docs migrate to valid v2.
- E2E (playwright): draw rectangle room, flip door swing, undo restores,
  open old `.floorplannito` archive (fixture) imports cleanly.
- Perf gate (manual / benchmark test): 5k-wall plan snapping stays <16ms
  with spatial index; without index baseline recorded.
- `npm run verify` must stay green at every step.

## Next steps
1. Land schema v2 + migration + Dexie v2 + archive compat as PR1 (no UI).
2. Add `src/geometry/dcel.ts` + golden tests; swap `deriveClosedRooms` behind
   flag in PR2.
3. Rectangle tool + door swing fields in PR3 (UI + schema fields).
4. Command palette PR4 (UI only).
5. Spatial index (RBush bundle) PR5; gate snapping on threshold.
6. Geometry worker PR6 with sync fallback.
7. Wall verbs (split/merge/T-join/X-join) PR7 — depends on DCEL + index.
8. Numeric entry mid-drag PR8 — depends on snapping v1 only.
9. Canvas/WebGL viewport — defer to P1 unless perf testing shows SVG breakage.
10. Before P2 pro entities: confirm v2 superset pattern holds; add
    `wallTypes`, `slabs`, `roofs`, `sheets` as new optional collections with
    defaults — no schema dead end as long as v2 stays additive and reader
    rejects unknown future versions.