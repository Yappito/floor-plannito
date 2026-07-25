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

## 3. Explicitly rejected (and why)

| Feature | Reason |
| --- | --- |
| Cloud sync / real-time collaboration | Violates the zero-backend privacy boundary. Local substitute: snapshot exchange + plan-compare overlay (2.12). |
| Plugin/scripting system | Arbitrary code execution contradicts the CSP and bounded-input security posture. |
| AI assistants (generative layout, chat) | Requires network inference or impractically heavy on-device models; conflicts with the no-network guarantee. Rule-based auto-furnish (1.3) covers the pragmatic subset. |
| SVG import | Script/XXE/parsing attack surface; disproportionate to benefit given PDF/raster trace support. |
| Arbitrary 3D model import (glTF/OBJ in) | Unbounded parsing and rendering surface; catalog + compound primitives keep the posture tight. glTF **export** is fine. |
| Full terrain/topography modeling | Scope creep beyond floor planning; flat site pads suffice. |

---

## 4. Phasing

| Phase | Contents | Rationale |
| --- | --- | --- |
| **P0** | Foundations (schema v2, spatial index, worker geometry, viewport renderer), room face extraction, rectangle tool, wall verbs, door swing sides, numeric entry, command palette | Unblocks everything; removes the top modeling simplifications |
| **P1** | Rooms first-class + areas, snapping v2, catalog expansion + symbols, vector PDF export, dark mode, context menus, measure v2, library management (templates/tags/duplicate), calculators | Standard mode reaches "complete" |
| **P2** | Pro toggle + drafting verbs, wall types + hatching, dimension system v2, parametric stairs, slabs + shaft openings, phases (existing/demo/new), structural grids | Pro core modeling |
| **P3** | Sheets/viewports/title blocks, schedules + takeoff, DXF export, level manager, audit panel, sections/elevations, design options | Pro documentation flagship |
| **P4** | Roofs, IFC/glTF export, DXF import, sun study, walk mode + WebXR, analysis/advisory suite, snapshots + plan compare, auto-backup folder rotation, PWA evaluation, i18n | Feature-complete |

---

## 5. Constraint notes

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
