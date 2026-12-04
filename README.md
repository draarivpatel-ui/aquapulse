# AquaPulse

AquaPulse is an offline-first interactive environmental-action planner for urban stormwater. It helps a neighborhood compare where rain gardens, bioswales, and tree trenches should be placed to reduce runoff volume and capture sediment, nutrients, and microplastic particles before they reach local waterways.

The catchment shown in the planner is a synthetic example, not a real parcel. The map panel says so on the page.

The project is a pure static HTML, CSS, and vanilla JavaScript application. There is no build step, no runtime package install, no external asset request, no account system, and no server-side dependency.

## Quick start

Open `index.html` directly in a browser for the basic application, or serve the directory locally so the offline cache can register:

```sh
python3 -m http.server 8000
```

Then open the printed loopback address in a browser. All assets are local.

## Judge demo

The first screen includes a **Start 30-second Judge Demo** button. It:

1. Loads the main street corridor scenario with the **High maintenance** plan selected. The application default is Standard maintenance.
2. Places a five-part rain garden, bioswale, and tree trench portfolio.
3. Walks through six guided steps for exactly 30 seconds.
4. Updates the live estimate card with runoff reduction, TSS capture, microplastic capture, lifecycle cost per liter, and a deterministic summary code.

The estimate card is a planning estimate, not a measurement and not a static screenshot. It is recalculated locally whenever an input changes, and it names the maintenance plan behind its numbers. For the demo portfolio the model gives:

| Maintenance plan | Runoff retained | TSS captured | Microplastics captured |
| --- | ---: | ---: | ---: |
| High (used by the demo) | 42.3% | 51.2% | 49.6% |
| Standard (application default) | 39.5% | 44.8% | 43.3% |
| Basic | 34.0% | 33.0% | 31.8% |

Quote the 42.3% runoff-retention figure only together with its High maintenance assumption.

## What the planner measures

| Output | Meaning |
| --- | --- |
| Before runoff | Modeled annual liters reaching the waterway without the selected portfolio |
| After runoff | Before runoff minus water retained in soil or stone storage |
| Filtered liters | Treatment throughput entering one or more practices, including water that may be slowly released cleaner. Water treated upstream and again at the outfall is counted twice, so this can exceed annual runoff |
| Treated at least once | Modeled annual liters entering at least one practice, with repeat polishing counted only the first time |
| TSS capture | Modeled kilograms of total suspended solids removed from discharge |
| Microplastic capture | Modeled particle count removed from discharge |
| Nutrient capture | Modeled kilograms of total nitrogen and total phosphorus removed from discharge |
| Cost per liter filtered | First-year and ten-year lifecycle cost divided by annual treatment throughput |
| Marginal value | Loss of benefit when one installation is removed from the active portfolio |

## How the model works

AquaPulse uses a transparent deterministic planning model in `model.js`:

- Surface runoff coefficients start at 0.90 for roofs, 0.86 for pavement, and 0.24 for landscape.
- Landscape runoff is adjusted for soil. All runoff coefficients are adjusted for slope.
- Annual rainfall is distributed across a six-bin storm ladder: 5, 10, 20, 32, 50, and 75 mm representative storms.
- Each candidate site receives a fixed share of catchment runoff and a normalized pollution weighting.
- Device storage is estimated as footprint area times ponding depth times void ratio.
- Soil infiltration during a seven-hour event is added to effective storage.
- Capture rises exponentially with the ratio of effective capacity to routed event volume and is capped by practice type.
- Direct event-depth inputs outside the interactive ladder are normalized to a finite 0 to 500 mm planning range before calculation.
- TSS, microplastic, nitrogen, and phosphorus removal use fixed practice-specific treatment assumptions.
- Upstream outflow routes to the outfall bench, so distributed and downstream practices interact instead of being scored independently.
- Never-treated and previously treated water are tracked separately, so the treated-at-least-once total counts repeat polishing only once.
- The empty-portfolio case closes mass balance: after runoff equals before runoff, and captured loads are zero.

The result is useful for comparison and communication. It is not a substitute for infiltration testing, utility locating, hydraulic design, local permits, or professional engineering review.

## Project files

| Path | Purpose |
| --- | --- |
| `index.html` | Static application shell and content structure |
| `styles.css` | Responsive visual design and print styling |
| `model.js` | Deterministic stormwater and cost model |
| `app.js` | Browser interaction, rendering, demo flow, and exports |
| `sw.js` | Offline asset cache |
| `manifest.webmanifest` | Install metadata |
| `favicon.svg` | Local vector icon |
| `tests/run_tests.py` | Python test runner and static integrity tests |
| `tests/jsc_model_tests.js` | JavaScriptCore deterministic model tests |
| `SLINGSHOT_1MIN_VIDEO_SCRIPT.md` | Plain ASCII one-minute pitch script |
| `SUBMISSION_PACK.md` | Challenge fit, pilot plan, budget, safety, and measurement framework |

## Run the deterministic tests

Use Python 3 on macOS. The test runner invokes the system JavaScriptCore binary for the model suite:

```sh
python3 tests/run_tests.py
```

The runner reports exact pass and fail counts. It checks deterministic model outputs, mass balance, validation behavior, required files, offline cache integrity, local-only asset references, ASCII script constraints, and prohibited-content hygiene.

## Submission materials

- Video script: `SLINGSHOT_1MIN_VIDEO_SCRIPT.md`
- Submission pack: `SUBMISSION_PACK.md`

Both are drafts for local use. Nothing in this repository submits, deploys, or uploads the project.

## Privacy and provenance

AquaPulse runs locally, uses no analytics, and stores no personal information. The catchment, sites, pollutants, and costs are synthetic planning examples rather than measurements of a real parcel. Any real implementation should replace the assumptions with local measurements and qualified review.
