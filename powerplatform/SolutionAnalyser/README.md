# Solution Analyser (Power Platform solution)

Packages the Forge apps from `docs/` as **Solution Analyser**, a Power Platform solution
(publisher `SolutionAnalyser`, prefix `sa`) whose apps save everything in Dataverse.
Nothing under `docs/` is changed: the build copies the apps and transforms the copies.

## What the build does

`python3 build.py --out dist --version 1.0.0.0`

1. Copies the hub (Forge), App Atlas, Dataverse Diagram, Process Canvas, Project Planner and
   Requirements, with the shared `Forge/*.js` files, into `dist/webresources/`.
2. Renames Forge to Solution Analyser in the visible text.
3. Removes Google: sign-in, Firebase (`fb.js`), Firestore sync and Google Fonts. Fonts are
   embedded from `src/fonts/` (IBM Plex Sans, JetBrains Mono; OFL licences alongside).
   The build fails if any Google or Firebase reference is left.
4. Adds `src/sa-store.js`, which stores each app's saved work in Dataverse tables through the
   Web API (see *Storage*). Outside a Dataverse web resource path it runs in test mode and
   keeps data in the browser.
5. Generates the solution from `model/SolutionAnalyser.dd.txt` (tables, columns, choices,
   forms, views) with `tools/solution.py`: `dist/solution/` and
   `dist/SolutionAnalyser_<version>.zip` (unmanaged). Two security roles, a model-driven app
   and a sitemap that opens each tool as a web resource.
6. Builds the test copies in `dist/test/<App>/` (one per app, for the Claude artifacts).

Check the zip with `pac solution unpack` / `pac solution pack` (passes with PAC CLI 1.39.3).
It has not been imported into a live environment yet.

## Storage

| App key | Table |
| --- | --- |
| hub solutions / projects | `sa_solutionimport` (zip as a note) / `sa_project` |
| Dataverse Diagram | `sa_diagram` |
| Process Canvas | `sa_processboard` |
| Project Planner | `sa_plan` |
| Requirements | `sa_requirementset` |
| App Atlas reviews | `sa_appreview` |
| other IndexedDB stores | `sa_storeditem` (notes, 4 MB parts) |
| settings | `sa_usersetting` (per user) |

Deployment tracking tables (`sa_environment`, `sa_solutionversion`, `sa_deployment`,
`sa_componentchange`, `sa_releasenote`) are in the model for the auto documentation flows
described in `model/processes/*.bpnl.txt` (Process Canvas).

## Files

- `model/SolutionAnalyser.dd.txt` – Dataverse Diagram source: tables, choices, forms, views.
- `model/processes/*.bpnl.txt` – Process Canvas source for the four processes;
  `SolutionAnalyser.board.json` is the same as a board.
- `tools/dd_model.js`, `tools/pc_board.js` – run the real apps headless to read the model
  and validate the processes.
- `tools/mock_dataverse.py` + `tools/e2e_dataverse.js` – end to end test of the storage layer
  against a mock Web API.
- `tools/templates/` – XML boilerplate for a user-owned table.
