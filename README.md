# Floor Plannito

Floor Plannito is a browser-local floor-planning workspace. It creates measured 2D plans, keeps projects and imported assets in IndexedDB, and derives an interactive 3D cutaway preview without sending project data to a backend.

## Features

- Optional local profile with metric or imperial display units; there are no accounts or passwords.
- Straight-wall drawing with snapping, doors with four-way hinge/swing editing, windows, dimensions, labels, multiple floor layers, and editable properties.
- Original primitive furniture catalog plus custom dimensioned furniture.
- Local PNG, JPEG, WebP, and PDF background import, followed by two-point scale calibration.
- 2D SVG editing and a read-only Three.js 3D preview with active/all-level and automatic cutaway controls.
- Autosave to browser IndexedDB, portable `.floorplannito` project backups, and PNG or SVG output.
- No backend, cloud synchronization, analytics, or telemetry.
- Minimal installable PWA: same-origin versioned service worker caches only the app shell and built assets; project data stays in IndexedDB.

## Privacy and threat boundaries

The profile name is optional and is only a label in this browser. Projects, settings, and raster assets are stored under the site's browser origin in IndexedDB. Image normalization, PDF rendering, archive handling, 3D rendering, and exports run locally. The production bundle uses only same-origin application resources.

“Browser-local” is a privacy boundary, not encryption or an account security boundary:

- Projects and exported archives are **not encrypted**. Anyone with access to the browser profile or an exported file may be able to read them.
- Same-origin script, a privileged or malicious browser extension, malware, and another operating-system user with access to the browser profile may access or alter local data. Host the app alone on a dedicated origin so unrelated applications cannot share that origin.
- Clearing site data, deleting/resetting the browser profile, storage eviction, or losing the device can permanently remove work. Moving the deployment to a different scheme, host, or port creates a different origin, so the old origin's data will not appear at the new one.
- Archive hashes detect accidental or malicious asset changes during import, but they are not signatures and do not establish who created a file. Treat imported files as untrusted and keep the browser updated.

Download a `.floorplannito` backup after important changes and store it somewhere appropriate to its sensitivity. Browser persistent-storage requests reduce eviction risk when granted; they do not replace backups.

## Quick start

1. Open the application and optionally enter a local display name and preferred units.
2. Create a project. Choose **Wall** (or press `W`) and click an anchor, then click endpoints; double-click or press `Enter` with no numeric input to finish a wall run. For an axis-aligned room, choose **Rectangle room** and drag from an anchor to its opposite diagonal corner; its snapped width, height, and wall-centerline area are shown while dragging, then four joined walls are added together.
3. Add openings by choosing **Door** or **Window** and clicking an existing wall. Add furniture from the catalog and click the plan to place it.
4. To trace a reference, choose **Import**, select a supported image or PDF, select the resulting background, and choose **Calibrate scale**. Click two points with a known separation and enter that distance. Measurements are provisional until calibration.
5. Use **3D** for the read-only preview. Use **Export** for an editable project backup, SVG, or PNG.

Wall and Rectangle room support anchor-first numeric drawing. After placing the first wall point or pressing down at the first rectangle corner, type any unmodified digit to open the length field. A bare value uses the project's displayed unit; explicit notation overrides it. Examples include `2.5`, `250 cm`, `5' 6 1/2"`, and `6 ft 3 in`. For Wall, the value is the segment length. For Rectangle room, it is the **diagonal length between dragged corners**, not width or height; the axis-aligned room keeps the width, height, aspect, and quadrant implied by the current diagonal bearing.

Press `Tab` during either anchored draft to lock or unlock its current bearing; moving the pointer then changes distance without changing that bearing. `Tab` keeps focus in the visible length field, while `Shift` + `Tab` remains normal focus navigation. Press `Enter` with a valid value to commit exactly that segment or rectangle, or press `Escape` to cancel the drawing and return to Select. Relative-coordinate and polar forms such as `@x,y` and `distance<angle` are intentionally not accepted; that grammar belongs to a later P2 workflow.

Use the visible **Commands** menu on either the project library or workspace to discover actions available in the current context. `Ctrl`/`Cmd` + `K` opens the searchable command palette. **Shortcuts** opens the profile-local shortcut editor; it lists every command, supports up to two exact chords per command, reports named conflicts and reserved browser chords, and saves only explicit differences from the defaults below. In stored shortcut data, `Mod` is canonical: it uses `Cmd`/`⌘` on Apple platforms and `Ctrl` elsewhere; textual `Ctrl` and `Meta` aliases normalize to that platform-aware `Mod` representation.

Complete bound default shortcut map:

| Shortcut | Action |
| --- | --- |
| `Ctrl`/`Cmd` + `K` | Open command palette |
| `Ctrl`/`Cmd` + `S` | Save now |
| `V` | Select tool |
| `W` | Wall tool |
| `Ctrl`/`Cmd` + `Z` | Undo |
| `Ctrl`/`Cmd` + `Shift` + `Z` | Redo |
| `Ctrl`/`Cmd` + `D` | Duplicate selection |
| `Delete` / `Backspace` | Delete the selection |
| `←` / `→` / `↑` / `↓` | Nudge selection by 0.01 m |
| `Shift` + arrow key | Nudge selection by 0.1 m |
| `Escape` | Cancel drawing and return to Select |
| `Enter` | Finish drawing a wall run |

The following commands are deliberately unbound by default and remain available through registered buttons, the Commands menu, palette, and shortcut editor: shortcut settings; new/open/export project; library/editor tours; back to projects; 2D/3D view; Rectangle room, Door, Window, Furniture, Dimension, Label, and Measure tools; import plan; calibrate scale; fit/zoom; layer add/rename/delete; and all 3D level, cutaway, wall, and camera actions. `tool.rectangle-room` intentionally has no default shortcut, but the shortcut editor can bind it. Card-specific, per-layer-row, property, and form actions remain direct target actions rather than no-argument palette commands.

Fixed gestures are discoverable in the shortcut editor but are not editable one-shot commands: hold `Space` while dragging to pan; hold `Shift` while drawing to constrain a wall or while clicking entities to extend the selection; type a length after anchoring a wall or rectangle room; and press `Tab` during that draft to toggle its bearing lock.

## Formats and limits

Inputs:

- Plan backgrounds: PNG, JPEG, WebP, or PDF, validated by file signature and MIME type.
- Editable projects: `.floorplannito` archives created by this app.
- SVG, HEIC, and arbitrary 3D model import are not supported.

Outputs:

- `.floorplannito`: archive format version 1, a STORE-only ZIP containing `manifest.json`, `project.json`, and referenced raster assets with SHA-256 integrity values. Exports contain project document schema v2; format-version-1 imports accept schema-v1 or schema-v2 project documents and migrate schema v1 to v2. Every entry uses ZIP method 0; compressed entries and data descriptors are rejected during import.
- SVG: clean vector plan output, optionally including local raster backgrounds.
- PNG: rasterized plan at 1×, 2×, or 4× with white or transparent background.

Each image/PDF input is limited to 100 MiB. Before archive assets are persisted, PNG chunks and CRCs, WebP RIFF chunks/padding and image payload, or JPEG frame/scan/terminal EOI structure are walked completely with bounded checks. PNG IHDR, JPEG SOF (within the first 4 MiB of marker data), and WebP VP8/VP8L/VP8X dimensions are also parsed before decoding; animated WebP is unsupported. Each raster or rendered PDF page is limited to 16,384 pixels per axis and 50,000,000 pixels. PDFs are limited to 100 pages and 200,000,000 aggregate rendered pixels; PDF.js embedded images are capped at 50,000,000 pixels with a 64 MiB canvas-area budget, and rendered PNG output is capped at 128 MiB in aggregate. PDF pages are rendered sequentially with annotations and XFA disabled; the source PDF is not retained.

Project archives are limited to 250 MiB, 128 MiB total stored content, 252 entries, 100 MiB per raster asset, 1 MiB for `manifest.json`, and 16 MiB for `project.json`. Import verifies matching central/local metadata, non-overlapping bounded data ranges, and CRCs, then reads entry views directly from the already bounded archive bytes without decompression. Password-protected PDFs and encrypted/ZIP64 project archives are unsupported.

Project documents are limited to 25,000 entities in total. Per-collection limits are 100 layers, 8,000 vertices, 5,000 walls, 5,000 openings, 3,000 furniture items, 1,000 custom furniture definitions, 2,000 labels, 2,000 dimensions, 250 backgrounds, and 250 assets. Collection lengths and the aggregate count are checked before element schema parsing.

Geometry is stored internally in metres; metric and imperial settings control parsing and display. Drawing lengths accept plain decimals or the metric/imperial notation shown above, but not scientific notation, comma-separated numbers, relative coordinates, or polar expressions. Imported backgrounds start at a provisional scale and need two-point calibration for meaningful measurements.

### Current simplifications

- Walls are straight segments; curved walls are not modeled.
- Furniture is made from application-owned 2D symbols and 3D primitives, not arbitrary model files.
- Room floors and automatic 3D cutaways are derived only for isolated closed wall loops where every vertex has degree two. Branched, intersecting, nested, or otherwise complex wall networks may not produce a room floor/cutaway even though their walls remain editable and visible.
- The 3D view is a preview, not an editor; edits happen in 2D.
- Capacity and persistence depend on browser storage quotas and device resources. The bounded file preflight and work budgets reduce resource exposure but do not make browser decoders infallible; large allowed imports can still consume substantial memory.

## Development

Requirements: Node.js 24 LTS and npm. Install exactly the locked dependency tree before working:

```sh
npm ci
npm run dev
```

Quality commands:

```sh
npm run typecheck
npm run lint
npm test             # existing Vitest unit suite
npm run test:unit    # same unit suite, explicit name
npm run build
npm run verify       # typecheck + lint + unit + production build
npx playwright install chromium
npm run test:e2e     # Chromium smoke tests; starts Vite on 127.0.0.1:4173
```

The E2E suite blocks and reports non-local network requests. Vite development mode does **not** use the production Nginx security headers; validate deployment headers against the container or equivalent production server.

## Container deployment

The multi-stage image builds with a digest-pinned Node 24 Alpine image and serves only `dist/` through a digest-pinned stable `nginx-unprivileged` image. Nginx runs as UID 101 on port 8080. The image includes a local `/healthz` health check, SPA fallback routing, no-cache HTML, one-year immutable caching for Vite's hashed `/assets/`, and production security headers.

```sh
docker build -t floor-plannito:local .
docker run --rm --name floor-plannito -p 8080:8080 floor-plannito:local
curl -fsS http://127.0.0.1:8080/healthz
```

No volume or Docker database is needed. The container is stateless and has no writable application-data assumption: each visitor's IndexedDB remains on that visitor's device, keyed to the public web origin, not inside the container.

For internet deployment, place a TLS-terminating reverse proxy or load balancer in front of container port 8080:

```text
https://plans.example.test/  --HTTPS-->  reverse proxy  --HTTP-->  floor-plannito:8080
health probe:                            GET /healthz
```

Redirect HTTP to HTTPS, pass the original host and scheme, do not strip the response security/cache headers, set suitable request/time-out limits, and do not expose an unintended alternate origin. A dedicated, long-lived origin/subdomain is recommended because changing scheme, hostname, or port changes which IndexedDB data users can reach. HTTPS provides a secure context for browser APIs and prevents in-transit modification; it does not encrypt data at rest in the browser. If a proxy adds headers, test the final public response and avoid conflicting duplicate CSP values.

The supplied CSP permits same-origin scripts/styles, local/blob PDF workers, and same-origin/blob/data images; it denies network connections, objects, frames, framing, base URLs, and form submission. COOP is enabled; COEP is intentionally not set because local Blob/image/PDF workflows do not require cross-origin isolation. Keep application dependencies and both pinned base-image digests updated as part of normal deployment maintenance.

## Architecture and persistence

- React and Zustand/Immer provide the application shell, document state, undo/redo, and editor state.
- Dexie schema version 1 stores the optional profile/settings, project documents, and raster asset blobs in IndexedDB. Current project documents use schema v2. Schema-v1 rows migrate in memory when loaded and are written as schema v2 only on the next normal save, so migration does not create a hidden revision. Autosave uses persisted revisions to detect conflicting writes from another tab.
- The SVG editor owns wall/furniture/annotation interaction and calibration. Geometry utilities derive wall blocks and simple closed rooms.
- `pdfjs-dist` and its bundled local worker render PDF pages; Three.js is loaded as a lazy same-origin chunk for 3D; `fflate` writes STORE-only project ZIP archives.
- A `.floorplannito` archive format version 1 contains strict JSON schemas and only referenced PNG/JPEG/WebP assets in ZIP method-0 entries. Archive format, project document schema, and Dexie schema versions are independent. Import accepts project document schema v1 or v2, migrates v1 to v2, validates paths, local and central entry metadata, counts/sizes, schema references, complete raster structure, MIME signatures, and asset hashes without inflating entries, then creates an independent schema-v2 project with new IDs. Export writes project document schema v2 while retaining archive format version 1.

The server never receives project data because it only serves static files. Backup/restore is therefore explicit: export a project archive, preserve it independently, then use **Open project file** on the library screen to restore a new local copy.

## Browser, performance, and security notes

Use a current desktop release of Chromium, Firefox, or Safari with IndexedDB, Web Workers, WebGL, Canvas, `crypto.subtle`, and modern ES module support enabled. The automated browser smoke test targets Chromium. Mobile and old/embedded browsers are not a supported editing target. Private-browsing modes may reduce storage durability; browser quota and persistence policies vary.

All file work occurs in the page process and can use significant CPU and memory. Import only files you trust, keep backups before large operations, and keep the browser, container base images, and dependencies patched. The project does not claim an independent security audit. See [SECURITY.md](SECURITY.md) for reporting and deployment responsibilities.

## Dependencies and license

Runtime functionality uses Dexie, React, Zustand/Immer, Zod, PDF.js, Three.js, and fflate. Their own licenses and notices remain applicable to redistributed bundles and images; review the locked dependency tree for your distribution obligations.

Floor Plannito is licensed under the Apache License 2.0. See [LICENSE](LICENSE).
