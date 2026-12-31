# Thinker CAD

A local, Tinkercad-style 3D modelling editor that runs in the browser.

## Getting started

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
git clone https://github.com/DavidGitter/thinker-cad.git
cd thinker-cad
npm install
npm run dev
```

Then open http://localhost:5173.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Type-check and build into `dist/` |
| `npm run preview` | Serve the build locally |
| `npm test` | Unit tests |
| `npm run test:e2e` | Browser tests (first run `npx playwright install chromium`) |

## Your data

Workspaces are saved automatically in the browser's storage, so clearing site data deletes them.
To keep or share one, download it as a `.tcad.json` file with the share button on the start page.

Models can be imported and exported as STL, OBJ, 3MF and GLB.

## Controls

| Input | Action |
| --- | --- |
| Drag empty space, middle-drag, wheel | Orbit, pan, zoom |
| Shift+click | Select several shapes |
| T, R | Move, rotate |
| F, L | Mirror, align |
| D, H | Place on ground, toggle hole |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl+G, Ctrl+Shift+G | Group, ungroup |
