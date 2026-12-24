# Solution Analyser (Power Platform solution)

Packages the Forge apps from `docs/` as **Solution Analyser**, a Power Platform solution
(publisher `SolutionAnalyser`, prefix `sa`) whose apps save everything in Dataverse. Version 2 adds the **Inventory**, which replaces the
IMaaS Solution Inventory and fills itself in by scanning each environment.
Nothing under `docs/` is changed: the build copies the apps and transforms the copies.

## What the build does

`python3 build.py --out dist --version 2.0.0.7`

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
6. Adds the Inventory page from `src/Inventory/` (written for this solution, not a copy of a Forge app).
7. Generates `dist/SolutionAnalyserFlows_<version>.zip` with `tools/flows.py`: the three flows.
8. Builds the test copies in `dist/test/<App>/` (one per app, for the Claude artifacts).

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

## Inventory

One page over the inventory tables: which version of each solution is in which environment, what
needs attention, and lists of apps, flows, reports, deployments, component history, release notes,
security roles and groups, service accounts, mailboxes, documents, lessons and links.

- **Collect.** `Scan an environment` (cloud flow) reads one environment with *List rows from
  selected environment* and leaves raw rows in `sa_scan`. `Scan every night` asks for one per
  environment. *Scan now* on the page reads its own environment directly and asks for the others.
- **Work in.** `src/Inventory/core.js` turns those rows into the inventory when the page is next
  opened. The tables and views therefore show a night's scan only after someone opens the page.
- **Never lost.** The scan writes facts (versions, dates, state). It fills a purpose, owner,
  description or link only when it is empty. Rows removed by a person stay removed.
- **No doubles.** Row IDs are worked out from what the row is about, so scanning twice, or two
  people opening the page together, writes the same rows.
- **History.** Components added, removed or renamed, and cloud flows whose definition changed, are
  recorded from the second scan on. Edits inside an app, table or form are not compared.
- **From version 1.** *Import ▸ Solution Inventory records* copies the `isi_` tables of the IMaaS
  Solution Inventory when it is in the same environment. That solution is not changed.

- **What's relevant.** Choose which solutions are yours, in which environments. `sa_solution.sa_relevance` holds
  the choice, `sa_installation.sa_relevance` the exceptions (ours in Test, someone else's in Shared) and
  `sa_environment.sa_solutionscope` whether an environment counts and whether new solutions in it do. Empty means
  relevant, so nothing disappears on an upgrade. The rest is hidden, not deleted, and not read: the page keeps
  `sa_skipsolutions` on each environment for the flow. The app's *Relevant …* views go by the solution and the
  environment; exceptions for one environment show only on the Inventory page.

- **Relevant solutions in every app.** `src/sa-pull.js` runs on every page and brings each relevant solution into the hub,
  App Atlas, Process Canvas and the rest, and again when its version changes. Unmanaged here: the page exports it
  (`ExportSolutionAsync`). Unmanaged elsewhere: the page or the nightly scan asks *Fetch a solution* (an `sa_scan` row of kind
  `zipask`), which exports it and leaves the zip in `sa_scan`. A page that is waiting takes it in as it lands, any other when it opens. Nothing is exported until a choice has been saved under *What's relevant*. The rules are `toPull()`
  in `core.js`; the hub's *Solutions* list says what isn't there and why.
  A solution's details in the Inventory have *Open in*: Dataverse Diagram, App Atlas, Process Canvas and the hub, at that solution.
  Limits: managed-only solutions can't be exported; an edit without a new version number isn't noticed; exporting needs
  a role that may export solutions. Solution imports belong to the person whose page saved them, so someone with only
  *Solution Analyser User* sees the ones their own pages took in.

### Setting it up

1. Import `SolutionAnalyser`, then `SolutionAnalyserFlows` and give it a Dataverse connection. Its
   account needs to read solutions, flows, teams, roles and users in every environment to scan.
2. Turn on all three flows.
3. Open the Inventory, choose *Scan now*, then *+ Add ▸ Environment* with the URL of each other one.
4. Under *What's relevant*, untick what isn't yours and save. The apps pull in the rest.

## Files

- `model/SolutionAnalyser.dd.txt` – Dataverse Diagram source: tables, choices, forms, views.
- `model/processes/*.bpnl.txt` – Process Canvas source for the four processes;
  `SolutionAnalyser.board.json` is the same as a board.
- `tools/dd_model.js`, `tools/pc_board.js` – run the real apps headless to read the model
  and validate the processes.
- `tools/mock_dataverse.py` + `tools/e2e_dataverse.js` – end to end test of the storage layer
  against a mock Web API.
- `src/Inventory/` – the Inventory page: `core.js` (rules), `data.js` (Dataverse and test copy),
  `page.js` (screens), `sample.js` (the made-up tenant in the test copy).
- `tools/flows.py` – the scan flows. `tools/test_inventory.js` checks the rules;
  `tools/e2e_inventory.js` checks the page against the mock, which refuses any column, lookup or
  text length the generated solution doesn't have. `tools/e2e_pull.js` checks relevant solutions reach the apps.
- `tools/templates/` – XML boilerplate for a user-owned table.
