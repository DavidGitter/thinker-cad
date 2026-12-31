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

## Run with Docker

Instead of installing Node, from the project folder:

```sh
docker compose -f docker/compose.yaml up -d --build
```

Then open http://localhost:8080. Workspaces and settings are stored as files in the
`thinker-cad-data` volume and survive updates and restarts. There is no login, so the port is only
open to your own computer.

| To | Run |
| --- | --- |
| Update after `git pull` | `docker compose -f docker/compose.yaml up -d --build` |
| See the logs, for example if it does not start | `docker compose -f docker/compose.yaml logs` |
| Stop (your data is kept) | `docker compose -f docker/compose.yaml down` |

Adding `-v` to `down` also deletes the volume with all workspaces.

To keep the files in a folder instead, replace `data:/data` in `docker/compose.yaml` with for
example `./data:/data` (that is `docker/data`). Create the folder first; it must be writable by user
id 1000.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Type-check and build into `dist/` |
| `npm run preview` | Serve the build locally |
| `npm test` | Unit tests |
| `npm run test:e2e` | Browser tests (first run `npx playwright install chromium`) |

## Your data

Workspaces are saved automatically: with Docker in the volume, otherwise in the browser's storage,
where clearing site data deletes them. The two are separate. To move, keep or share one, download it
as a `.tcad.json` file with the share button on the start page, and open it elsewhere with the import
button in the editor.

Models can be imported and exported as STL, OBJ, 3MF and GLB.

## Controls

| Input | Action |
| --- | --- |
| Drag empty space, middle-drag, wheel | Orbit, pan, zoom |
| Shift+click, Shift+drag | Select several shapes, select an area |
| Esc | Back to move, then deselect |
| T, R | Move, rotate |
| F, L | Mirror, align |
| D, H | Place on ground, toggle hole |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl+G, Ctrl+Shift+G | Group, ungroup |
