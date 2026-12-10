# Add-desktop-scan · design note (decisions, part 1 · 2026-12-07, revised after the critic round)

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
| Can't tell | `?` badge, `What is it?` · `✦ Couldn’t tell` · `Finish`. |
| Menu | Glyph well, `✦ Looks like a menu` · `2 pages` · `Scan it`. |
| Recipe | Chef's-hat well, `✦ Looks like a recipe` · `Read it`. |
| Near match | The candidate's photo, `Grão Vasco Dão` · `2010 · Red wine` (what the label says) · `Is this it?` · `Finish`. |
| Added | `✓` badge, the name, `2 bottles now` only on a +1, `Undo`. |
| Failed | `!` badge, `Too blurry to read`, `Replace photo` (RA-20 keeps desktop's wording). |

Can't-tell, near-match, which-one, menu and recipe rows count in `to finish`. The header is `11 photos · 6 to finish`; the rest is on the badges. Reading rows show their own progress (each bar at a different fill), so the queue never looks frozen.

## States

| State | Shows |
|---|---|
| `scan` | Auto lit, empty drop zone, the 560 drop dialog (RA-20). |
| `scan-sorting` | Eight photos just dropped: the dialog becomes two panes (RA-20's To finish). Photos left; the right pane shows the selected photo `Reading the photo` and a skeleton. Loading. |
| `scan-mixed` | Eleven rows: labels added and asking, a menu (2 pages), a recipe, a can't-tell, a near match, a failed. The menu row is selected: its pages, `Not a menu` and `Scan it`. Overflowing. |
| `scan-what` | The can't-tell row selected: `What is it?`, `✦ Couldn’t tell`, the six kinds with keys 1–6, then `Menu` (7) and `Recipe` (8), `Finish later`. |
| `scan-which` | The Corralejo row selected: `Which one?`, four tequilas, `✦ Likely` on the first, keys 1–4, `Finish later` · `None of these`. |
| `scan-is-this` | The Grão Vasco row selected: the read (`2010`), the candidate card (`2012`, `1 bottle in Home Cellar`), `Not this` · `Edit` · `Add the 2010`. |

The dialog's top edge is pinned 28 px below the window top, so going from `scan` to `scan-sorting` it
grows down and sideways, never from its centre.

The phone board covers:

- a drop of one kind (all labels, or one menu): it behaves as the phone's `to-label` / `to-menu`;
- `routing-off`: identical to Add-desktop `add`;
- error rows and the which-one dialog: Add-desktop's own.

## Doors

- A row → selects it; its question fills the right pane. `Finish` does the same.
- `Scan it` → Menu with the pages carried. `Read it` → the recipe read. `Not a menu` → `What is it?` for those pages.
- `Add the 2010` → adds that bottle, Undo on the row. `Not this` → the read becomes New. `Edit` → the draft.
- In `scan-what`, a kind or key 1–6 → that label read; 7 → Menu; 8 → Recipe; `Finish later` or Esc
  → back to the rows.

## What I rejected

- **Splitting the drop into three dialogs.** The person dropped one batch; one list answers it.
- **A phone list in a lone 560 px modal once the queue grows.** The critic's #15; RA-20's two panes use the width.
- **Starting the menu scan by itself.** A menu scan sends a location and costs a read; it waits
  for the tap.

## Open

Menu and recipe rows left when the dialog closes have no home in To finish today (flagged).
