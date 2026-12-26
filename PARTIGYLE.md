# Parti-gyle brewing

Open **Batches → + Parti-gyle**. Select two open batches in the same database. Enter the entire grain bill on A and leave the grain list empty on B. The link leaves the recipe library and stock movements alone. Choose **Save both batches** to persist the link. The paired view uses litres, Celsius and specific gravity. Its labels are in English.

## Brew day

Record the mash once. The rest editor follows the number of hot mash rests on A. The HLT ramp and hold values are planning notes. Prepared sparge and actual sparge are separate. A and B have separate boil-off, boil duration, additions of dilution water, pressure, pH, volumes, gravity readings and learnings. Use each native batch sheet for dated fermentation samples, hop additions and packaging.

- Blend modelling assumes the same volume exchanged in each direction. Leave exchange blank if unknown.
- Combined mash efficiency uses both pre-blend volumes and gravities, planned grain weights and catalog extract potentials. Missing potentials suppress the estimate. The individual batch efficiency tiles are blank for linked batches.
- Projected OG uses pre-boil extract divided by the volume after evaporation and dilution. Check the readings if total gravity points change substantially during a boil. The warning threshold is 5%.
- Actual ABV requires OG and FG. A dry hop in the schedule is a plan.

## Reuse

**Plan another brew** creates two planned batches with fresh identifiers and blank measurements. It does not deduct stock. Each saved pair supplies equipment profiles and a mash schedule to other pairs. Schedule reuse requires the same number of rests. Profile changes apply inside the paired view. Ordinary recipe design retains the global equipment settings.

Shared metadata lives on the primary batch. Export JSON before deleting the primary if you need its journal. The export is a snapshot for reference. Use the application's database backup for restoration. Edit in one tab at a time because the host application saves the entire database state.

## Tests

Run `node dev/tests/partigyle.cjs` and `go test ./internal/store ./internal/db ./web`. Build with `go build -o openmaltforge ./cmd/openmaltforge`.

## Bookmarks and multiple tabs

Use the recipe or batch name to copy its link or open it in a new tab. Links resolve by record ID even after renaming. Paired brews have a stable link at `/partigyle/{primary-batch-id}`. Batch sheets and labels use `/batches/{id}/sheet` and `/batches/{id}/labels`.

When the tab becomes visible or regains focus, it requests the database and application revision headers. A warning appears if another save or deployment changed them. The app does not automatically reload, merge changes, or block saves. Keep a copy of unsaved edits before reloading. Use one editing tab at a time.
