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

The planner estimates the first and second runnings SG from the current mash. It solves each blend using the share (required SG − second SG) / (first SG − second SG) and flags unreachable blends.

**Create two batches from plan** scales the grist in its existing proportions using catalog potentials and estimated mash efficiency. The water calculation covers collection, grain retention and mash dead space. Check assumptions before brewing, especially if using adjunct sugar, extract or unequal temperature bases. The new pair has no measurements or inventory deductions. **Save both batches** edits the open pair instead.

## Designer

Open /designer and select **Recipe type → Parti-gyle** to use the current
recipe as wort A, or choose **+ New parti-gyle recipe** for a fresh draft.
Saved recipes reopen on **Overview** with the first and second runnings
for each kettle at the top. The shopping list combines both worts before
checking inventory and counts the shared mash once. Manually entered
shopping quantities stay editable. New drafts start on **Recipe & blend**.
Select a mash profile there,
edit the grain bill and water additions, and review the blend alongside them.
Salts, water sources and acid settings belong to the recipe and are applied
once to the shared mash. The profile stores mash rests,
strike water, grain absorption, dead space, efficiency and the litres to
collect as first and second runnings. Loading a profile leaves the recipe
grain bill, fermenter targets and both wort schedules unchanged.

Enter each beer’s fermenter volume and gravity points on **Wort A** and
**Wort B**. Entering 55 points sets OG to 1.055. Each wort has its own
boil, transfer losses, dilution, hops, yeast and fermentation.

**Recipe & blend** uses the grain bill and efficiency to estimate total
litre-points. Runnings SG is estimated for two well-mixed batch collections using strike
water, grain absorption, dead space and collection volumes. The planner
shows how much water to add before each draw. It assumes retained wort
mixes with the second addition. Fly sparging or uneven mixing may give
different results. Historical samples and saved strength ratios are ignored.
The planner checks how much each kettle needs from each collection and
reports leftovers or shortages. **Use all runnings** offers feasible
fermenter volumes for the two targets when there is a unique solution.
**Scale grain** optionally changes the grain bill to match the required
average strength. The model assumes grain supplies the extract.

**Save recipe** stores one Library entry. **Brew both** keeps the entered
grain bill and creates two linked batches with blank readings and no
inventory deductions. Existing historical brews keep their original plans.
