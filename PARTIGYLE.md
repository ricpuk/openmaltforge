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

## Pre-brew planner

Enter each target OG, fermenter litres, transfer loss, dilution, evaporation rate and boil time. Use volumes at a common temperature. The planner works backward from the wort needed at final gravity, including transfer loss. It subtracts post-boil dilution and adds evaporation to find the required pre-boil volume. For example, 26 L before a 2 L boil-off with no dilution needs 24 × 35 / 26 ≈ 32.3 gravity points for an OG of 1.035.

Estimate the first and second runnings SG. The planner solves each blend using the share (required SG − second SG) / (first SG − second SG). It flags unreachable blends. The comparison with a prior collection uses its recorded volumes and your assumed gravities. A suggested pre-boil water substitution applies only if enough stronger wort is available.

**Create two batches from plan** scales the grist in its existing proportions using catalog potentials and estimated mash efficiency. The water calculation covers collection, grain retention and mash dead space. Check assumptions before brewing, especially if using adjunct sugar, extract or unequal temperature bases. The new pair has no measurements or inventory deductions. **Save both batches** edits the open pair instead.

## Designer

Open /designer and select **Recipe type → Parti-gyle** to use the current
recipe as wort A, or choose **+ New parti-gyle recipe** for a fresh draft.
Saved recipes reopen on **Shared mash**. Edit the grain bill, rests,
rinse and water there. **Save mash profile** stores a named copy of the
hot steps, strike volume, grain absorption, dead space and efficiency.
The two fermenter volumes and the gravities of the first and second runnings
belong to the recipe. Loading an older profile ignores its gravity values.
The blend estimate requires the runnings gravities as well as both volumes.
Changing a mash profile leaves grain weights and both wort schedules unchanged.

Use **Wort A** and **Wort B** for separate names, volumes, targets, hops,
yeast, boil and fermentation. The optional kettle
selector reuses saved boil-off, dilution and loss settings by kettle name.

Check efficiency under Shared mash and runnings gravities under Blend assumptions.
The current grain estimate assumes the target blend proportions and final
volumes. **Scale grain** fits the grain weights to both targets. The model
assumes grain supplies the extract. Check sugar and extract additions manually.

**Save recipe** stores one Library entry. **Brew both** scales and saves the
recipe and creates two linked planned batches with blank readings and no
inventory deductions. Earlier linked pairs and legacy saved plans can be
copied into Designer from Recipes. Their original records stay separate.
