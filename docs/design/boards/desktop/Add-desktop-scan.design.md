# Add-desktop-scan · design note (decisions, part 1 · 2026-12-07)

The photo router (plan D.3) on the desktop Add dialog. Drawn only where the layout really differs
from Add-desktop's `add` and `add-run`. Everything else is covered by the phone board
(`areas/Capture-Scan`).

## Where desktop differs, and why

On the phone the camera holds one photo at a time, so a menu or recipe can move the camera. On
desktop the person drops a batch, and one drop can hold labels, a menu and a recipe at once. The
dialog cannot move into one mode for all of them, so each routed photo becomes a row with one tap.

## Hierarchy

1. **Drop zone.** With `Auto` lit it reads `Drop labels, menus or recipes`.
2. **Tabs:** `Auto` · `Label` · `Menu` · `Recipe`, Auto first. A tab the router picked for a
   single-kind drop carries the sparkle.
3. **Rows**, one per photo, in Add-desktop's run list.

## Row statuses added

| Status | Row |
|---|---|
| Routing | `Reading the photo`, with the bar. |
| Label found | `Reading the label`, kind as meta. Then Add-desktop's own rows. |
| Can't tell | `Couldn’t tell from the photo` · `What is it?` · `Finish`. |
| Menu | Glyph well, `Looks like a menu` · `2 pages` · `Scan it`. |
| Recipe | Glyph well, `Looks like a recipe` · `Read it`. |

Can't-tell, menu and recipe rows count in `to finish`.

## States

| State | Shows |
|---|---|
| `scan` | Auto lit, empty drop zone. |
| `scan-sorting` | Eight photos just dropped, most `Reading the photo`. Loading. |
| `scan-mixed` | Ten rows: labels added and asking, one menu (2 pages), one recipe, one can't-tell, one failed. Overflowing. |
| `scan-what` | The `What is it?` view: the photo, the six kinds with keys 1–6, then `Menu` (7) and `Recipe` (8), `Finish later`. |

The phone board covers:

- a drop of one kind (all labels, or one menu): it behaves as the phone's `to-label` / `to-menu`;
- `routing-off`: identical to Add-desktop `add`;
- error rows and the which-one dialog: Add-desktop's own.

## Doors

- `Scan it` → Menu with the pages carried. `Read it` → the recipe read. `Finish` → `scan-what`.
- In `scan-what`, a kind or key 1–6 → that label read; 7 → Menu; 8 → Recipe; `Finish later` or Esc
  → back to the rows.

## What I rejected

- **Splitting the drop into three dialogs.** The person dropped one batch; one list answers it.
- **Starting the menu scan by itself.** A menu scan sends a location and costs a read; it waits
  for the tap.

## Open

Menu and recipe rows left when the dialog closes have no home in To finish today (flagged).
