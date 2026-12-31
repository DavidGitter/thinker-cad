# Thinker CAD

A local, browser-based 3D solid modelling editor inspired by Tinkercad. No backend, no account:
projects are stored in the browser (IndexedDB).

## Run

Needs Node.js 22.12 or newer.

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # static files in dist/
npm test           # unit tests (geometry, file formats, editing operations)
npx playwright install chromium
npm run test:e2e   # browser tests
```

## Features

- Box, cylinder, sphere, cone, ring and text; click or drag onto the scene
- Sliders with editable numbers for ring radius, wall and resolution, sides, and edge bevel
- Move and rotate (gizmo, direct dragging, or exact numbers), grid and angle snapping
- Resize knobs on a selected shape: underside corners and edges for width and depth, top for
  height; hold Shift to keep proportions
- Size labels along the edges of a selected shape; click one to type a new value
- Place the selection on the ground
- Solid / hole, group / ungroup, union, subtract, intersect
- Mirror mode: an arrow per axis flips the selection
- Align mode: three dots per axis line shapes up by their start, middle or end
- Duplicate, copy / paste, workplane on any face, ruler
- Start page with a preview of every workspace: create, rename, delete, share as a JSON file
- The Thinker CAD logo leads back to the start page
- Undo / redo, autosave, `.tcad.json` project files
- Import and export STL, OBJ, 3MF, GLB (millimetres, Z up; GLB is converted to metres, Y up)

## Controls

| Input | Action |
| --- | --- |
| Drag empty space / right-drag | Orbit |
| Middle-drag, wheel | Pan, zoom |
| Shift+click | Add to selection |
| T, R | Move, rotate |
| W, M, H | Workplane, ruler, toggle hole |
| D | Place on ground |
| F, L | Mirror mode, align mode |
| Arrows (Alt: up/down, Shift: x10) | Nudge |
| Ctrl+Z / Ctrl+Y, Ctrl+C / V / D / A | Undo / redo, copy / paste / duplicate / select all |
| Ctrl+G / Ctrl+Shift+G | Group / ungroup |

## Layout

```
src/app         commands and keyboard shortcuts
src/components  toolbar, shape library, inspector, status bar, dialogs
src/editor      Three.js viewport
src/geometry    Manifold kernel in a Web Worker, importers, exporters
src/document    saved data model; holds shape parameters, never Three.js objects
src/state       Zustand stores (document with history, editor UI)
src/storage     IndexedDB and autosave
```

## Known limits

- The geometry kernel is [Manifold](https://github.com/elalish/manifold) (mesh based). There is no
  STEP export, fillet or chamfer; those would need something like OpenCascade.js behind the worker.
- Imported meshes that are not watertight can be placed and exported but not grouped.
- Only a single shape can be resized at a time.
- Bevels on text, groups and imported models take seconds to compute, only round outward edges,
  and can remove parts thinner than twice the bevel.
- Ungrouping a group that was stretched unevenly approximates children rotated at odd angles.
- A multi-colour group takes a single colour.
- No desktop (Tauri) packaging yet.
