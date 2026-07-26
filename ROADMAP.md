# Floor Plannito — Feature Roadmap

This roadmap takes Floor Plannito from its current baseline to a feature-complete, browser-local
floor-planning workspace with two experience tiers:

- **Standard mode** — the default experience: approachable, home-planning oriented.
- **Pro mode** — an opt-in toggle (profile setting + per-project override) aimed at architects,
  interior designers, and drafters. Pro mode is progressive disclosure, not a paywall: the document
  format stays unified, and pro entities render harmlessly when a project is opened in standard mode.

Every feature below respects the project's founding constraints:

- **Browser-local, zero backend.** All computation is client-side. No cloud sync, no telemetry.
- **CSP-compatible.** New libraries must bundle same-origin; no runtime network fetches.
- **Bounded-import posture.** Any new import format gets the same strict preflight treatment as the
  existing PNG/JPEG/WebP/PDF pipeline. SVG and arbitrary 3D model import remain excluded.
- **Advisory, not certified.** Code/compliance helpers are labelled advisory and never claim
  regulatory certification.

Current baseline (for reference): straight walls with doors/windows, primitive furniture catalog,
labels and manual dimensions, layers-as-floors, raster/PDF trace with two-point calibration,
read-only 3D cutaway preview, `.floorplannito`/SVG/PNG export, IndexedDB autosave with conflict
detection.

---

## 0. Foundations (prerequisites)

These unblock nearly everything else and should land first.

| Item | Why |
| --- | --- |
| **Schema v2 + migration pipeline** | The v1 document schema is strict (`schemaVersion: z.literal(1)`). New entity types (rooms, slabs, roofs, wall types, sheets…) require a versioned `migrate(v1) → v2` step applied on load and on archive import. Written once, kept forever. |
| **Revisited entity limits** | Pro-scale plans exceed the current 5,000-wall / 25,000-entity caps. Raise limits and gate by a memory/perf heuristic rather than fixed constants where practical. |
| **Spatial index + workerized geometry** | Hit-testing, snapping, and room derivation are O(n) per pointer event. An R-tree (or similar) plus a geometry Web Worker keeps the editor responsive on large plans. |
| **Canvas/WebGL viewport renderer** | SVG DOM rendering degrades beyond ~10k nodes. Keep SVG for export fidelity; switch the interactive viewport to canvas/WebGL above an entity threshold. |
| **Command palette + complete shortcut map** | Cheap to build, large productivity payoff, and the foundation for pro keyboard-driven drafting. Includes a user-editable shortcut editor. |
| **Undo/redo hardening** | Named history steps already exist in the store; expose them in a history panel and verify patch integrity across the new entity types. |

---

## 1. Standard mode

### 1.1 Drawing & geometry

- **Curved walls** — arcs (center/radius or 3-point) and polyline wall chains. The single biggest
  modeling gap today.
- **Wall editing verbs** — split wall at a point, merge collinear walls, drag a whole wall (both
  vertices), drag a vertex with attached walls following, T-join and X-join aware editing.
- **Rectangle room tool** — one drag creates four walls in a closed loop. The most common drawing
  action, currently four clicks plus snap fiddling.
- **Robust room detection** — replace the degree-2-loop algorithm with planar face extraction
  (half-edge / DCEL). Handles shared walls, branching, and nested rooms; removes the largest
  "current simplification" in the README.
- **Snapping v2** — midpoint, endpoint extension, perpendicular, intersection, parallel guides, and
  equal-spacing hints; 15°/45° angle snap; distinct visual snap glyphs.
- **Numeric entry while drawing** — type a length mid-drag, press Tab to lock the angle. Shared
  groundwork for pro keyboard drafting.
- **Multi-select operations** — group/ungroup, align/distribute, mirror, rotate selection, and
  copy/paste (including cross-project paste via clipboard serialization).
- **Measure tools v2** — polygon area measure, angle measure, and path measure (cumulative walking
  distance), alongside the existing linear measure.

### 1.2 Rooms as first-class entities

- Auto-detected rooms promoted to a persisted `rooms[]` collection: name, fill color, floor
  material tag.
- **Live area and perimeter** per room, unit-aware (m² / sq ft).
- Auto-placed, draggable room label (name + area).
- Per-floor and per-project area summary panel.

### 1.3 Furniture & catalog

- **Catalog expansion** — 150–300 items across existing categories plus electronics, lighting,
  office, kids, and outdoor. Items remain app-owned 2D symbols with 3D compound primitives
  (grouped boxes/cylinders), preserving the no-arbitrary-model security posture.
- **2D symbol quality** — real top-view symbols (sofa cushions, hob rings, bed pillows) instead of
  plain rectangles.
- **Custom furniture v2** — compose items from primitive parts, save to a per-profile local
  library, and share via embedding in `.floorplannito` exports.
- **Placement aids** — wall-flush constraint (furniture snaps to and slides along walls),
  furniture-overlap warnings, flip/mirror, per-item lock, color/material tag per placed item.
- **Rule-based auto-furnish** — "furnish as bedroom/office/living room" applies a local template
  arrangement scaled to the room. Purely rule-based; no network, no ML.

### 1.4 Openings

- Door swing side and direction flip (in/out, left/right) — table stakes; the swing is currently fixed.
- Door subtypes: sliding, pocket, double, folding, and cased opening (no leaf).
- Window subtypes: fixed, casement, sliding; corner windows later.
- Clearance visualization: door-swing clearance zones and walkway clearance hints.

### 1.5 3D preview upgrades

- Orbit presets (top, front, isometric) and saved camera bookmarks.
- **First-person walk mode** (WASD, wall collision) — still read-only.
- Sun light with azimuth/elevation slider and soft shadows.
- Material presets for floors/walls (color + roughness); optional **user-raster floor/wall
  textures** reusing the existing validated image pipeline.
- Doors and windows rendered as recessed frames with glass, not bare holes.
- Cutaway clip-height slider; exploded-levels view (floors separated vertically).
- Point-to-point 3D measure (read-only) and a 3D screenshot button (local render-to-PNG).
- **WebXR walkthrough (experimental)** — feature-detected; entirely local.

### 1.6 Import & export

- **Vector PDF export** at a chosen scale (client-side, e.g. `pdf-lib`). Print-to-scale is the top
  practical output request.
- PNG export with selectable scale and DPI instead of fixed 1×/2×/4×.
- Copy plan to clipboard as PNG.
- **Trace helpers** — background brightness/contrast controls, desaturate toggle, background lock.
- **Whole-workspace export** — every project in one archive for bulk backup.
- **Auto-backup rotation via the File System Access API** — user grants a local folder once;
  the app writes rotating `.floorplannito` backups on save. Feature-detected (Chromium first);
  no network involved. Directly addresses the storage-eviction data-loss risk.

### 1.7 Project library & data management

- Project templates (empty, 1-bed flat, studio, office suite…) and "duplicate project".
- Tags, starring, search, and sort in the project library.
- Per-project notes/journal (lightweight rich text).
- **Punch-list pins** — issue markers pinned to plan locations with status (open/done); ideal for
  renovation walkthroughs.
- **Photo pins** — attach imported photos (existing raster pipeline) to plan locations for site
  surveys.
- Storage dashboard: entity counts, per-project storage use, and browser quota meter
  (`navigator.storage.estimate`).

### 1.8 Everyday calculators

Small, high-affection utilities; all local arithmetic:

- Paint calculator (net wall area minus openings → litres/coats).
- Flooring calculator (room area + plank/tile size + waste % → packs).
- Wallpaper calculator (perimeter × height, pattern repeat aware).

### 1.9 UX, accessibility, platform

- Dark mode; blueprint (white-on-blue) and hand-sketch presentation render styles.
- Context menus (right-click entity → verbs) and an undo-history panel.
- Minimap; split 2D + 3D view with synced selection and camera.
- Per-project view-state persistence (camera, active layer, visibility).
- Onboarding sample project ("demo apartment").
- Touch support: pinch zoom/pan at minimum (desktop-first editing remains the target).
- **Accessibility pack** — keyboard-only drawing mode, screen-reader entity list navigation,
  high-contrast theme, reduced-motion support, colorblind-safe default palettes for room fills.
- **Internationalization** — UI string localization framework plus locale-aware number/unit
  formatting.
- **Installable PWA (evaluate)** — the app is already network-free at runtime; a service worker
  would make it fully offline and installable. Weigh against the deliberate no-service-worker
  stance: document update-pinning risks and adopt only with a strict same-origin, versioned cache.

---

## 2. Pro mode

Enabled per profile with a per-project override. Adds density, precision, and documentation tools
without changing the document format.

### 2.1 CAD-grade drafting

- **Keyboard-relative input** — `@2.5,1.2` and `3.6<45` AutoCAD-style coordinate entry with a
  command-line strip.
- Construction guides: infinite guide lines, guide points, offset guides at a distance; lockable.
- Modify verbs: offset, trim, extend, fillet (corner/radius), chamfer, and array (linear/polar).
- Ortho/polar tracking toggles and a user-defined snap-angle set.
- **Precision settings** — display precision per unit system (mm/cm/m; ft-in with 1/2…1/16
  fractions) and rounding rules.
- Project north vs. true north; rotatable grid and user coordinate origin.
- **Structural grid system** — labelled axis grids (A, B, C… / 1, 2, 3…) with bubbles, spacing
  editor, and grid-line snapping.
- Plot preview: WYSIWYG line-weight rendering mode matching print output.

### 2.2 Building elements (schema v2 entities)

- **Wall types/assemblies** — named layered constructions (core, insulation, finishes) with
  per-layer thickness, hatch pattern per layer in 2D, a per-profile type library embedded in
  archives, and wall-join cleanup (miter/butt priority by type).
- **Columns and beams** — rectangular/circular columns; beams with elevation shown dashed-overhead
  in 2D.
- **Slabs** — explicit floor slabs (auto-from-rooms plus manual polygons) with thickness and
  openings/shafts. Stair voids finally model correctly across storeys.
- **Ceilings** with per-room height.
- **Roofs** — parametric flat/shed/gable/hip over a footprint polygon with pitch, overhang, and
  fascia; rendered in 3D, dashed outline plus slope arrow in 2D.
- **Parametric stairs** — straight/L/U/winder/spiral; riser–tread calculator (2R+T comfort rule),
  automatic riser count from level heights, headroom check against slab openings, railings, and
  proper 2D symbology (up arrow, break line).
- **Railings/balustrades** as standalone elements (balconies, mezzanines).
- **Lightweight MEP symbol layer** — outlets, switches, lights, radiators, and plumbing fixtures as
  annotation symbols with counts, plus schematic wiring polylines (no simulation).

### 2.3 Phases & design options

- **Renovation phases** — per-entity status: existing / demolition / new. Standard drafting
  conventions (yellow/dashed demolition, solid new), phase filters, and dedicated demolition-plan
  and new-work exports. Core workflow for renovation projects.
- **Design options (layout variants)** — named variant sets within one project (e.g. "Kitchen A/B");
  entities assigned to variants, one active variant per set, side-by-side compare export.

### 2.4 Rooms & program

- Room numbering schemes, occupancy/use tags, and finish fields (floor/wall/ceiling).
- **Area standards** — net/gross toggles measured to wall face/axis/finish with per-standard
  presets (e.g. DIN 277-style). Advisory labelling, explicitly not certified measurement.
- Room program checker: target table (room → minimum area) with a live conformance diff.
- **Zone overlays** — fire compartments, thermal zones, or departments as colored overlays with
  area totals.

### 2.5 Annotation & documentation

- **Dimension system v2** — chained and baseline dimensions, automatic exterior dimension strings
  per facade (opening/wall/overall tiers), angular and radius dimensions, and associativity
  (move a wall, dimensions follow).
- Leaders/callouts with arrowheads; revision clouds.
- Named text styles (title/body/dimension) with print-scale-aware sizing.
- **Hatching** — material hatches per wall type and room floor fills (SVG patterns).
- North arrow, scale bar, section marks, and elevation markers (annotation-first; see 2.8).
- Line-weight system by element class, aware of output scale.

### 2.6 Sheets & publishing (pro flagship)

- **Sheet layouts** — ISO A4–A0 and US sizes, portrait/landscape.
- **Viewports** — place plan regions on sheets at architectural scales (1:20…1:500; 1/8″, 1/4″)
  with multiple viewports per sheet and per-viewport layer visibility.
- **Title block editor** — templates with project fields (name, address, sheet number, date,
  revision) and a logo image via the existing raster asset pipeline.
- **Multi-sheet vector PDF export**; the sheet set is stored in the project.
- Revision table, plot stamp, and an auto-generated sheet index.

### 2.7 Schedules & quantities

- **Door/window schedules** — auto-generated tables (mark, type, W×H, count) with synced plan tags
  (D01, W03…); door hardware and fire-rating fields.
- Furniture/equipment schedule.
- **Quantity takeoff** — wall length/area/volume by type, slab areas, and room finish areas.
- All schedules placeable on sheets and exportable as CSV.

### 2.8 Derived views: sections & elevations

- **Section views** — draw a section line in plan; derive a 2D orthographic cut (walls, slabs,
  openings, stairs) as a live, annotatable drawing placeable on sheets.
- **Elevation views** — exterior facade projections per orientation with opening outlines and
  level datums.
- Both are derived client-side from the same model; read-mostly with annotation overlay.

### 2.9 Levels & site

- Level manager: datum elevations, level types (foundation/floor/roof), copy-entities-to-level,
  per-level background sets, and a "ghost level below" underlay.
- Site boundary polygon with setback offset lines; simple flat terrain pads (no full topography).
- **Metes-and-bounds input** — enter a boundary by bearing + distance sequence.
- **Sun/shadow study** — date/time/location → solar position and 3D shadows; pure local trigonometry.

### 2.10 Analysis & advisory checks

All advisory, all local arithmetic, all clearly disclaimed:

- **Egress path tool** — draw an escape route; cumulative length checked against a configurable limit.
- **Occupancy load** — area ÷ per-use factor → persons; derived egress width check.
- Door clear-width, corridor-width, and stair riser/tread range checks; wheelchair turning-circle
  stamp (Ø1500 mm draggable template); minimum room area/height checks.
- **Daylight & ventilation ratios** — window-to-floor-area and openable-area ratios per room.
- **Thermal estimates** — U-value per wall assembly (sum of layer resistances) and rough per-room
  heat-loss (U·A·ΔT) for radiator sizing hints.
- **Kitchen work triangle** — sink/hob/fridge triangle with perimeter and leg-length validation.

### 2.11 Interchange

- **DXF export** — 2D, layered by element class; client-side ASCII DXF writer (spec subset).
- **DXF import (bounded)** — lines/polylines/arcs onto a trace layer; strict parser with entity and
  size caps mirroring the existing preflight philosophy.
- **IFC export** via `web-ifc` — walls, openings, slabs, spaces, and stairs; makes projects
  citizens of real BIM workflows. Verify WASM/CSP fit (`wasm-unsafe-eval`) before adoption.
- **glTF export** of the 3D scene (Three.js `GLTFExporter`, fully local).
- SVG import remains deliberately excluded (script/XXE surface); documented rationale.

### 2.12 Audit, versioning, review

- **Model audit panel** — overlapping/duplicate walls, zero-area rooms, unclosed loops (with fix
  suggestions), orphan vertices, near-ortho walls within tolerance, and openings colliding with
  wall joins.
- **Named snapshots** — milestone saves stored locally and embeddable in archives; restore or
  branch; summary diff (entity counts and changed entities).
- **Plan compare overlay** — snapshot A vs. B rendered as red/green diff. Combined with archive
  exchange, this is the local-first substitute for review collaboration.

---

## 3. Reachability and depth (P5–P6)

Sections 0–2 describe the feature catalog. This section describes **delivering** it.

A capability audit on 2026-07-25 (see `AUDIT_2026-07-25.md`, and the P14 audit that first
surfaced the pattern) established that "done" in the progress ledger has meant *engine-done*,
not *user-reachable*. Measured against `main` at `252d2d8`:

- **12 of the 14 `add*` store methods have zero UI call sites** — `addColumn`, `addBeam`,
  `addSlab`, `addStair`, `addRailing`, `addRoof`, `addWiringPolyline`, `addSectionLine`,
  `addElevation`, `addSnapshot`, `addDesignOptionSet`, `addDesignOptionEntity`. Only
  `addLevel` and `addSheet` are reachable. Zones exist as a schema collection with no store
  method at all.
- **~2,000 lines of tested engine have no UI entry point** — `compliance.ts` (454),
  `sectionExport.ts` (556), `ifcExport.ts` (686), `snapshots.ts` (154), `designOptions.ts` (113).
- **Two accepted items were never built**: rule-based auto-furnish (§1.3, in the P1.5 acceptance)
  and punch-list/photo pins (§1.7, deferred during P1.9 without a ledger status change).

Schema, validation, undo/redo, SVG/Canvas/3D rendering, DXF and IFC export, schedules, sheet
placement, and design-option filtering already handle every one of these entities. The
remaining work is input, not engine — which makes this the highest-leverage wave in the roadmap.

**P5 delivers what exists. P6 adds the depth that distinguishes a modeler from a drawing tool.**
No new dependencies are anticipated for either; all founding constraints apply unchanged.

### 3.1 Interaction kernel (P5.1) — foundation

Four reusable placement primitives, from which nearly every unreachable entity follows:

- **Point + rotation** — columns, MEP symbols.
- **Two-point line** — beams, railings, section lines, wiring polylines.
- **Polygon** — slabs, zones, roof footprints, site pads.
- **Parametric dialog + placement** — stairs.

Each primitive supplies preview rendering, snapping integration, numeric entry, `Escape`
cancel, and a single undoable commit, matching the existing wall/rectangle-room tool contract.
Build once; §3.2–§3.5 become thin adapters.

### 3.2 Structural element tools (P5.2)

Columns (rectangular/circular), beams, and railings via the point and two-point primitives.
Inspector property editing for each. Completes the P2.6/P2.7 acceptance.

### 3.3 Region element tools (P5.3)

Slabs with thickness and shaft openings, zone overlays, roof footprints, and site pads via the
polygon primitive. Includes a zone store method, which does not currently exist. Completes the
P2.7/P2.9/P4.1 acceptance.

### 3.4 Parametric stair tool (P5.4)

Type/rise/run dialog with live riser–tread advisory (the 2R+T rule already implemented in
`compliance.ts`), placement, and headroom check against slab openings. Completes P2.7.

### 3.5 MEP and wiring tools (P5.5)

MEP symbol placement from the existing 34-item catalog subset, plus schematic wiring polylines
with counts. Completes P2.6.

### 3.6 Derived views as live views (P5.6)

A section-line tool and an elevation-orientation picker, with the derived cut rendered as a
**live synced view** that updates as the plan is edited — not an export-only path. Places on
sheets via the existing viewport `viewType`. Makes the 556 lines of `sectionExport.ts` reachable
and completes P3.3.

### 3.7 Advisory linter (P5.7)

Run the 14 checks in `compliance.ts` continuously and surface results as **inline plan
annotations** rather than a static panel — the floor-plan equivalent of editor diagnostics
("bedroom 6.2 m², below the 7 m² target"; "egress path 42 m exceeds the 30 m limit"). Pairs with
the P3.6 model audit, whose fixes are currently advisory-only: promote them to one-click
applications with preview. Advisory framing per §6 is mandatory and unchanged.

### 3.8 Snapshots and design options (P5.8)

Snapshot timeline with restore/branch, the red/green compare overlay, and a design-option set
switcher. Makes `snapshots.ts` and `designOptions.ts` reachable; completes P3.5/P4.5.

### 3.9 Export surface completion (P5.9)

Reach the IFC exporter from the export dialog alongside the existing DXF/glTF paths, and add
whole-workspace export (§1.6). Completes P4.2.

### 3.10 Deferred P1 items (P5.10)

Rule-based auto-furnish (§1.3) and punch-list/photo pins (§1.7), both accepted but never built.
Pins require the schema change deferred during P1.9.

### 3.11 Reachability guard (P5.11)

A test asserting every `add*`/`update*` store method is either referenced from a component or
explicitly listed as engine-only with a reason. Makes the P14 audit rule permanent and
mechanical instead of periodic — this single check would have caught all twelve gaps at the
commit that introduced them.

### 3.12 Multi-page import calibration (P5.12)

Identified 2026-07-26, after W13 closed.

**Per-floor scale is already modeled and needs no schema work.** Multi-page PDF import already
creates one background per page, each on its own layer (`ImportDialog.tsx`), and `metresPerPixel`
plus `calibrated` are per-background fields. Each floor's scale is therefore already independently
settable today: switch to the layer, select its background, run Calibrate.

What is missing is the **workflow**. `ImportDialog` tracks only `firstPage` and offers a single
"Calibrate imported plan" action against it. Pages 2..N import and remain provisional with no
prompt, no queue, and no completion tracking. On a five-floor set the user calibrates page 1 and
the remaining four stay silently wrong — and because they are *provisional* rather than broken,
every measurement taken on them looks plausible. That silence is the defect.

Scope:

- **Per-page calibration queue** after import ("Page 2 of 5 — calibrate"), skippable, with a
  persistent "N backgrounds uncalibrated" indicator so deferral is visible rather than silent.
- **Copy scale from another page** — many multi-page architectural sets share one scale, and
  forcing five identical calibrations is its own failure mode. One control covers both cases.
- **Fix orphan levels** — pages 2+ currently get `levelId: createId()` for a level that is never
  added to `document.levels`. The schema has no referential-integrity check on `levelId`, so this
  validates, but the P3.4 level manager counts layers via `layers.filter(l => l.levelId === …)`,
  so imported pages belong to no level and never appear there.
- **Stack elevations by storey height** — every imported page-layer is created at `elevation: 0`,
  so a five-storey PDF renders as five coplanar floors in 3D. One page per floor should stack at
  the layer's existing 2.7 m default.
- Optional: pre-seed a scale estimate from the PDF page's declared size (`page.getViewport`
  already exposes it), so calibration corrects an estimate rather than starting from nothing.

### 3.13 Bidirectional dimensions (P6.1)

Dimensions are associative today: move a wall, the dimension follows. Invert it — select the
dimension text, type `3.6`, and the geometry moves. The associativity graph from P2.10 already
exists; this makes dimensions a control surface rather than annotation, and is the single
interaction that most distinguishes CAD from drawing.

### 3.14 Persistent constraints (P6.2)

Snapping v2 is transient: it assists at draw time, then forgets. A persistent constraint layer —
parallel, perpendicular, equal, collinear, fixed-distance — that re-solves on edit is the line
between a drawing tool and a parametric modeler. A 2D solver at this scope is self-contained and
dependency-free, so it sits comfortably inside the CSP and zero-backend constraints. Very little
browser-based tooling offers this.

### 3.15 Open question: tablet and stylus survey mode

Desktop-first editing is a deliberate, defensible stance, and touch support is currently pinch
and pan only. But a browser-local tool on a tablet at a job site — sketch the room, type the
dimensions, nothing to install — is precisely where this project beats desktop CAD outright.
Recorded here as an explicit open decision rather than an implicit omission. Not scheduled.

---

## 4. Explicitly rejected (and why)

| Feature | Reason |
| --- | --- |
| Cloud sync / real-time collaboration | Violates the zero-backend privacy boundary. Local substitute: snapshot exchange + plan-compare overlay (2.12). |
| Plugin/scripting system | Arbitrary code execution contradicts the CSP and bounded-input security posture. |
| AI assistants (generative layout, chat) | Requires network inference or impractically heavy on-device models; conflicts with the no-network guarantee. Rule-based auto-furnish (1.3) covers the pragmatic subset. |
| SVG import | Script/XXE/parsing attack surface; disproportionate to benefit given PDF/raster trace support. |
| Arbitrary 3D model import (glTF/OBJ in) | Unbounded parsing and rendering surface; catalog + compound primitives keep the posture tight. glTF **export** is fine. |
| Full terrain/topography modeling | Scope creep beyond floor planning; flat site pads suffice. |

---

## 5. Phasing

| Phase | Contents | Rationale |
| --- | --- | --- |
| **P0** | Foundations (schema v2, spatial index, worker geometry, viewport renderer), room face extraction, rectangle tool, wall verbs, door swing sides, numeric entry, command palette | Unblocks everything; removes the top modeling simplifications |
| **P1** | Rooms first-class + areas, snapping v2, catalog expansion + symbols, vector PDF export, dark mode, context menus, measure v2, library management (templates/tags/duplicate), calculators | Standard mode reaches "complete" |
| **P2** | Pro toggle + drafting verbs, wall types + hatching, dimension system v2, parametric stairs, slabs + shaft openings, phases (existing/demo/new), structural grids | Pro core modeling |
| **P3** | Sheets/viewports/title blocks, schedules + takeoff, DXF export, level manager, audit panel, sections/elevations, design options | Pro documentation flagship |
| **P4** | Roofs, IFC/glTF export, DXF import, sun study, walk mode + WebXR, analysis/advisory suite, snapshots + plan compare, auto-backup folder rotation, PWA evaluation, i18n | Engine feature-complete |
| **P5** | Interaction kernel, structural/region/stair/MEP tools, live sections, advisory linter, snapshots + options UI, export surface, deferred P1 items, reachability guard, multi-page import calibration | Makes the built engine reachable — the catalog above becomes usable rather than merely implemented |
| **P6** | Bidirectional dimensions, persistent constraints | Depth: modeler rather than drawing tool |

---

## 6. Constraint notes

- **No backend, ever.** Everything above is client-computable. Where a cloud feature is customary
  (collaboration, AI), a local-first substitute is specified or the feature is rejected outright.
- **CSP-safe libraries only** — all additions bundle same-origin. `web-ifc` requires a WASM/CSP
  compatibility check before commitment.
- **Import posture preserved** — DXF import receives the same bounded-preflight treatment as the
  raster/PDF pipeline; SVG and arbitrary model imports stay banned.
- **Advisory framing is mandatory** for every compliance/analysis feature: "advisory only — verify
  against local codes and a qualified professional."
- **One document format** — pro entities live in the same schema; standard mode renders them
  read-only rather than hiding or stripping them.
