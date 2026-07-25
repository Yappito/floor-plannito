# Floor Plannito stabilization implementation prompt

You are implementing a stabilization and correctness program for the repository:

`/Users/zoliben/Coding/floor-plannito`

## Objective

Repair the roadmap-wave implementation so it is data-safe, bounded, internally consistent, honestly scoped, and fully verified. Do not produce another review or plan: implement the changes, tests, and ledger corrections.

Work package by work package. Make the smallest correct changes. Do not attempt a broad rewrite.

## Repository state

- The branch is approximately 66 commits ahead of `origin/main`.
- The tracked tree was clean during the review.
- `.opencode/` and `ROADMAP.md` are untracked user files. Preserve them: do not edit, stage, delete, or commit them.
- `ROADMAP_PROGRESS.md` is tracked and must be corrected after implementation.
- Current checks:
  - TypeScript passes.
  - 796 unit tests pass.
  - Production build passes.
  - 5 Chromium E2E tests pass.
  - `git diff --check` passes.
  - ESLint fails with 38 errors and 6 warnings.
- Do not commit, push, publish, or deploy unless explicitly requested.
- Do not add network services, telemetry, cloud behavior, runtime fetches, unsafe CSP exceptions, or arbitrary SVG/3D import.
- Do not add dependencies unless an existing dependency cannot solve the requirement and the dependency is explicitly justified.

## Working method

1. Start with:
   - `git status --short --branch`
   - inspect `package.json`, `ROADMAP_PROGRESS.md`, and all touched files
   - preserve all unrelated work
2. Create a task list for the packages below.
3. Execute packages in order.
4. For every package:
   - add a failing regression test first where practical;
   - implement the smallest fix;
   - run focused tests, typecheck, and lint on touched files;
   - inspect the diff before proceeding.
5. Never weaken schemas, limits, lint rules, or tests just to make checks pass.
6. Do not leave placeholders, dead controls, commented-out code, or TODOs standing in for required behavior.
7. If a feature is intentionally de-scoped below, hide/remove its production control and mark it honestly rather than partially implementing it.
8. After two genuine failed repair attempts on one issue, document the blocker and continue only with independent packages.
9. Do not claim completion unless all final gates pass.

## Binding product decisions

These decisions are final; do not ask for clarification:

1. PDF remains raster PDF. Remove every “vector PDF” claim. True vector PDF is backlog.
2. Rooms are derived geometry and cannot be dragged. Only room labels may move. Room shape changes happen through wall editing.
3. Hide Walk mode and WebXR. They remain backlog until collision/XR rendering are fully implemented and tested.
4. Ship English-only. Keep locale-neutral persistence/formatting utilities, but hide locale selection and mark localization engine-only.
5. Pro mode is a local preference:
   - profile default: Standard or Pro;
   - project override: Inherit, Standard, or Pro.
6. Compliance, design options, and snapshots remain hidden/engine-only until their engines are safe and complete.
7. Interchange:
   - DXF export may remain visible only after hardening and validation.
   - DXF import remains hidden/engine-only.
   - IFC export remains hidden/engine-only until valid.
   - glTF remains supported after 3D corrections.
8. Never delete or automatically convert legacy raw auto-backup files.
9. Missing `phase` means `existing`. Phase behavior is:
   - All: existing normal; demolition amber dashed; new solid green.
   - Existing: existing only.
   - Demolition plan: existing neutral at 35% opacity; demolition amber dashed; new hidden.
   - New-work plan: existing neutral at 35% opacity; demolition hidden; new solid green.
   Apply this consistently to SVG, Canvas, exports, openings, and every phase-capable entity. Hide phase controls until parity exists.
10. Compliance methodology:
    - measured area comes from canonical room boundary geometry at wall centerlines;
    - `targetArea` is only a target-versus-actual value;
    - a window belongs to a room only when its host wall bounds exactly that room;
    - ambiguous windows are excluded with a diagnostic;
    - fixed windows have zero openable area;
    - casement/sliding windows use a documented 50% openable assumption.

## Package 1 — Preserve project metadata

Files:

- `src/persistence/database.ts`
- `src/persistence/database.test.ts`

Confirmed defect: `saveProject()` replaces the complete Dexie row using a row builder that omits `starred`, `tags`, `notes`, and `viewState`.

Implement:

1. Add tests that create a row with all four fields populated.
2. Save and rename the project through production APIs.
3. Preserve row-owned metadata inside the existing revision-check transaction.
4. Document saves may update only document-owned fields, timestamps, name, and persisted revision.
5. Add a metadata-update-then-autosave regression.
6. Preserve current conflict behavior.

Done when all four fields survive save, rename, autosave, reload, and conflict checking.

## Package 2 — Real, non-destructive auto-backups

Files:

- `src/app/PlannerWorkspace.tsx`
- `src/exports/autoBackup.ts`
- `src/portable/projectArchive.ts`
- `src/exports/autoBackup.test.ts`
- relevant workspace integration test

Confirmed defects:

- raw JSON is written with `.floorplannito`;
- assets are omitted;
- rotation deletes every file with that extension, including manual exports.

Implement:

1. Generate backups through `createProjectArchive()`.
2. Change backup writing to accept a Blob or bytes, not JSON text.
3. Include all referenced assets, including title-block logos.
4. Rotate only exact application-owned names matching the generated backup grammar.
5. Never delete unknown, manual, or legacy files.
6. Preserve the 10-backup retention count.
7. Surface archive, permission, write, and rotation failures in the workspace.
8. Do not report success until the writable is closed.
9. Add a round-trip test: write an asset-bearing backup and import it through the normal archive validator.
10. Add a fixture containing manual `.floorplannito` files and prove they survive rotation.

Done when every new backup is normally importable with assets and no unrelated file can be removed.

## Package 3 — Snapshots, asset references, and ID remapping

Files:

- `src/exports/snapshots.ts`
- `src/state/documentStore.ts`
- `src/persistence/database.ts`
- `src/portable/projectArchive.ts`
- snapshot/database/archive tests

Confirmed defects:

- snapshots recursively serialize existing snapshots;
- restore replaces project identity and snapshot history;
- duplicate/import do not safely remap embedded snapshot or logo references;
- title-block logo assets are omitted from archive asset collection.

Implement:

1. Snapshot payloads must exclude the snapshot collection.
2. Add bounds:
   - 20 snapshots maximum;
   - 2 MiB maximum uncompressed payload per snapshot;
   - 8 MiB aggregate snapshot payload.
3. Validate and migrate parsed snapshot documents before use.
4. Restore content while preserving:
   - destination project ID;
   - current top-level snapshot history;
   - destination row metadata.
5. Centralize document/asset remapping used by duplicate and import.
6. Remap:
   - document ID;
   - asset metadata IDs;
   - background asset IDs;
   - `sheet.titleBlock.logoAssetId`;
   - snapshot IDs and embedded asset references.
7. Include logo-only assets in archive export/import.
8. Ensure duplicate/import is atomic when asset copying fails.
9. Normalize legacy recursively nested snapshots when read, without eagerly rewriting unrelated database rows.
10. Test restore, duplicate, archive import, logo-only assets, and repeated snapshots.

Done when snapshots grow linearly, restore preserves identity/history, and duplicated/imported snapshot projects save successfully.

## Package 4 — Freeze schema V1 and validate templates

Files:

- `src/domain/model.ts`
- `src/domain/migrations.ts`
- `src/domain/templates.ts`
- model/migration/template tests

Confirmed defects:

- V1 and current schemas are built from the same expanded schema factory;
- Demo Apartment furniture contains unsupported `ceilingHeight`.

Implement:

1. Restore an explicit frozen strict V1 schema matching the historical baseline.
2. Keep the current V2 schema independent.
3. Replace “legacy” tests generated from current defaults with literal frozen V1 fixtures.
4. Verify V1 rejects post-V1 fields such as curves, phases, roofs, and later collections.
5. Verify valid V1 fixtures migrate to current V2.
6. Remove invalid furniture properties from Demo Apartment.
7. Validate and persist every built-in template in tests.
8. Verify catalog references used by templates exist.

Do not create a new schema version unless compatibility genuinely requires it.

## Package 5 — Harden IFC and DXF

Files:

- `src/exports/ifcExport.ts`
- `src/exports/dxfExport.ts`
- `src/imports/dxf.ts`
- corresponding tests

### IFC fixes

1. Store IDs as integers internally and format `#n` in exactly one function.
2. Ensure declarations never contain `##`.
3. Allocate one unique ID per entity and relationship.
4. Correct IFC2x3 entity spelling, signatures, ownership relationships, placement relationships, and units.
5. Coordinates are metres; declare metres without a millimetre prefix.
6. Escape STEP apostrophes by doubling them and reject prohibited controls.
7. Add tests for:
   - duplicate IDs;
   - unresolved references;
   - `##`;
   - invalid signatures;
   - unit declaration;
   - names containing apostrophes/newlines.
8. Keep IFC UI hidden.
9. If an independent IFC validator is available locally, validate a representative file. Do not download tools silently.

### DXF export fixes

1. Build one unique layer set from emitted entities.
2. Write the exact layer count.
3. Ensure every entity layer has one declaration.
4. Encode/remove CR, LF, NUL, and group-stream controls from text values.
5. Use shared world-space door geometry for rotated, reversed, and curved walls.
6. Add independent parse-style tests for output structure.

### DXF import fixes

1. Preserve ordered group-code/value pairs; do not collapse repeated codes.
2. Correctly parse open and closed LWPOLYLINE vertices.
3. Parse `$INSUNITS` and convert supported units to metres.
4. Reject missing coordinates, NaN, Infinity, overflow, and unsupported section structures.
5. Parse only supported entities from `ENTITIES`; do not import block definitions as top-level geometry.
6. Reject or clearly report unsupported INSERT/block expansion.
7. Enforce:
   - 10 MiB source;
   - 500,000 group pairs;
   - 5,000 entities;
   - 50,000 points;
   - coordinates and span no greater than 100 km.
8. Keep DXF import UI hidden.

## Package 6 — Sheets, raster PDF, and CSV safety

Files:

- `src/exports/sheetExport.ts`
- `src/exports/schedules.ts`
- `src/ui/ExportDialog.tsx`
- related tests

Implement:

1. Stop stripping nested SVG roots with regex.
2. Parse generated SVG or expose a deliberate fragment API.
3. Handle XML declarations and parser failures.
4. Ensure sheet output has exactly one valid SVG/XML root.
5. Apply physical viewport scale consistently to plan, section, and elevation views.
6. Keep PDF raster-based and label it “Raster PDF”.
7. Preflight before canvas creation:
   - 16,384 maximum pixels per side;
   - 40 megapixels per page;
   - 120 megapixels aggregate;
   - 200 total viewport renders.
8. Reject over-budget exports before allocating the first canvas.
9. Clear canvas dimensions after each page.
10. Neutralize CSV formula cells beginning, after optional whitespace, with `=`, `+`, `-`, `@`, tab, or CR/LF.
11. Preserve genuinely numeric cells as numeric.
12. Add malformed SVG, A0 aggregate-budget, and formula-injection tests.

## Package 7 — Canonical room and face geometry

Files:

- `src/domain/rooms.ts`
- `src/geometry/faceExtraction.ts`
- `src/domain/entityEditability.ts`
- room/face tests

Implement:

1. Reconstruct room boundaries by connected endpoint traversal.
2. Do not assume each wall’s start vertex follows face order.
3. Correctly orient reversed and shared walls.
4. Include arc sweep geometry through deterministic bounded tessellation or oriented edge representation.
5. Reject open, disconnected, or branching boundary sets.
6. Remove orphaned rooms when their walls no longer form a valid face.
7. Preserve room metadata when a valid face is merely reordered.
8. Add rooms to editability handling.
9. Permit room label-position edits only; do not implement room geometry dragging.
10. For nested disconnected loops, model a non-overlapping face with holes if supported; otherwise return a clear unsupported diagnostic rather than overlapping rooms.
11. Add deterministic limits:
    - 1,000,000 wall-pair tests;
    - 100,000 intersections;
    - 100,000 derived nodes;
    - 200,000 half-edges/subsegments;
    - 10,000 faces.
12. Return a typed “too complex” result before large allocation. Never return partial geometry.
13. Add reversed-wall, shared-wall, arc-room, nested-loop, orphan, and crossing-grid tests.

## Package 8 — Topology and arc invariants

Files:

- `src/editor2d/topologyEditing.ts`
- `src/editor2d/draftingVerbs.ts`
- `src/state/documentStore.ts`
- `src/domain/model.ts`
- related tests

Implement:

1. Arc schema validation must require:
   - finite positive radius;
   - center distinct from endpoints;
   - equal endpoint radii within a documented scale-aware tolerance.
2. Nudge, duplicate, move, and array operations must translate arc center and endpoints together.
3. Preserve wall type and phase through split, trim, extend, chamfer, and fillet.
4. Reject joins of incompatible wall types/phases instead of choosing silently.
5. Extend topology mutations to atomically remove/update affected openings.
6. Preserve opening world position after split or wall reversal.
7. Preserve door hinge/swing world geometry when wall direction reverses.
8. Select the minor fillet sweep, never the complementary 270° arc.
9. Add table-driven tests over straight/arc, forward/reversed, with/without openings, including undo/redo.

Done when every mutation returns a schema-valid document and preserves semantic geometry.

## Package 9 — Spatial index, phases, and Canvas/SVG parity

Files:

- `src/geometry/spatialIndex.ts`
- `src/editor2d/snapping.ts`
- `src/editor2d/CanvasViewport.tsx`
- `src/editor2d/PlanEditor.tsx`
- `src/state/documentStore.ts`
- related tests

Implement:

1. Do not derive spatial-index cell size directly from arbitrary grid spacing.
2. Limit 4,096 cells per entity and 250,000 total buckets.
3. Put oversized entities in a bounded overflow collection that remains queryable.
4. Preserve curve data and the actual projected point in nearest-wall results.
5. Build intersection snap candidates from bounded nearby wall pairs.
6. Introduce one shared layer/phase visibility predicate.
7. Apply the binding phase matrix consistently to SVG, Canvas, openings, items, and every phase-capable entity.
8. Treat missing phase as `existing`.
9. Hide phase controls until all render/export paths pass parity tests.
10. When deleting a layer, remove every layer-owned collection, including rooms and guides, and sanitize dependent mappings.
11. Add Canvas rendering for room fills, room labels, guides, axes, hatches, plot-preview semantics, and phase styles.
12. Trigger Canvas redraw when background images load or fail.
13. Count generated arc/stair/hatch primitives when choosing SVG versus Canvas.
14. Add semantic parity tests that compare visible entity IDs/primitives across both paths.

## Package 10 — CAD, snapping, touch, and keyboard workflows

Files:

- `src/editor2d/drawingInput.ts`
- `src/editor2d/PlanEditor.tsx`
- unit tests
- new focused Playwright test

Implement:

1. Convert CAD coordinate and polar distances through display-unit parsing.
2. Explicit unit notation overrides project display units.
3. Use one resolved endpoint for preview, pointer commit, and Enter commit.
4. Active CAD input overrides pointer location when committing.
5. Clear CAD state after commit/cancel.
6. Pass the current drawing anchor into angle and extension snapping.
7. Track touch pointers by `pointerId`.
8. Compute pinch centroid/distance from active Pointer Events.
9. Remove all `targetTouches` logic.
10. Resolve Delete/Backspace against current state at event time.
11. When an SVG entity has focus, delete that entity directly rather than relying on asynchronous selection changes.
12. Never run destructive shortcuts while input, textarea, select, or contenteditable owns focus.
13. Implement a minimal keyboard-only drawing path using typed coordinates and Enter; Escape cancels.
14. Add tests for imperial coordinates/polar input, preview/commit equality, anchored snaps, pinch, focused deletion, and keyboard-only wall creation.

## Package 11 — Core 3D and glTF

Files:

- `src/editor3d/ThreeDView.tsx`
- optionally one small pure geometry module for testability
- related tests

Implement:

1. Define one transform:
   - plan X → Three X;
   - elevation → Three Y;
   - plan Y → negative Three Z.
2. Apply it consistently to walls, slabs, roofs, stairs, railings, beams, openings, and furniture.
3. Emit every bounded curved-wall segment with its own midpoint/tangent transform.
4. Ensure curved walls remain contiguous and complete.
5. Build permanent model geometry under one `modelRoot`.
6. Keep grid, measurements, camera helpers, clipping helpers, and controls outside `modelRoot`.
7. Export glTF from `modelRoot`, independent of camera/cutaway visibility.
8. Hide and remove reachable Walk and WebXR controls.
9. Remove now-dead implementation code if it causes lint errors.
10. Add geometry-bound and export-content tests.

## Package 12 — Sections, elevations, bounds, schedules, compliance

Files:

- `src/exports/sectionExport.ts`
- `src/exports/planExport.ts`
- `src/exports/schedules.ts`
- `src/domain/compliance.ts`
- related tests

Implement:

1. Section horizontal coordinates are signed distance along the section line.
2. Section vertical coordinates are model elevation.
3. Intersect finite element footprints with the finite cut plane/depth.
4. Subtract openings from cut wall geometry.
5. Preserve projected facade widths and depth ordering in elevations.
6. Add known-coordinate golden fixtures.
7. Plan bounds must include actual extents for every current entity type, including columns, beams, slabs, roofs, stairs, railings, markers, revision clouds, rotated backgrounds, and arc extrema.
8. Schedules use canonical measured room area, never `targetArea`.
9. Curved wall takeoff uses arc length, not chord length.
10. Compliance uses the binding methodology above.
11. Exclude ambiguous window-room associations with diagnostics.
12. Keep compliance UI hidden.

## Package 13 — PWA, Pro settings, and English-only mode

Files:

- `src/main.tsx`
- `public/sw.js`
- `src/pwa/registerSw.ts`
- `src/ui/SwUpdateBanner.tsx`
- `src/ui/ProBadge.tsx`
- `src/app/App.tsx`
- `src/state/proModeStore.ts`
- `src/i18n/**`
- related tests

Implement:

1. Register the service worker unless `VITE_PERFORMANCE_HARNESS === '1'`.
2. Generate or inject a build-time precache list containing app shell and hashed assets.
3. Precache it during install.
4. Remove automatic `skipWaiting()`.
5. Keep updates waiting until the user accepts.
6. Activate via a message from the update banner.
7. Reload once on `controllerchange`.
8. Delete only old app-owned caches.
9. Do not break active old clients that still need old lazy chunks.
10. Add production-build/offline/update lifecycle tests where supported.
11. Make ProBadge call a persisted project-setting API.
12. Implement independent profile default and nullable project override.
13. Do not write both settings from one toggle.
14. Keep locale-neutral helpers and persisted locale compatibility.
15. Do not expose a locale selector or claim localized UI.
16. Remove unused placeholder provider/import code if not needed for English-only mode.

## Package 14 — Capability audit and honest UI

Files:

- command/tool registries
- `src/ui/ExportDialog.tsx`
- `src/editor2d/PlanEditor.tsx`
- relevant app/UI files
- `ROADMAP_PROGRESS.md`

Implement:

1. Inventory every visible command and control.
2. A visible feature must have a reachable production handler, valid state mutation or output, and a behavioral test.
3. Hide/remove controls for Walk, WebXR, IFC, DXF import, snapshots, design options, compliance, incomplete sheet/section/elevation editors, dead P2.10 annotation tools, phase controls until parity is complete, and any schema/store-only entity creation workflow.
4. Keep fixed and tested DXF export, glTF, raster PDF, and existing supported workflows visible.
5. Do not implement giant missing product areas in this package.
6. Correct `ROADMAP_PROGRESS.md` statuses:
   - Done: reachable, correct, behaviorally tested.
   - Engine-only: safe underlying implementation, no supported UI.
   - Hidden/de-scoped: intentionally unavailable.
   - Backlog: not implemented.
   - Known defect: reachable but incorrect.
7. Remove “all roadmap scope delivered”.
8. Keep P2.8 backlog unless its complete phase matrix is implemented and exposed.
9. A row containing “deferred”, “placeholder”, or “follow-up” cannot remain Done.

## Package 15 — Lint, integration regressions, and release gate

1. Run `npm run lint` and fix every error and warning.
2. Do not disable rules globally or add blanket suppressions.
3. Remove unused/dead code where appropriate.
4. Stabilize React hook dependencies correctly.
5. Add cross-boundary regressions for:
   - metadata save/reopen;
   - backup archive with assets;
   - snapshot restore/duplicate/import;
   - Canvas/SVG phase parity;
   - imperial keyboard drawing;
   - IFC/DXF/sheet structure;
   - production SW registration and offline reload;
   - every still-visible advanced control.
6. Run the full final gate:

   ```sh
   npm run lint
   npm run typecheck
   npm run test:unit
   npm run build
   npm run test:e2e
   git diff --check
   ```

7. Inspect `git status --short`, `git diff --stat`, and the complete `git diff`.
8. Confirm `.opencode/`, `ROADMAP.md`, secrets, build debris, and unrelated user files were not changed or staged.

## Final response

Report:

1. Outcome first.
2. Packages completed.
3. Important files changed.
4. Exact verification commands and results, including test counts.
5. Any package not completed and the concrete blocker.
6. Features hidden/de-scoped.
7. External IFC/DXF validation performed or explicitly not performed.
8. Remaining risks only when evidence supports them.

Do not claim the repository is ready unless every final gate passes.
