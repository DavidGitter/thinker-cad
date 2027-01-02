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

## Run with accounts

`npm run dev` has no login and keeps workspaces in the browser. To have accounts, where everyone
sees only their own workspaces, run the server:

```sh
ADMIN_PASSWORD='choose-a-long-one' npm start   # http://localhost:8080, files in ./data
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `ADMIN_USERNAME` | `admin` | Name of the admin account |
| `ADMIN_PASSWORD` | none, required | At least 8 characters; change it here and restart |
| `REGISTRATION` | `false` | `true` lets anyone who can open the app create an account |

## Run with Docker

Copy `docker/.env.example` to `docker/.env`, set the admin password there, then:

```sh
docker compose -f docker/compose.yaml up -d --build
```

Open http://localhost:8080. Accounts, workspaces and settings are stored in the
`thinker-cad-data` volume and survive updates and restarts. The port is only open to your own
computer; put an HTTPS reverse proxy in front before opening it to others.

To only build the image, without Compose, run this from the project folder:

```sh
docker build -f docker/Dockerfile -t thinker-cad .
```

To keep the files in a folder instead, replace `data:/data` in `docker/compose.yaml` with for
example `./data:/data` (that is `docker/data`). Create the folder first; it must be writable by user
id 1000.

| To | Run |
| --- | --- |
| Update after `git pull` | `docker compose -f docker/compose.yaml up -d --build` |
| See the logs, for example if it does not start | `docker compose -f docker/compose.yaml logs` |
| Stop (your data is kept) | `docker compose -f docker/compose.yaml down` |

Adding `-v` to `down` also deletes the volume with all workspaces.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Type-check and build into `dist/` |
| `npm run preview` | Serve the build locally |
| `npm test` | Unit tests |
| `npm run test:e2e` | Browser tests (first run `npx playwright install chromium`) |

## Your data

Workspaces are saved automatically: with accounts on the server, otherwise in the browser's storage,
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
| Click empty space | Deselect and back to move |
| Drag Sketch extrusion onto a flat face | Draw on it; **Create** makes a shape |
| T, R | Move, rotate |
| Rotation rings | Drag along the ring for 45° steps, pull outwards for 1° steps, or type |
| F, L | Mirror, align |
| D, H | Drop onto the object beneath or the ground, toggle hole |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl+G, Ctrl+Shift+G | Group, ungroup |
