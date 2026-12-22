# All-bottles · design note (qa2, FRESH-5 and HOME-5)

One list of every bottle you own, or every open one, whichever cellar it is in.

## Today

Not built. Home's Open rail stops at 20 and its See all goes to `/cellars` when you have more than one cellar (`continue.ts` `openSeeAllHref`: "no cross-cellar Open view exists"). Home's total is plain text. The parts are built: `CellarList` with its chips, Arrange, tiles, rows, table and pane.

## Why a new route

`/cellars/all`, a child of Cellars. It is the cellar list with a wider source, not a new kind of screen: same component, no cellar id. A sheet or a chip on Cellars could not hold 170 tiles with search and Arrange.

## Hierarchy

1. The bottles, as the cellar's own photo tiles.
2. Where each one is: the tile's third line is its cellar, with the shelf glyph.
3. Open and the kinds, then search and Arrange.

A bottle in two cellars is two tiles, because the question is where to walk. Identical bottles in one cellar stay one tile with ×N, as today.

## Reused

`CellarList`, `ListTile` and `CellarTile`, the row, `ArrangeSheet`, `ShelfTable`, the pane, `EmptyState`, the outlined See all button. Nothing new in the kit. Two small changes:

- **Third line.** The cellar takes the maker's place on a tile. Arranged by Cellar, the heading says the cellar and the maker comes back. Rows keep both ("Lake House Fridge · Three Floyds"). The desktop table gains a Cellar column after the name.
- **Arrange.** Cellar stands where Location is: a rack means nothing outside its cellar, and inside a cellar's group the bottles run by location. Arranged by Cellar, the jump button reads "Jump to a cellar".

No Edit, no Share, no visibility line, no "14 to finish" row: those belong to one cellar.

## Doors

| From | Tap | To |
| --- | --- | --- |
| Home | "225 bottles ›" (was text) | the list |
| Home, Open | See all | the list with Open on (`?open=1`) |
| Cellars | All bottles, first row above Drink soon | the list |
| The list | a tile or row | the item (L1); hold opens quick look |
| The list, by Cellar | a group's heading | that cellar |
| The list, desktop | a tile | the pane; its cellar row goes to that cellar |
| The list | back | Cellars, or Home when you came from there |

With one cellar there is nothing to gather: the Cellars row is not drawn, and both Home doors go to that cellar, as `openSeeAllHref` does now.

## States

`list` 225 bottles in 7 cellars · `open` 34, the kinds recounted, each badge its open bottle's · `arrange` (Select there is board Select-phone) · `by-cellar` · `rows` · `scrolled` long names under the short bar · `no-match` · `empty` · `loading` · `one-failed` the cellar is named with its count, the total says "165 of 225", the rest works · `error` nothing loaded · `door-cellars` · `door-home` · `desktop` list · `desktop-pane` list and pane.

Fixtures: `full` for all but `empty`, which is `first-run`. A missing one: no fixture makes one cellar fail, so `one-failed` needs a stubbed answer.

## What counts as yours

Cellars you own and cellars you co-own (Lake House Fridge, with Maya Chen), the set `myCellars(section: MINE)` returns. A friend's cellar you can only look at never counts. Every number is bottles (A238).

## What the server must add

- **A list across cellars.** `Viewer.itemGroups(first, after, sort, status, types, search)` returning the same `CellarItemGroupConnection`, over the MINE cellars. Grouped by item and cellar.
- **The cellar on each group**: id and name.
- **Counts before the list is in**: bottles, open, and bottles per kind, for the header and the chips. Paging is by 100 today and the client arranges the whole set; 170 groups is two pages. Past about 1,000 groups the server should arrange.
- **Which cellars did not answer**, as ids with their known bottle counts, instead of failing the whole query. If the build reads one table and a single cellar cannot fail, drop `one-failed` and keep `error`.

## Existing screens that change

- Home: `components/home/TodayHeader.tsx` (`collectionLine` becomes the button, and the desktop meta line a link), `components/home/continue.ts` (`openSeeAllHref`).
- Cellars: `components/cellar/Cellars.tsx`, one row above `DrinkSoonPanel`.
- The list: `components/cellar/list/CellarList.tsx`, `load.ts`, `ListTile.tsx`, `ArrangeSheet.tsx`, `ShelfTable.tsx`, `model.ts`.

## Rejected

- Open bottles as their own screen: two lists to learn, and Open is already a chip.
- A cellar filter beside the kinds: arranging by Cellar groups them, and one cellar's own page is the filter.
- The cellar as a fourth line, or on the photo: the photo keeps only state, and four lines crowd a 173 px tile.
- A segment on Cellars (Cellars, Bottles, Recipes): it hides the cellars behind a mode.

## Doubts

- A tile no longer names the maker. In this fixture most names carry it; "Dog Days" does not. Rows, By maker and search still have it.
- Seven kinds plus Open make each segment 44 px wide at 390. At 360 they fall to 40; the strip should scroll there.
