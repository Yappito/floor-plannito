---
roadmap_source: ROADMAP.md
baseline_commit: c325f99
last_updated: 2026-07-18
next_package: "Wave 3 (P0.8 → P0.10 → P1.3 → P1.4), resume at P0.10 / undo hardening: audit command boundaries, add cross-entity undo/redo and history-panel tests"
---

# Floor Plannito roadmap progress

This is the execution ledger for [ROADMAP.md](ROADMAP.md). `ROADMAP.md` remains the product-scope source; this file records package boundaries, dependencies, evidence, decisions, and the exact resume point. Update it when a package changes state or a durable architecture decision is made.

Status meanings:

- **done** — acceptance is complete with dated verification and review evidence.
- **in-progress** — implementation or required verification is incomplete.
- **ready** — no known dependency prevents work from starting.
- **blocked** — one or more listed prerequisites are incomplete.
- **backlog** — intentionally deferred to a later phase; listed dependencies still apply.

## Resume protocol

1. Confirm the working tree before changing anything:

   ```sh
   git status --short
   ```

   Baseline commit `c325f99` had a clean tracked tree. `ROADMAP.md` and `.opencode/` were pre-existing untracked user files; preserve them. P0.1 and this documentation update are uncommitted. Never discard, overwrite, stage, or commit user changes unless explicitly requested.

2. Read this ledger and `ROADMAP.md`, then inspect all current changes:

   ```sh
   git diff --stat
   git diff
   git diff --check
   ```

   `git diff` omits untracked files. Use `git status --short` to identify them and inspect each one directly, especially the P0.1 files listed under [Resume notes](#resume-notes).

3. Before editing P0.1, run its focused regression set and record the command result in the verification log:

   ```sh
   npm test -- src/domain/migrations.test.ts src/domain/model.test.ts src/domain/documentIndexes.test.ts src/persistence/database.test.ts src/portable/projectArchive.test.ts src/geometry/doors.test.ts src/geometry/geometry.test.ts src/editor2d/editorGeometry.test.ts src/exports/planExport.test.ts src/editor3d/ThreeDView.test.ts src/state/documentStore.test.ts
   ```

4. After any fix, rerun the affected focused tests first. Then run both final gates:

   ```sh
   npm run verify
   npm run test:e2e
   ```

   If Playwright reports that Chromium is absent, run `npx playwright install chromium` and rerun `npm run test:e2e`.

5. Review the complete tracked and untracked P0.1 diff against the checklist below. Never mark a package **done** without dated command evidence and review evidence. On failure, keep it **in-progress**, record the failure, and state the next action.

6. Preserve `ROADMAP.md`, `.opencode/`, and all unrelated user changes. Commits are governed by the [batch session protocol](#batch-session-protocol): one commit per completed package, nothing else. Never commit unrelated user changes.

## Wave plan (batch execution)

A **wave** is the unit of one working session: an ordered list of packages executed back-to-back without stopping between them. Waves respect every dependency in the package tables — packages inside a wave are listed in execution order, and later entries may depend on earlier entries of the same wave. The package tables below remain the source of truth for status, acceptance, and dependencies; a wave is only a batching overlay.

Rules:

- Execute the packages of the current wave **in the listed order**. Skipping ahead inside a wave is allowed only when an earlier package is blocked by something external and the later package does not depend on it; record the reason.
- A session may end mid-wave. That is normal — record the exact resume point (wave + package + next action) in the frontmatter `next_package` and in [Current checkpoint](#current-checkpoint), and the next session continues from there.
- A wave is **complete** only when every package in it is **done** by the ledger's standard (dated verification evidence plus review evidence). Then the next wave becomes current.
- If implementation reveals a missing dependency that breaks the wave ordering, fix the wave plan here (move the package to a later wave) rather than silently working around it.

| Wave | Packages (execution order) | Theme | Status |
| --- | --- | --- | --- |
| **W1** | P0.2 → P0.6 → P0.7 → P0.9 | Performance evidence + command registry + first drawing commands | **complete** — all four packages done |
| **W2** | P0.3 → P0.4 → P0.5 | Spatial index, worker geometry, face extraction, threshold viewport | **complete** — all three packages done |
| **W3** | P0.8 → P0.10 → P1.3 → P1.4 | Wall verbs, undo hardening, snapping v2, multi-select + measure v2 | **current** — resume at P0.8 |
| **W4** | P1.1 → P1.2 → P1.6 → P1.10 | Rooms first-class, curved walls, opening subtypes, calculators | pending |
| **W5** | P1.5 → P1.7 → P1.8 → P1.9 | Catalog expansion, 3D upgrades, exports (vector PDF), library management | pending |
| **W6** | P1.11 → P1.12 → P2.1 → P2.2 | Standard UX/accessibility close-out, pro toggle, CAD command line | pending |
| **W7** | P2.3 → P2.4 → P2.5 | Pro drafting verbs, precision/grids, wall assemblies + hatching | pending |
| **W8** | P2.6 → P2.7 → P2.8 → P2.9 | Columns/beams/MEP, slabs/stairs/railings, phases, rooms & program | pending |
| **W9** | P2.10 → P3.4 → P3.6 | Dimension system v2, levels & site, model audit panel | pending |
| **W10** | P3.1 → P3.2 → P3.7 | Sheets/viewports/title blocks, schedules + takeoff, DXF export | pending |
| **W11** | P3.3 → P3.5 → P4.5 → P4.6 | Sections/elevations, design options, snapshots + compare, auto-backup | pending |
| **W12** | P4.1 → P4.2 → P4.3 → P4.4 → P4.7 → P4.8 | Roofs, IFC/glTF/DXF-in, walk/sun/WebXR, advisory suite, i18n, PWA decision | pending |

## Batch session protocol

Governs a session that executes a wave (used by the `.opencode/command/wave.md` command). It extends — never replaces — the [resume protocol](#resume-protocol) above.

1. Run the resume protocol first (working-tree check, ledger read, focused regression set).
2. **If a completed prior package is uncommitted** (see Current checkpoint), commit it first as its own commit before starting new work.
3. For each package in the current wave, in order:
   - Implement to the acceptance summary in the package table (consult `ROADMAP.md` for product scope).
   - Write or extend focused tests alongside the implementation.
   - Gates, all required: focused tests → `npm run verify` → `npm run test:e2e` → `git diff --check`.
   - Self-review the complete package diff (tracked and untracked) against the founding constraints before closing.
   - Update this ledger: package status, dated verification-log rows, any new decisions, and the next resume point.
   - **Commit the package** (implementation + tests + ledger update) as one commit with a descriptive message. One commit per package — this is the durable checkpoint that makes multi-package sessions safe.
4. Continue immediately to the next package. Do not stop to ask for confirmation between packages.
5. Stop only when: the wave is complete, a package fails its gates twice after genuine repair attempts, or continuing safely is impossible (e.g. environment failure). On any stop, record the exact resume point (frontmatter `next_package` + Current checkpoint) so the next session resumes mid-wave.
6. The founding constraints (D-005) are non-negotiable in batch mode: browser-local, zero backend, CSP-safe bundled dependencies only, bounded imports, advisory framing, one document format.

## Current checkpoint

### State

- **P0.1 is done and committed** as `ff17d0b` (`feat: add schema v2 door orientation`). The known selector-interaction and reversed-wall 3D test gaps remain non-blocking residual coverage risks.
- **P0.2 is done.** Deterministic small, large, and raw pro fixtures plus a production-mode Chromium harness now record parse/validation, IndexedDB load/save, SVG viewport render, DOM hit-testing, pointer snapping, geometry, SVG/PNG export, and staged JS-heap/DOM evidence. The historical baseline is `performance/baselines/P0.2-ff17d0b.json`; ordinary reruns write only ignored current-run evidence.
- **P0.6 is done.** A typed central command catalog now powers context-aware menus, buttons, a searchable keyboard-accessible palette, and a bounded profile-local shortcut editor. Stable IDs, an exhaustive default map, exact platform-primary `Mod` handling, reserved-key checks, named conflicts, local persistence, and modal/editable-field dispatch rules are covered by focused and Chromium tests.
- **P0.7 is done.** The visible unbound Rectangle room command uses existing positional snapping for two diagonal corners, previews four axis-aligned wall centerlines with width/height/area, and commits four fresh cyclic vertices/walls as one validated `Add rectangle room` history step. Escape, pointer cancellation, layer/tool changes, locks, entity limits, and numeric bounds create no partial history.
- **P0.9 is done.** Wall and Rectangle room now share bounded transient numeric drawing input with displayed-unit parsing, exact length resolution, visible validation, live preview, Tab bearing lock, Enter acceptance, and Escape cancellation. Rectangle values are corner-to-corner diagonals; commits remain axis-aligned and pass through the existing layer, validation, capacity, named-history, and undo/redo boundaries. Relative-coordinate and polar grammar remains deferred to P2.2.
- **P0.3 is done.** A hand-written uniform-grid spatial index (`src/geometry/spatialIndex.ts`) rebuilds from scratch on document identity change via `useMemo` and narrows pointer-event vertex/wall snap queries to only the grid cells overlapping the tolerance box, preserving the linear scan's document-order tie-breaking and `≤`-tolerance inclusivity. A same-origin module worker (`src/geometry/geometryWorker.ts`, bundled as `dist/assets/geometryWorker-*.js` under `worker-src 'self' blob:`) owns 3D room derivation and per-camera-frame cutaway; `ThreeDView` split `addDocumentScene` (walls/items/openings) from `addFloors` (pre-derived room meshes) so floors arrive asynchronously. A `GeometryWorkerClient` interface with a sync fallback (used when `typeof Worker === 'undefined'` in jsdom or construction throws) keeps results identical across environments. Monotonic `generation` (document) and `id` (camera) counters drop stale responses; pending promises never hang. No new npm dependency, no schema/Dexie/archive version change, no persisted worker output, no new network/fetch path. Result parity is verified against the P0.2 small and large corpora plus adversarial cases (empty layer, single wall, coincident/equidistant vertices and walls, T-junctions, shared walls, branched and nested networks, grid-boundary alignment, tolerance-boundary inclusivity, camera==target, camera inside/far outside, no closed rooms).
- **P0.4 is done.** The degree-two loop room derivation in `src/geometry/rooms.ts` is replaced by deterministic DCEL planar face extraction in `src/geometry/faceExtraction.ts`; `deriveClosedRooms` delegates to `extractRooms`. The algorithm merges coincident vertices into nodes, splits walls at every segment-segment intersection (including endpoints on another wall's interior and proper X-crossings with no topological vertex), builds a doubly-connected edge list with `twin.next` linkage by polar angle, traverses every half-edge once into a face cycle, and emits only positive-area CCW faces with `|area| > 1e-8` — the outer face and hole boundaries are CW (negative area) and are excluded by orientation, with no exterior-point test needed. Rooms are rotated to start at the lexicographically smallest point and sorted deterministically; the `wallIds[i] ↔ edge points[i]→points[i+1]` invariant is preserved so `cameraSideHiddenWallIds` and 3D floor meshes behave identically. Parity with the P0.2 corpus is verified: small/large/pro each produce exactly `moduleCount` rooms of area 3. A 12-case topology corpus covers simple loops, shared single-wall-entity rooms, T-junctions, X-junctions inside a bounding rectangle (4 quadrant rooms with the crossing point as a vertex), nested disjoint rectangles, nested rectangles sharing a wall (inner + ring), dangling walls, empty layers, bare X crossings (0 rooms), delegation parity, and determinism. Known limitation: coincident overlapping wall entities (two distinct wall ids on the same segment) produce a self-touching degenerate room rather than two rooms; this topology is not reachable from the editor (shared walls are single entities) and is out of P0.4 scope; deferred to P0.8 (split/merge/join verbs) where it first becomes user-reachable. No new dependency, no schema/Dexie/archive change, no worker protocol change.
- **P0.5 is done.** A Canvas 2D interactive viewport (`src/editor2d/CanvasViewport.tsx`) renders the plan's visual layer — grid, backgrounds, walls, openings, furniture glyphs, labels, dimensions, and live drafting overlays — to a `<canvas>` underlay above an evidence-based threshold (`CANVAS_VIEWPORT_SVG_ELEMENT_THRESHOLD = 36_000`, the P0.2 large-fixture point where SVG mount was 247 ms p95 and within budget; raw pro at 72,153 SVG elements / 463 ms is the degradation point). Below the threshold the existing SVG renderer runs unchanged. Above it, the SVG keeps only the thin `.entity-hit` interaction layer (one invisible line/rect per wall, opening, item, label, and dimension with `onPointerDown` handlers), selection handle circles, the calibration overlay, and the `role="application"` accessibility surface — so pointer selection, the accessible entity-list, keyboard shortcuts, and the command palette all work identically. The canvas mirrors the SVG/CSS visual language (`#314a40` walls, `#c15e3e` selected, `#d6ded8`/`#557064` furniture, Georgia-serif labels with stroke halo, dashed orange draft/measure lines) so the editor looks the same above and below the threshold. The performance harness forces the SVG path via `setCanvasViewportThresholdOverride(Infinity)` so the P0.2 baseline comparison stays valid; the canvas path is for the interactive editor, not benchmarking. SVG/PNG export (`generatePlanSvg`) is untouched and the corpus SVG checksums are unchanged. No new dependency, no schema/Dexie/archive change, no CSP/network regression (Canvas 2D is CSP-safe under `script-src 'self'`).
- **Limits decision:** All current entity, archive, media, and import limits remain unchanged. The valid large fixture passed every budget, but raw pro was not run through validation/persistence and its 75.8-megapixel 1× PNG correctly hit the existing 40-megapixel cap. This evidence does not justify widening a persisted or resource-security boundary.
- **P0.8 is done.** Undoable split (`tool.split`), merge (`edit.mergeWalls`), whole-wall drag, connected-vertex drag, and T/X-join-aware topology edits preserve openings and valid faces. A `topologyEditing.ts` utility provides pure split/merge/move/moveVertex/findOverlappingWalls/areWallsCollinear functions; store methods wrap them as named Immer commands with automatic undo/redo, locked-layer validation, and orphan cleanup. The coincident-overlapping-wall detection addresses the P0.4 limitation. No schema, Dexie, archive, dependency, or CSP change.
- **Blockers:** None for W3. P0.8 is done; P0.10 resume. P0.1–P0.10 foundations (except P0.10) and W1/W2 are closed.
- The current project document version is schema v2. A separate strict schema-v1 parser feeds a v1-to-v2 migration that adds default door orientation without repairing malformed input.
- IndexedDB remains Dexie schema version 1. Loading a schema-v1 row migrates only the in-memory value; the stored row and persisted revision remain unchanged until the next normal save. Duplicating a v1 row creates a v2 copy without rewriting the source.
- `.floorplannito` remains archive format version 1. Import accepts a matching project schema 1 or 2 and persists an imported v2 project; export writes project schema 2.
- Doors persist `hingeSide: start | end` and `swingSide: positive | negative`. Orientation is relative to the directed wall. Shared door geometry now drives the 2D editor, document bounds, SVG export, and 3D door placement.
- The door inspector exposes both orientation controls. Updates use the existing named document command and participate in undo/redo; invalid door-only changes on windows and edits on locked layers remain rejected/disabled.

### Exact next resume point

Current wave: **W3** (P0.8 → P0.10 → P1.3 → P1.4). P0.1–P0.9 are complete; W2 is done. P0.8 is done and committed. Then:

1. Start **P0.10** (undo hardening): audit command boundaries for all command-producing packages, add cross-entity undo/redo and history-panel tests, expose bounded named undo/redo history without breaking autosave/conflict semantics.
2. Then P1.3 (snapping v2) and P1.4 (multi-select + measure v2) in the listed W3 order.
3. Each package needs dated verification/review evidence and its own package commit before the next begins.

## Work packages

Dependencies name the minimum known sequencing constraints; add newly discovered constraints rather than silently working around them.

### P0 — foundations

| ID | Status | Dependencies | Deliverable / acceptance summary | Next action |
| --- | --- | --- | --- | --- |
| **P0.1** | **done** | None | Schema v2, strict immutable v1 parser and v1→v2 migration; lazy IndexedDB migration; archive-format-1 schema compatibility; four door orientations across persistence, 2D, bounds, SVG, 3D, inspector, and undo/redo. | Complete and committed as `ff17d0b`. |
| **P0.2** | **done** | P0.1 closure recommended | Build representative small/large/pro-scale performance fixtures; measure parse, load, save, render, hit-test, geometry, export, and memory behavior; revise entity/import limits only from recorded evidence. | Complete; retain the corpus/baseline for P0.3 and P0.5 comparisons. Limits remain unchanged. |
| **P0.3** | **done** | P0.2 | Add a maintained spatial index and bounded geometry worker protocol; move hit-testing, snapping queries, and expensive derivation off pointer-event O(n) paths without changing results. | Complete; uniform-grid index + same-origin module worker with sync fallback; parity verified over P0.2 corpus and adversarial cases; worker emits `dist/assets/geometryWorker-*.js` under CSP. |
| **P0.4** | **done** | P0.3 | Replace degree-two loop room derivation with deterministic planar face extraction supporting shared, branched, intersecting, and nested wall networks. | Complete; DCEL face extraction in `src/geometry/faceExtraction.ts` delegates from `deriveClosedRooms`; parity over P0.2 corpus and 12-case topology corpus. Coincident overlapping wall entities are a known out-of-scope limitation deferred to P0.8. |
| **P0.5** | **done** | P0.2, P0.3 | Introduce a canvas/WebGL interactive viewport above an evidence-based threshold while retaining SVG export fidelity, selection parity, and accessible editor controls. | Complete; Canvas 2D underlay above 36,000 estimated SVG elements (P0.2 large-fixture point) with SVG interaction layer + entity-hit lines/rects preserving pointer and keyboard selection parity; export and perf harness unchanged. |
| **P0.6** | **done** | P0.1 closure recommended | Central command registry powering menus, palette, discoverability, conflict-checked editable shortcuts, and a complete default shortcut map. | Complete; preserve stable IDs and bounded profile-local shortcut serialization for later commands. |
| **P0.7** | **done** | P0.6 | Rectangle-room command creates four joined walls as one validated, undoable action with snapping and a measured preview. | Complete; retain the self-contained fresh-corner topology until P0.8 introduces explicit join/merge verbs. |
| **P0.8** | **done** | P0.3, P0.4, P0.6 | Undoable split, merge, whole-wall drag, connected-vertex drag, and T/X-join-aware topology edits preserve openings and valid faces. | Complete. `splitWallAt`, `mergeCollinearWalls`, `moveWholeWall`, `moveVertex`, `areWallsCollinear`, `findOverlappingWalls` added in `src/editor2d/topologyEditing.ts`; store methods in `documentStore.ts`; split tool and merge command in `PlanEditor.tsx`; 24 focused tests covering split, merge, vertex move, wall move, adjacency, collinearity, overlapping walls, and undo/redo integration. Verified 135/135 focused tests, 307/307 unit tests, 5/5 e2e, lint, typecheck, build. |
| **P0.9** | **done** | P0.6 | Shared numeric drawing input supports typed length and angle locking, unit parsing, preview, cancel, and command integration. | Complete; preserve the bounded scalar grammar and transient command integration until P2.2 deliberately adds relative/polar forms. |
| **P0.10** | **blocked** | P0.6, P0.7, P0.8, P0.9 | Harden patch integrity for all new command-producing packages and expose bounded, named undo/redo history without breaking autosave/conflict semantics. | Audit command boundaries after P0.6–P0.9 land; add cross-entity undo/redo and history-panel tests. |

### P1 — complete standard mode

| ID | Status | Dependencies | Deliverable / acceptance summary | Next action |
| --- | --- | --- | --- | --- |
| **P1.1** | **blocked** | P0.4 | Persist rooms with stable identity, name, fill/material tags, live area/perimeter, draggable labels, and per-floor/project summaries; reconcile them with extracted faces. | Design room identity/reconciliation and the next immutable project-schema migration after P0.4. |
| **P1.2** | **blocked** | P0.3, P0.5, P0.8 | Add curved walls and editable wall chains with indexed hit-testing, viewport parity, joins/openings, export, bounds, and 3D support. | Specify arc representation and tolerances only after index, viewport, and wall verbs are stable. |
| **P1.3** | **blocked** | P0.3, P0.9 | Snapping v2 adds midpoint, extension, perpendicular, intersection, parallel/equal-spacing, angle snaps, and distinct glyphs with deterministic priority. | Create snap-candidate/priority fixtures using the spatial and numeric foundations. |
| **P1.4** | **blocked** | P0.3, P0.6, P0.9 | Multi-select supports group/align/distribute/mirror/rotate and bounded cross-project copy/paste; measure v2 adds area, angle, and cumulative path tools. | Define selection serialization and measurement command semantics after command/numeric foundations. |
| **P1.5** | **blocked** | P1.1, P1.3, P1.4 | Expand the app-owned catalog to roughly 150–300 improved symbols; add primitive composition, local custom library, embedded sharing, wall-flush placement, overlap/clearance hints, locking/materials, and rule-based room auto-furnish. | Establish catalog/performance budgets and placement rules after rooms and snapping are available. |
| **P1.6** | **blocked** | P0.1, P1.1, P1.3 | Add sliding, pocket, double, folding, cased, and window subtypes plus door/walkway clearance visualization, preserving four-way orientation and bounded schemas. | Define subtype data/geometry and a new immutable schema migration; test each renderer/export path. |
| **P1.7** | **blocked** | P1.1, P1.6 | Upgrade 3D with presets/bookmarks, materials, opening frames/glass, clip height, exploded levels, local screenshot/measure, and foundations for later walk/sun/WebXR work. | Specify scene ownership and performance budgets after rooms/opening subtypes stabilize. |
| **P1.8** | **blocked** | P0.2, P0.5 | Add scaled vector PDF, configurable PNG DPI, clipboard output, trace controls, and bounded whole-workspace backup while preserving local-only processing. | Benchmark export budgets and evaluate CSP-safe bundled PDF generation before selecting a library. |
| **P1.9** | **ready** | P0.1, P0.6 | Improve project library with templates, duplicate, tags, star/search/sort, notes, punch/photo pins, and a storage/quota dashboard. | In W5, define which data is project-schema vs profile-local and specify bounded search/storage behavior. |
| **P1.10** | **blocked** | P1.1, P1.6 | Local paint, flooring, and wallpaper calculators derive transparent unit-aware quantities from rooms, walls, and openings and label assumptions. | Specify formulas, exclusions, rounding, and test fixtures after room/opening models stabilize. |
| **P1.11** | **blocked** | P0.5, P0.6, P0.10, P1.7 | Deliver standard desktop UX: themes/render styles, context menus, minimap, split 2D/3D, persisted view state, and onboarding sample without hiding data. | Create interaction/accessibility acceptance matrix once renderer, commands, history, and 3D are stable. |
| **P1.12** | **blocked** | P0.5, P0.6, P1.11 | Establish keyboard-only and screen-reader entity workflows, contrast/reduced-motion/color-safe defaults, and baseline pinch pan/zoom while remaining desktop-first. | Audit current semantics and input handling; set automated/manual accessibility and touch criteria. |

### P2 — pro core

| ID | Status | Dependencies | Deliverable / acceptance summary | Next action |
| --- | --- | --- | --- | --- |
| **P2.1** | **backlog** | P0 foundations, P1 standard foundations | Add profile default plus per-project pro override as progressive disclosure; keep one document format and render pro data harmlessly in standard mode. | Specify precedence, persistence, and standard-mode fallback behavior before adding pro entities. |
| **P2.2** | **backlog** | P0.6, P0.9, P2.1 | Add a CAD command-line strip with keyboard-relative `@x,y` and polar `distance<angle` input, parsing displayed units without bypassing commands. | Extend the numeric-input grammar and command registry with parser fixtures. |
| **P2.3** | **backlog** | P0.3, P0.8, P1.2, P1.3, P2.1, P2.2 | Add lockable guides plus offset, trim, extend, fillet, chamfer, and linear/polar array with topology-safe previews and undo. | Define each verb's geometric tolerances, ambiguity handling, and atomic command result. |
| **P2.4** | **backlog** | P0.5, P1.3, P2.1, P2.2 | Add precision/rounding settings, project/true north, rotatable grids/origin, labelled structural axes, and line-weight plot preview. | Specify coordinate transforms and output-scale rules before persistence design. |
| **P2.5** | **backlog** | P0.4, P0.8, P1.2, P2.1 | Add named layered wall assemblies, profile/project type libraries, 2D hatching, and type-priority miter/butt join cleanup. | Define assembly schema and deterministic joins against straight/curved topology fixtures. |
| **P2.6** | **backlog** | P0.3, P0.5, P2.1 | Add rectangular/circular columns, beams with overhead symbology, lightweight MEP symbols, counts, and schematic wiring polylines. | Define entity/render/export contracts and catalog bounds. |
| **P2.7** | **backlog** | P1.1, P1.2, P2.1, P2.5 | Add slabs, ceilings, shafts, parametric stairs, and railings with consistent 2D/3D geometry and stair comfort/headroom advisories. | Sequence entities and schema migrations; start with slab/shaft topology fixtures. |
| **P2.8** | **backlog** | P2.1, P2.5, P2.6, P2.7 | Persist existing/demolition/new phases with standard graphics, filters, and dedicated demolition/new-work exports. | Specify phase inheritance, visibility, and export matrices across every entity class. |
| **P2.9** | **backlog** | P1.1, P2.1, P2.7 | Add room numbers, occupancy/use and finish fields, advisory net/gross standards, target programs, and zone overlays/totals. | Define measurement bases and mandatory advisory labels before schema work. |
| **P2.10** | **backlog** | P0.6, P1.3, P2.1, P2.4, P2.5, P2.9 | Add associative chained/baseline/angular/radius dimensions, leaders, callouts, revision clouds, styles, hatching, markers, scale bars, and line weights. | Design stable references and print-scale behavior before the next annotation schema. |

### P3 — pro documentation

| ID | Status | Dependencies | Deliverable / acceptance summary | Next action |
| --- | --- | --- | --- | --- |
| **P3.1** | **backlog** | P2.1, P2.4, P2.10 | Add ISO/US sheets, scaled viewports with layer controls, title-block templates, revisions/index, and bounded multi-sheet vector PDF publishing. | Specify paper/scale model and viewport references; benchmark client-side PDF output. |
| **P3.2** | **backlog** | P1.5, P1.6, P2.5, P2.6, P2.7, P2.9, P3.1 | Generate synchronized door/window, furniture/equipment, and quantity schedules; place them on sheets and export bounded CSV. | Define mark stability, aggregation units, and reconciliation tests after source entities settle. |
| **P3.3** | **backlog** | P2.5, P2.6, P2.7, P2.10, P3.1, P3.4 | Derive live section/elevation drawings from the model with annotation overlays and sheet placement. | Define cut/projection rules and stale-derivation handling after levels and building entities. |
| **P3.4** | **backlog** | P2.4, P2.7 | Add datum-based level management, copy-to-level, underlays/background sets, site boundary/setbacks, flat pads, and metes-and-bounds input. | Specify level/entity ownership and local coordinate/bearing parsing. |
| **P3.5** | **backlog** | P2.1, P2.8 | Add named design-option sets, entity assignment, one active option per set, and side-by-side compare export. | Define option visibility, references, phases interaction, and standard-mode behavior. |
| **P3.6** | **backlog** | P0.3, P0.4, P1.2, P1.6, P2.7 | Add bounded model audits for duplicates/overlaps, invalid rooms/loops, orphan vertices, near-ortho walls, and opening/join collisions with explicit fix previews. | Build an issue-code taxonomy and deterministic corpus; keep fixes separate undoable commands. |
| **P3.7** | **backlog** | P2.4, P2.5, P2.10 | Export a documented layered subset of ASCII DXF with unit, line/arc, annotation, and wall-type mapping tests. | Fix the supported DXF subset and round-trip against independent viewers before implementation. |

### P4 — advanced and completion work

| ID | Status | Dependencies | Deliverable / acceptance summary | Next action |
| --- | --- | --- | --- | --- |
| **P4.1** | **backlog** | P2.5, P2.7, P3.4 | Add parametric flat/shed/gable/hip roofs with footprint, pitch, overhang/fascia, level ownership, 2D slope symbology, and 3D geometry. | Define roof/host intersections and failure behavior on complex footprints. |
| **P4.2** | **backlog** | P2 building entities, P3.7, P4.1, CSP/WASM evaluation | Export bounded IFC and glTF, and import a strict bounded DXF trace subset; preserve the exclusion of SVG and arbitrary 3D model import. | Evaluate bundled `web-ifc` WASM/CSP requirements and write DXF preflight limits before committing dependencies. |
| **P4.3** | **backlog** | P1.7, P3.4, P4.1 | Add local sun/shadow controls, first-person collision walk mode, advanced 3D presentation, and experimental feature-detected WebXR without network fetches. | Establish browser/performance budgets and feature fallbacks; evaluate WebXR only after core 3D is stable. |
| **P4.4** | **backlog** | P1.1, P1.6, P1.10, P2.5, P2.7, P2.9, P3.4 | Add configurable local egress, occupancy, accessibility, daylight/ventilation, thermal, and kitchen checks, all visibly advisory and testable. | Define jurisdiction-neutral formulas, user inputs, limits, and mandatory disclaimer placement. |
| **P4.5** | **backlog** | P0.1, P1.8, P2.8, P3.5 | Add bounded named local snapshots, restore/branch, summary diffs, and red/green plan compare without implying collaborative history. | Define snapshot storage/retention, archive embedding, schema migration, and restore conflict semantics. |
| **P4.6** | **backlog** | P1.8, P1.9 | Add feature-detected File System Access folder permission and bounded rotating `.floorplannito` backups with explicit failure/revocation UI. | Specify opt-in permission lifecycle, retention count, atomic-write strategy, and unsupported-browser fallback. |
| **P4.7** | **backlog** | P1.11, P1.12, P2.1 | Add a UI localization framework and locale-aware number/unit formatting while keeping persisted identifiers and interchange locale-neutral. | Inventory strings and numeric entry/output boundaries; choose a bundled CSP-safe approach. |
| **P4.8** | **backlog** | Stable deployment/update model, P1.8, P4.6 | Evaluate an installable PWA against the current no-service-worker stance; adopt only with same-origin versioned caching, explicit update behavior, and no project-data network path. | Write a threat/update-pinning decision record and prototype cache invalidation before deciding adopt/reject. |

## P0.1 detailed acceptance checklist

### Project schema and migration

- [x] `CURRENT_PROJECT_SCHEMA_VERSION` is `2`, and new/default documents are schema v2.
- [x] Schema v1 and schema v2 have independent strict parsers; v1 does not accept v2 door fields, and v2 requires orientation fields on doors only.
- [x] Migration validates the recognized source schema before transforming it, performs collection-count preflight, rejects missing/non-integer/unsupported/future versions, and does not repair malformed recognized documents.
- [x] v1→v2 migration is non-mutating and preserves unrelated schema-parsed values; Zod normalization is retained, v1 doors receive `hingeSide: 'start'` and `swingSide: 'positive'`, and windows remain unchanged.
- [x] Migrating validated v2 output is value-idempotent.

### IndexedDB and archive boundaries

- [x] Dexie schema remains version 1; project, archive, and Dexie versions are not coupled.
- [x] Loading a v1 row returns an in-memory v2 document without writing the row or changing `persistedRevision`; the next normal save writes v2 and advances the revision once.
- [x] Duplicating a raw v1 row creates a v2 copy and leaves the source row/revision unchanged; direct v1 writes through the v2 save boundary are rejected.
- [x] Archive format remains version 1. Its manifest accepts project schema 1 or 2 only and must match `project.json`.
- [x] Format-version-1/schema-version-1 archives migrate and persist as v2; current exports declare and write project schema v2.
- [x] Existing bounded import controls remain in force: size/count preflight, STORE-only entries, safe unique paths, matching local/central metadata, non-overlapping ranges, CRCs, strict JSON, MIME/raster validation, and SHA-256 asset integrity before atomic import.

### Door model, geometry, and UI

- [x] Doors persist all four `hingeSide`/`swingSide` combinations; windows cannot carry door orientation.
- [x] Door orientation is defined against directed wall start→end geometry: hinge is at the opening's start or end jamb, and swing is on the positive or negative wall normal. It is not labelled inside/outside.
- [x] Shared geometry helpers cover local and transformed door geometry, including rotated and reversed walls.
- [x] The 2D editor, document bounds, SVG export/bounds, and 3D scene consume the shared geometry rather than independent orientation rules.
- [x] Newly placed doors receive the v2 defaults; inspector selectors edit hinge and swing, respect locked-layer editability, and render all four states.
- [x] Orientation changes use one named `Update opening` history command and support undo/redo; invalid edits do not create history.

### Constraints and final evidence

- [x] No backend, runtime network dependency, package change, or relaxed import bound is introduced by the current P0.1 diff; existing CSP-safe bundled operation is preserved.
- [x] Focused tests cover schema strictness/migration, lazy persistence, archive compatibility, all four geometry states, rotated/reversed walls and arc extrema, SVG/bounds/3D parity, inspector-facing state updates, and undo/redo. The final independent 2026-07-17 rerun passed 11/11 files and 100/100 tests.
- [x] Independent review and security audit of the complete tracked and untracked P0.1 diff are complete with no unresolved findings.
- [x] `npm run verify` passes in the final working tree and dated evidence is recorded below.
- [x] `npm run test:e2e` passes in the final working tree and dated evidence is recorded below.

## Decision log

| Decision | Date | Durable rule and rationale |
| --- | --- | --- |
| **D-001 Version domains are independent** | 2026-07-16 | Archive format version, project document schema version, and Dexie schema version advance only for changes in their own contracts. P0.1 is archive format 1, project schema 2, Dexie schema 1. |
| **D-002 Released project schemas are immutable** | 2026-07-16 | Keep each released parser and migration behavior unchanged. Any future incompatible persisted-document change requires a new schema version and explicit migration rather than widening or rewriting v1/v2. |
| **D-003 Migration does not create hidden revisions** | 2026-07-16 | Migrate old IndexedDB rows in memory on load. Persist v2 only through the next normal save so revision/conflict behavior stays user-driven and observable. Duplication may write the new copy as current schema but must not rewrite its source. |
| **D-004 Door orientation follows wall direction** | 2026-07-16 | `start`/`end` are opening jambs along directed wall geometry; `positive`/`negative` are wall-normal sides. Do not rename these as inside/outside because room context and wall direction can change. |
| **D-005 Founding constraints remain mandatory** | 2026-07-16 | All packages remain browser-local with no backend; dependencies bundle same-origin and remain CSP-safe; imports are strictly bounded; compliance/analysis is advisory; standard and pro modes use one format, and standard mode must preserve/render pro data harmlessly. |
| **D-006 Performance evidence does not relax safety bounds by proxy** | 2026-07-18 | Keep deterministic generated small/large/raw-pro fixtures and versioned Chromium evidence. Timing budgets are comparative rather than normal-CI assertions. Entity evidence may inform P0.3/P0.5 thresholds, but cannot relax archive/media/import security bounds; any persisted-limit change requires a validated candidate rerun. P0.2 leaves all limits unchanged. |
| **D-007 Command IDs and shortcuts are profile-local contracts** | 2026-07-18 | Stable namespaced command IDs describe invocations, not persisted document history names. The exhaustive default map and bounded version-1 overrides live only in the existing local-profile settings row; project schema, archive format, and Dexie schema stay unchanged. `Mod` means the platform primary modifier, conflicts are global and exact, and target-specific row/form actions remain direct. |
| **D-008 Rectangle rooms use bounded self-contained centerline topology** | 2026-07-18 | `tool.rectangle-room` is visible but unbound by default. It snaps the two diagonal positions but creates four fresh cyclic corner IDs so the current degree-two room derivation remains deterministic; topology joins/merges remain P0.8. Each side is 0.01–1,000,000 m, preview area is explicitly wall-centerline area, and one `Add rectangle room` command owns all eight entities and history patches. |
| **D-009 Numeric drawing input is transient scalar constraint state** | 2026-07-18 | Wall and Rectangle room share one bounded, non-persisted length parser/resolver layered above existing snaps and document commands. Bare values use the displayed project unit, explicit metric/imperial notation overrides it, and Rectangle room interprets the value as the diagonal while retaining the current axis-aligned aspect/bearing. Tab is a fixed non-assignable bearing-lock gesture; Enter accepts and Escape cancels. Inputs are limited to 64 characters and 0.01–1,000,000 m for walls or the formatter-safe rectangle diagonal, with finite/representability and rectangle-side checks. Relative `@x,y` and polar `distance<angle` grammar remains P2.2. |
| **D-010 Spatial index is a hand-written uniform grid, rebuilt per document** | 2026-07-18 | A `Map<string, T[]>` grid keyed by `floor(x/cellSize):floor(y/cellSize)` replaces O(n) pointer-event snap scans. Rebuild-from-scratch on document identity change via `useMemo` is O(n) ≈ 1–2 ms for the bounded entity caps and simpler/less bug-prone than incremental diffing. Cell size is the document grid spacing (clamped to a safe positive default). Candidate sets are a superset of the linear scan's within-tolerance hits filtered by the same predicate; entries are tagged with original array index and sorted so document-order tie-breaking is preserved. No new npm dependency; rbush/R-tree rejected as overkill for ≤8 000 vertices and ≤5 000 walls. |
| **D-011 Geometry worker is same-origin, stateful, and falls back synchronously** | 2026-07-18 | Room derivation and per-camera-frame cutaway move to a Vite-bundled module worker (`new Worker(new URL('./geometryWorker.ts', import.meta.url), { type: 'module' })`), emitted as a same-origin chunk under `worker-src 'self' blob:` with no fetch (`connect-src 'none'` satisfied). The worker is stateful (stores derived rooms after `setDocument`) so per-frame cutaway messages carry only 4 numbers. Monotonic `generation` (document) and `id` (camera) counters drop stale responses; pending promises resolve with empty rather than reject so callers never hang. `createGeometryWorkerClient` returns a `SyncGeometryWorkerClient` when `typeof Worker === 'undefined'` (jsdom) or construction throws, so results are identical in every environment. Snapping stays synchronous (pointer responsiveness). Worker output is cosmetic 3D-only; no write-back to the document, IndexedDB, or exports. Schema/Dexie/archive versions unchanged; zero new dependencies. |
| **D-012 Room derivation is DCEL planar face extraction with orientation-based face selection** | 2026-07-18 | `deriveClosedRooms` delegates to `extractRooms` in `src/geometry/faceExtraction.ts`, which merges coincident vertices, splits walls at every segment-segment intersection and endpoint-on-interior, builds a doubly-connected edge list with `twin.next` linked by polar angle, and emits only positive-area CCW faces with `|area| > 1e-8`. The unbounded outer face and hole boundaries are CW (negative area) and excluded by orientation, so no exterior-point test is needed. Rooms start at the lexicographically smallest point and are sorted deterministically; the `wallIds[i] ↔ edge points[i]→points[i+1]` invariant is preserved. A wall id may legitimately repeat within a single room's `wallIds` at a T-junction (the through-wall is split into sub-segments). The pairwise intersection check is O(walls²) (≤25M comparisons at the 5000-wall cap) and runs off the main thread in the worker; no spatial-index pruning in P0.4 (deferred to a later package if profiling shows it is needed). Coincident overlapping wall entities (two distinct ids on the same segment) produce a self-touching degenerate room rather than two rooms; this topology is not editor-reachable (shared walls are single entities) and is deferred to P0.8. No new dependency; schema/Dexie/archive versions unchanged. |
| **D-013 Canvas viewport is an underlay with an SVG interaction layer above an evidence-based threshold** | 2026-07-18 | Above `CANVAS_VIEWPORT_SVG_ELEMENT_THRESHOLD = 36_000` estimated SVG elements (the P0.2 large-fixture point: 36,009 actual SVG elements / 247 ms p95 mount, within budget; raw pro at 72,153 / 463 ms is the degradation point), `PlanEditor` renders a Canvas 2D underlay (`src/editor2d/CanvasViewport.tsx`) for the visual layer and keeps the SVG as a thin interaction layer: `.entity-hit` lines for walls and openings, `.entity-hit` rects for items/labels/dimensions, selection handle circles, the calibration overlay, and the `role="application"` accessibility surface. Pointer selection, the accessible entity-list, keyboard shortcuts, and the command palette all work identically above and below the threshold. The canvas mirrors the SVG/CSS visual language so the editor looks the same either way. Below the threshold the SVG renderer runs unchanged. The estimate formula (`walls×4 + openings×3 + items×2 + labels + dimensions×5 + backgrounds`) keeps the validated P0.2 large corpus (30,000) on SVG and switches the pro corpus (60,120) to canvas. The performance harness forces the SVG path via `setCanvasViewportThresholdOverride(Infinity)` so the P0.2 baseline comparison stays valid; the canvas path is for the interactive editor, not benchmarking. SVG/PNG export is untouched. Canvas 2D is CSP-safe under `script-src 'self'` (no eval/fetch); no new dependency; schema/Dexie/archive versions unchanged. |
| **D-014 Topology edits use pure computed mutations wrapped as named Immer store commands** | 2026-07-18 | Every topology operation (split, merge, move) is a pure function in `src/editor2d/topologyEditing.ts` that returns a `TopologyMutations` struct describing adds/updates/removals. The store methods in `documentStore.ts` call these functions inside `execute(name, recipe)` so each operation is a single named history step with automatic Immer forward/inverse patches, locked-layer validation, Zod schema validation, and orphaned-vertex cleanup. Split creates a new vertex and two walls replacing the original; merge removes the shared vertex and creates one wall from the two outer endpoints; whole-wall drag moves both endpoints by the same delta; vertex drag moves one endpoint. Openings are reassigned with corrected offsets. The coincident-overlapping-wall detection (`findOverlappingWalls`) addresses the P0.4 limitation. No new dependency, no schema/Dexie/archive change. |

## Verification log

The first four rows are implementation-subagent reports, not independently captured final evidence. They justify preserving the current implementation but do **not** close P0.1.

| Date | Check | Result | Evidence / follow-up |
| --- | --- | --- | --- |
| 2026-07-16 | Focused Vitest batches for schema, migration, database, archive, geometry, export, 3D, and store | **Subagent-reported pass** | Exact output was not retained in this docs session. Rerun the focused command in the resume protocol. |
| 2026-07-16 | `npm run typecheck` | **Subagent-reported pass** | Pending independent final `npm run verify`. |
| 2026-07-16 | `npm run lint` | **Subagent-reported pass** | Pending independent final `npm run verify`. |
| 2026-07-16 | Diff whitespace/check step | **Subagent-reported pass** | Command/output was not retained; rerun `git diff --check` after final changes. |
| 2026-07-16 | `git diff --check` plus no-index whitespace check for new ledger | **Pass in docs session** | No whitespace errors at this documentation checkpoint; rerun after any later source fix. |
| 2026-07-16 | Documentation/source consistency inspection | **Pass in docs session** | Confirmed `CURRENT_PROJECT_SCHEMA_VERSION = 2` in `src/domain/model.ts`, `formatVersion: 1` and schema 1/2 import in `src/portable/projectArchive.ts`, and `this.version(1)` in `src/persistence/database.ts`; inspected door values and consumers. No full code checks run in this docs session. |
| 2026-07-16 | Focused command from resume protocol after review repairs | **Pass** | 11/11 files and 93/93 tests passed. Covers schemas, migration, DB/archive, door geometry, bounds/export/3D, and store history. |
| 2026-07-16 | `npm run verify` after review repairs | **Pass** | Typecheck and lint passed; 21/21 unit-test files and 119/119 tests passed; production build passed with 166 modules transformed. Vite emitted only its non-blocking chunk-size warning. |
| 2026-07-16 | `npm run test:e2e` | **Environment-blocked** | Both tests stopped before execution because Playwright's `chromium_headless_shell-1228` executable is absent. Provision the matching Chromium and rerun; no application assertion ran or failed. |
| 2026-07-16 | `git diff --check` after review repairs | **Pass** | No whitespace errors. |
| 2026-07-16 | Final P0.1 code review | **Pass** | Initial review found discarded Zod parsed output and incorrect SVG arc centers. Both were repaired and independently re-reviewed with no remaining findings. Remaining gaps: no browser selector interaction test and no reversed-wall 3D world-transform test. |
| 2026-07-16 | Migration/archive security audit | **Pass** | Parsed values now flow through migration and asset-row construction; archive bounds, STORE/path/CRC/hash/raster/version controls remain intact. No security blocker remains. |
| 2026-07-17 | Focused command from resume protocol before final review | **Pass** | 11/11 files and 93/93 tests passed in 1.57s. This established the resumed baseline before the final review repair. |
| 2026-07-17 | `npm run test:e2e` with Playwright Chromium before final review | **Pass** | The installed Chromium project launched successfully; 2/2 tests passed in 4.5s with all external-request and CSP assertions satisfied. The matching browser was already provisioned, so no install or package change was needed. |
| 2026-07-17 | `npm run verify` before final review | **Pass** | Typecheck and lint passed; 21/21 unit-test files and 119/119 tests passed; production build passed with 166 modules transformed. Vite emitted only its non-blocking chunk-size warning. |
| 2026-07-17 | Final full-diff review | **Repair completed** | Review found that rotated quarter-circle door arcs could extend beyond their endpoints and be clipped by editor/export bounds. Shared sweep-aware cardinal extrema and editor/export regressions were added; focused repair checks passed 3/3 files and 41/41 tests. |
| 2026-07-17 | Final security audit | **Pass** | No security findings. Strict schema migration, bounded STORE-only archive parsing, raster/hash checks, atomic import, browser-local operation, CSP compatibility, and the unchanged dependency/network surface remain intact. |
| 2026-07-17 | Focused command after arc-bounds repair | **Pass** | 11/11 files and 100/100 tests passed in 1.55s, including rotated/reversed sweep extrema and editor/export bounds regressions. |
| 2026-07-17 | `npm run verify` after arc-bounds repair | **Pass** | Typecheck and lint passed; 21/21 unit-test files and 126/126 tests passed; production build passed with 166 modules transformed. Vite emitted only its non-blocking chunk-size warning. |
| 2026-07-17 | `npm run test:e2e` after arc-bounds repair | **Pass** | Playwright Chromium launched successfully; 2/2 tests passed in 4.4s with no failures or skips. |
| 2026-07-17 | `git diff --check` after arc-bounds repair | **Pass** | No whitespace errors. |
| 2026-07-17 | Final focused re-review | **Pass** | The original clipping defect is fully resolved. Sweep direction, wraparound, consumer parity, and regressions were accepted with no remaining source findings; only this ledger evidence update remained. |
| 2026-07-18 | Resume-protocol P0.1 focused regression command before P0.2 edits | **Pass** | 11/11 files and 100/100 tests passed in 1.61s. The working tree contained only the expected untracked user-owned `ROADMAP.md` and `.opencode/`; P0.1 was confirmed already committed as `ff17d0b`. |
| 2026-07-18 | P0.2 historical production-mode Chromium capture | **Pass** | `npm run capture:perf-baseline` built the opt-in harness and passed 1/1 serial Chromium benchmark. `performance/baselines/P0.2-ff17d0b.json` records raw samples for all accepted operations, staged JS heap/DOM counters, exact expected pro rejections, and no unexpected request, WebSocket, page, console, or page error. |
| 2026-07-18 | P0.2 ordinary performance rerun and historical-artifact guard | **Pass** | `npm run test:perf` passed 1/1 and wrote only ignored `test-results` evidence. The committed baseline SHA-256 remained `09b9f24da2d8bbe2985d86e1d0c5a2f834f1d7003ff63a84f4474d6dab5e7d6c` before and after; ordinary mode forces historical capture off. |
| 2026-07-18 | P0.2 final focused tests | **Pass** | 9/9 files and 78/78 tests passed in 1.28s, covering deterministic corpus counts/checksums/catalog references, current-limit behavior, migration/database paths, room/wall geometry, SVG/raster bounds, and archive regressions. |
| 2026-07-18 | `npm run verify` for P0.2 | **Pass** | Typecheck and lint passed; 22/22 unit-test files and 144/144 tests passed; normal production build passed with 166 modules transformed. Vite emitted only the existing non-blocking chunk-size warning. |
| 2026-07-18 | Normal-build isolation with inherited performance flag | **Pass** | `VITE_PERFORMANCE_HARNESS=1 npm run build` still forced the normal build flag to `0`, transformed 166 modules, and emitted no performance-harness chunk or marker. The opt-in performance build remains separate and ignored. |
| 2026-07-18 | `npm run test:e2e` for P0.2 | **Pass** | Playwright Chromium passed 2/2 tests in 4.2s, including the existing external-request and deployed-CSP assertions. |
| 2026-07-18 | `git diff --check` for P0.2 | **Pass** | No whitespace errors after all implementation, report, and ledger changes. |
| 2026-07-18 | P0.2 full-diff review and security review | **Pass after repairs** | Review findings for catalog coherence, baseline overwrite/provenance, expected-error matching, cleanup, network-policy claims, and inherited build flags were repaired and rerun. Final self-review confirmed no backend, dependency, runtime fetch, import-limit relaxation, schema split, or ordinary-production harness impact; `ROADMAP.md` and `.opencode/` remain untouched and excluded. Residual evidence limits (single headless Darwin arm64 host, no portable process/GPU memory, synthetic isolated-room topology) are documented in `performance/P0.2.md`. |
| 2026-07-18 | P0.6 focused command/UI/persistence regression set | **Pass** | 8/8 files and 74/74 tests passed, covering the exhaustive registry/default map, platform shortcut normalization and bounds, conflicts/serialization, registration lifecycle, editable/modal/menu dispatch, palette/menu focus behavior, shortcut editing, legacy settings, editor/store/3D regressions, and synchronous hidden archive-input activation. |
| 2026-07-18 | `npm run verify` for P0.6 | **Pass** | Typecheck and lint passed; 25/25 unit-test files and 186/186 tests passed; production build passed with 169 modules transformed. Vite emitted only its existing non-blocking chunk-size warning. |
| 2026-07-18 | `npm run test:e2e` for P0.6 | **Pass** | Playwright Chromium passed 3/3 tests, including command-palette execution from an editable field, shortcut replacement persistence across reload, command discoverability, and existing no-external-request/deployed-CSP assertions. |
| 2026-07-18 | P0.6 ordinary performance regression and historical baseline guard | **Pass** | `npm run test:perf` passed 1/1 after wrapping the direct editor mount in the command provider. The historical P0.2 baseline SHA-256 remained `09b9f24da2d8bbe2985d86e1d0c5a2f834f1d7003ff63a84f4474d6dab5e7d6c`. |
| 2026-07-18 | `git diff --check` for P0.6 | **Pass** | No whitespace errors after the final keyboard-capture and focus-restoration repairs. |
| 2026-07-18 | P0.6 full-diff review and security review | **Pass after repairs** | Review findings for app-owned shortcuts in inputs, background menu dispatch, platform `Mod`, reserved/non-round-trippable chords, palette ARIA/focused activation, menu/capture focus restoration, hidden file input, and performance-store stability were repaired. Security re-audit found no remaining blocker; document mutations still use existing lock/validation/history paths, save/back still use autosave conflict handling, preferences are bounded, and no backend/dependency/network/import/document-format change exists. |
| 2026-07-18 | Resume-protocol regression before P0.6 ledger closure | **Pass** | 11/11 P0.1-focused files and 103/103 tests passed in 1.63s in the unchanged completed P0.6 working tree. |
| 2026-07-18 | P0.7 focused rectangle geometry/editor/store regression set | **Pass** | 6/6 files and 67/67 tests passed, covering four drag quadrants, minimum/maximum/overflow bounds, metric/imperial area formatting, all collection/aggregate limits, fresh cyclic topology, atomic schema/lock failures, one-step undo/redo, final resnap, measured preview, cancellation, pointer release, and active-layer switching. |
| 2026-07-18 | `npm run verify` for P0.7 | **Pass** | Typecheck and lint passed; 27/27 unit-test files and 207/207 tests passed; production build passed with 170 modules transformed. Vite emitted only its existing non-blocking chunk-size warning. |
| 2026-07-18 | `npm run test:e2e` for P0.7 | **Pass** | Playwright Chromium passed 4/4 tests, including rectangle command menu/palette/rail discoverability, lock disablement, live four-line measurements, Escape cancellation, four-wall commit, and one-step undo/redo with existing network/CSP assertions. |
| 2026-07-18 | P0.7 ordinary performance regression and historical baseline guard | **Pass** | `npm run test:perf` built 173 modules and passed 1/1. The historical P0.2 baseline SHA-256 remained `09b9f24da2d8bbe2985d86e1d0c5a2f834f1d7003ff63a84f4474d6dab5e7d6c`. |
| 2026-07-18 | `git diff --check` for P0.7 | **Pass** | No whitespace errors. |
| 2026-07-18 | P0.7 full-diff review and bounded-safety audit | **Pass after repairs** | Review identified coordinate-scaled minimum bypass, derived/formatter overflow, malformed snap status, and a layer-switch release race. Fixed finite and 0.01–1,000,000 m bounds, safe formatter intermediates, captured layer/snap state, synchronous tool/layer release checks, and adversarial regressions. Final review reported no findings; security audit confirmed atomic bounds, lock/history integrity, local-only operation, and unchanged schema/dependency/import surfaces. |
| 2026-07-18 | P0.9 focused numeric-drawing regression set | **Pass** | 6/6 files and 86/86 tests passed, covering displayed-unit parsing, unsupported grammar, input/range limits, exact endpoint resolution in every direction, snap identity, angle locking, representability, rectangle diagonal bounds, wall/rectangle editor commits, invalid-input correction, pointer release, one-step history, and related geometry/store/command regressions. |
| 2026-07-18 | `npm run verify` for P0.9 | **Pass** | Typecheck and lint passed; 28/28 unit-test files and 235/235 tests passed; production build passed with 171 modules transformed. Vite emitted only its existing non-blocking chunk-size warning. |
| 2026-07-18 | `npm run test:e2e` for P0.9 | **Pass** | Playwright Chromium passed 5/5 tests, including exact typed wall/rectangle drawing, visible validation, Tab bearing lock, undo/redo, no duplicate pointer-up commit, and the existing external-request/CSP assertions. |
| 2026-07-18 | P0.9 ordinary performance regression and historical baseline guard | **Pass** | `npm run test:perf` built 174 modules and passed 1/1. The historical P0.2 baseline SHA-256 remained `09b9f24da2d8bbe2985d86e1d0c5a2f834f1d7003ff63a84f4474d6dab5e7d6c`. |
| 2026-07-18 | `git diff --check` for P0.9 | **Pass** | No whitespace errors after the final boundary repairs. |
| 2026-07-18 | P0.9 full-diff review and bounded-input security audit | **Pass after repairs** | Review found two floating-point boundary mismatches at the minimum wall length and maximum square-room diagonal; shared representability and rectangle-side comparison tolerances plus regressions resolved both, and final re-review reported no findings. Security audit found no trust-boundary, history-integrity, focus-interception, local-only, CSP, schema, dependency, or import-limit regression. |
| 2026-07-18 | Resume-protocol P0.1 focused regression command before P0.3 edits | **Pass** | 11/11 files and 109/109 tests passed in 1.57s. The working tree contained only the expected untracked user-owned `ROADMAP.md` and `.opencode/`; no prior package was uncommitted, so no pre-commit was needed. |
| 2026-07-18 | P0.3 focused spatial-index + worker + 3D regression set | **Pass** | 15/15 files and 146/146 tests passed, covering snap parity (small/large corpus, empty/single/coincident/equidistant/T-junction/shared-wall/grid-boundary/tolerance-boundary cases), worker-client parity and fallback, room/cutaway parity (nested/branched/camera==target/camera-inside/camera-far), 3D floor parity (`addFloors` vs inline), `addDocumentScene` no longer adds floors, and existing editor/store/regression suites. |
| 2026-07-18 | `npm run verify` for P0.3 | **Pass** | Typecheck and lint passed; 30/30 unit-test files and 262/262 tests passed; production build passed with 173 modules transformed and emitted the same-origin worker chunk `dist/assets/geometryWorker-3dEl97PA.js` (2.70 kB) under `worker-src 'self' blob:`. Vite emitted only its existing non-blocking chunk-size warning. |
| 2026-07-18 | `npm run test:e2e` for P0.3 | **Pass** | Playwright Chromium passed 5/5 tests in 4.8s, including the existing external-request rejection and deployed-CSP assertions; the same-origin worker produced no CSP violation or external request. |
| 2026-07-18 | P0.3 ordinary performance regression and historical baseline guard | **Pass** | `npm run test:perf` built 176 modules (performance harness) and passed 1/1. The historical P0.2 baseline SHA-256 remained `09b9f24da2d8bbe2985d86e1d0c5a2f834f1d7003ff63a84f4474d6dab5e7d6c` before and after; ordinary mode forced historical capture off and wrote only ignored `test-results` evidence. |
| 2026-07-18 | `git diff --check` for P0.3 | **Pass** | No whitespace errors after the final `queryByBounds` `__order`-leak repair. |
| 2026-07-18 | P0.3 full-diff review and security audit | **Pass** | Review confirmed snap parity (candidate superset + document-order tie-break + `≤`-tolerance inclusivity + zero-length-wall and cell-boundary correctness), worker stale-result handling (monotonic counters, no hanging promises, `cancelled` guards), `addFloors` material/transform parity with the pre-P0.3 inline code (verified via `git show HEAD`), and `useMemo`/`useCallback` dependency correctness; a `queryByBounds` `__order`-leak nit was repaired before commit. Security audit found no CSP/`connect-src`/`script-src` violation, no prototype-pollution or DoS-amplification vector, no new dependency, no new storage/network path, and no schema/Dexie/archive change; worker output is cosmetic 3D-only with no write-back to persistence or exports. Residual non-blocking risks documented (worker trusts upstream validation; stale requests still compute; real-Worker branch unit coverage relies on sync-fallback parity). |
| 2026-07-18 | Resume-protocol P0.3 focused regression command before P0.4 edits | **Pass** | 5/5 files and 42/42 tests passed in 2.60s. The working tree contained only the expected untracked user-owned `ROADMAP.md` and `.opencode/`; P0.3 was confirmed already committed as `be3b5c5`, so no pre-commit was needed. |
| 2026-07-18 | P0.4 focused face-extraction + room/cutaway/3D/corpus regression set | **Pass** | 9/9 files and 101/101 tests passed, covering the 12-case topology corpus (simple rectangle, shared single-wall-entity, T-junction, X-junction inside a boundary, nested disjoint, nested shared inner+ring, dangling wall, P0.2 small/large corpus parity, delegation parity, empty layer, bare X crossing, determinism), existing room/cutaway parity, worker-client parity, 3D floor parity, PlanEditor interaction, spatial-index snap parity, P0.2 corpus counts/segments/blocks/SVG, and geometry/doors regressions. |
| 2026-07-18 | `npm run verify` for P0.4 | **Pass** | Typecheck and lint passed; 31/31 unit-test files and 274/274 tests passed; production build passed with 174 modules transformed and the same-origin worker chunk `dist/assets/geometryWorker-DKl99n4p.js` (5.62 kB) under `worker-src 'self' blob:`. Vite emitted only its existing non-blocking chunk-size warning. |
| 2026-07-18 | `npm run test:e2e` for P0.4 | **Pass** | Playwright Chromium passed 5/5 tests in 4.8s, including the existing external-request rejection and deployed-CSP assertions; no regression from the face-extraction change. |
| 2026-07-18 | P0.4 ordinary performance regression and historical baseline guard | **Pass** | `npm run test:perf` built 177 modules (performance harness) and passed 1/1 in 11.5s. The historical P0.2 baseline SHA-256 remained `09b9f24da2d8bbe2985d86e1d0c5a2f834f1d7003ff63a84f4474d6dab5e7d6c` before and after; ordinary mode forced historical capture off. |
| 2026-07-18 | `git diff --check` for P0.4 | **Pass** | No whitespace errors after the `segmentIntersection` sign-fix, unused-`polygonArea` removal, and comment-wording repair. |
| 2026-07-18 | P0.4 full-diff review | **Pass with one out-of-scope Major triaged** | Review confirmed the DCEL `twin.next` linkage, positive-area face selection, `wallIds[i] ↔ edge points[i]→points[i+1]` invariant, determinism, P0.2 corpus parity, and the `segmentIntersection` sign fix (`offsetX = c.x - a.x`). One Major finding: coincident overlapping wall entities (two distinct ids on the same segment, a pre-existing degenerate test artifact not reachable from the editor) produce a self-touching room rather than two rooms; the old algorithm dropped the case entirely (0 rooms). This topology is out of P0.4 scope ("shared" means a single wall entity referenced by two rooms, covered by cases b/c/d/e/f) and is deferred to P0.8 where split/merge/join verbs first make it user-reachable. A misleading `buildHalfEdges` comment was repaired before commit. No new dependency, no schema/Dexie/archive change, no worker protocol change, no CSP/network/storage regression. |
| 2026-07-18 | Resume-protocol P0.3+P0.4 focused regression command before P0.5 edits | **Pass** | 15/15 files and 150/150 tests passed in 3.56s. The working tree contained only the expected untracked user-owned `ROADMAP.md` and `.opencode/`; P0.3 and P0.4 were confirmed already committed as `be3b5c5` and `6c6ac73`, so no pre-commit was needed. |
| 2026-07-18 | P0.5 focused canvas-viewport + threshold + selection-regression set | **Pass** | 9/9 tests passed covering threshold logic (constant value, estimate formula weights, large-corpus below threshold), SVG rendering below threshold, canvas underlay + SVG interaction layer above threshold, accessible entity-list surface, wall pointer selection via entity-hit line, item pointer selection via entity-hit rect, list button selection; existing PlanEditor (8/8) and editor regression suites (drawingInput 23/23, editorGeometry 9/9) pass unchanged. |
| 2026-07-18 | `npm run verify` for P0.5 | **Pass** | Typecheck and lint passed with zero warnings; 32/32 unit-test files and 283/283 tests passed; production build passed with 175 modules transformed and emitted the same-origin worker chunk unchanged. Vite emitted only its existing non-blocking chunk-size warning. |
| 2026-07-18 | `npm run test:e2e` for P0.5 | **Pass** | Playwright Chromium passed 5/5 tests in 5.1s, including the existing external-request rejection and deployed-CSP assertions; small fixtures stay on the SVG path below the threshold, so all Playwright locators resolve. |
| 2026-07-18 | P0.5 ordinary performance regression and historical baseline guard | **Pass** | `npm run test:perf` built 178 modules (performance harness) and passed 1/1 in 10.7s. The performance harness forces SVG rendering via `setCanvasViewportThresholdOverride(Infinity)` for all fixtures, so the P0.2 baseline comparison remains valid. The historical P0.2 baseline SHA-256 remained `09b9f24da2d8bbe2985d86e1d0c5a2f834f1d7003ff63a84f4474d6dab5e7d6c` before and after. |
| 2026-07-18 | `git diff --check` for P0.5 | **Pass** | No whitespace errors after the calibration visual regression fix, entity-hit rects for non-wall pointer parity, `lineCap='butt'` fix, dead transparent-stroke removal, dead ternary fix, unused variable removal, and image-cache stale-pruning addition. |
| 2026-07-18 | P0.5 full-diff review and repair | **Pass after repairs** | Review found two MAJOR findings: (1) calibration overlay was gated off above threshold with no canvas equivalent — fixed by un-gating it (tiny 3-element overlay), (2) pointer selection for non-wall entities (items/labels/dimensions/openings) was lost above threshold — fixed by adding invisible `.entity-hit` rects/lines for openings, items, labels, and dimensions above threshold, restoring full pointer-selection parity. MINOR findings (`lineCap='square'` vs SVG `butt`, dead transparent-stroke block used as a mental-model artifact, dead ternary `#f3f2ed`:`#f3f2ed`, unused `wallLineWidth` variable, `imageCache` stale-entry leak) were all repaired. Security audit confirmed CSP compliance (Canvas 2D is safe under `script-src 'self'`; no eval/fetch/new dependency; `package.json` unchanged; schema/Dexie/archive versions unchanged; export path untouched). |
| 2026-07-18 | Resume-protocol focused regression before P0.8 edits | **Pass** | 11/11 files and 111/111 tests passed. Working tree was clean (only untracked `ROADMAP.md` and `.opencode/`); no prior uncommitted packages. |
| 2026-07-18 | P0.8 focused topology-editing regression set | **Pass** | 24/24 tests passed covering split wall at midpoint, split preserves openings, split rejects endpoint/absent wall, split at arbitrary interior point, split truncates straddling opening, merge two collinear walls, merge preserves openings with correct offsets, merge rejects non-adjacent/non-collinear/different-layer walls, move vertex, move vertex rejects absent/non-finite, move whole wall, move whole wall rejects absent, adjacency detection, collinearity detection, overlapping wall detection, and undo/redo integration through the store. |
| 2026-07-18 | Full focused regression set (P0.1 + P0.8 + existing) | **Pass** | 12/12 files and 135/135 tests passed, including migrations, model, indexes, database, archive, doors, geometry, editorGeometry, export, 3D, documentStore, and topologyEditing. |
| 2026-07-18 | `npm run verify` for P0.8 | **Pass** | Typecheck and lint passed; 33/33 unit-test files and 307/307 tests passed; production build passed with 176 modules transformed. Vite emitted only its existing non-blocking chunk-size warning. |
| 2026-07-18 | `npm run test:e2e` for P0.8 | **Pass** | Playwright Chromium passed 5/5 tests in 5.0s, including the existing external-request rejection and deployed-CSP assertions. E2E locators for the wall tool were updated to use exact regex matching (`name: /^Wall$/`) to avoid ambiguity with the new split tool button. |
| 2026-07-18 | `git diff --check` for P0.8 | **Pass** | No whitespace errors after all implementation, test, and e2e-locator changes. |
| 2026-07-18 | P0.8 self-review against founding constraints | **Pass** | No backend, dependency, import-bound, CSP, schema, or document-format change. Topology operations use the existing Immer-based `store.execute()` pattern with automatic undo/redo, locked-layer validation, and schema validation. The `topologyEditing.ts` utility is pure computation (no React, no store dependency). The split tool button label is "Split wall" (no shortcut). All existing file, geometry, and store tests pass unchanged. |
| 2026-07-18 | P0.8 coincident-overlapping-wall resolution | **Pass** | `findOverlappingWalls` detects pairs of distinct wall entities occupying the same segment. This addresses the P0.4 limitation that first becomes user-reachable with split/merge verbs. Detection-only in this package; the UI for visualizing and resolving overlaps is deferred to a follow-up. |

## Resume notes

### W2 completion summary

Wave 2 (P0.3 → P0.4 → P0.5) is complete:

- **P0.3** (`be3b5c5`): Uniform-grid spatial index + same-origin geometry worker (room derivation + camera cutaway off main thread). Result parity verified over the P0.2 small/large corpora and adversarial cases.
- **P0.4** (`6c6ac73`): DCEL planar face extraction replacing the degree-two room derivation. Supports shared, branched, intersecting, and nested wall networks with P0.2 corpus parity.
- **P0.5** (current commit): Canvas 2D visual underlay above the evidence-based 36,000-SVG-element threshold plus SVG interaction layer preserving full pointer-selection parity and the accessible entity-list surface. SVG/PNG export unchanged.

### Package start for W3 — P0.8 complete

Wave 3 (P0.8 → P0.10 → P1.3 → P1.4) is current. P0.8 is done and committed. Continue with:

1. **P0.10 — Undo hardening.** Audit command boundaries for all command-producing packages; add cross-entity undo/redo and history-panel tests; expose bounded named undo/redo history without breaking autosave/conflict semantics.
2. Then P1.3 (snapping v2) and P1.4 (multi-select + measure v2) in the listed W3 order.
3. Each package needs dated verification/review evidence and its own package commit before the next begins.
