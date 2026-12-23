# All-bottles · design note (qa2, FRESH-5 and HOME-5)

One list of every bottle you own, or every open one, whichever cellar it is in.

## Today

Not built. Home's Open rail stops at 20 and its See all goes to `/cellars` when you have more than one cellar (`continue.ts` `openSeeAllHref`: "no cross-cellar Open view exists"). Home's total is plain text. The parts are built: `CellarList` with its chips, Arrange, tiles, rows, table and pane.

## Why a new route

`/cellars/all`, a child of Cellars. It is the cellar list with a wider source: same component, no cellar id. A sheet or a chip on Cellars could not hold 170 tiles with search and Arrange.

## Hierarchy

1. The bottles, as the cellar's own photo tiles.
2. Where each one is: the tile's third line is its cellar, with the shelf glyph.
3. Open, then the kinds, then search and Arrange. Select in the header's right corner (board Select-phone).

A bottle in two cellars is two tiles, because the question is where to walk. Identical bottles in one cellar stay one tile with ×N, as today.

## Rules the board draws

- **Third line.** The cellar takes the maker's place. When the name doesn't carry its maker, the maker follows the style on the line above ("Wild beer · Little Otter…"). A name carries its maker when it holds any word of the maker's name longer than two letters that is not a trade word (brewing, winery, estate, roasters…); 44 of 170 tiles here don't. Arranged by Cellar, the heading says the cellar and the maker comes back to its own line. Rows keep both ("Lake House Fridge · Three Floyds").
- **Open is a switch**: a tick box, the word and a count, 12 px clear of the kinds and never lit like one. It keeps one width, so the kinds don't move when its count changes.
- **Kinds stay in place.** Every kind you own keeps its slot, at 0 too, in quieter ink. A kind counts inside Open; Open counts inside the kind. "All" means any kind.
- **The strip scrolls** off the screen's edge with four and a half kinds in view at any width, and never under 48 px each (56 at 390, 50 at 360). The chosen kind is scrolled into view.
- **The line under the title** is "8 cellars", or the number of matches while searching: the strip already has the counts. Under the short bar it names the filter: "Wine · 73 bottles", "Open wine · 4 bottles". Arrange stays in that bar, so Jump is in reach at any depth.
- Every number is bottles (A238). The pane and quick look lose "15 of 170", which counted tiles; their arrows stay.

The Open switch, the scrolling strip and the kept zeros are the cellar list's, so one cellar gets them too.

## Doors

| From | Tap | To |
| --- | --- | --- |
| Home | "225 bottles ›" (was text) | the list |
| Home, Open | See all | the list with Open on (`?open=1`) |
| Cellars | All bottles, first row above Drink soon | the list |
| The list | a tile or row | the item (L1); hold opens quick look |
| The list | Select | selecting (Select-phone) |
| The list, by Cellar | a group's heading | that cellar |
| The list, desktop | a tile | the pane; its cellar row goes to that cellar |
| Nothing matches | Clear search, or Clear filters | the whole list |
| The list | back | Cellars, or Home when you came from there |

With one cellar there is nothing to gather: the Cellars row is not drawn, and both Home doors go to that cellar, as `openSeeAllHref` does now.

## States

`list` · `open` · `open-kind` Wine and Open together · `none-open` a kind with nothing open · `arrange` · `by-cellar` · `rows` · `scrolled` long names under the short bar · `narrow` 360 wide · `no-match` · `empty` · `loading` · `error` · `door-cellars` · `door-home` (with Drink tonight's row) · `desktop` · `desktop-pane`.

Reused from existing boards, not drawn again: Jump (Cellars-Shelves; it reads "Jump to a cellar" when arranged by Cellar), and the desktop table, which gains a Cellar column after the name.

## What counts as yours

Cellars you own and cellars you co-own, the set `myCellars(section: MINE)` returns. A friend's cellar you can only look at never counts.

## Server work

- `Viewer.itemGroups(first, after, sort, status, types, search)` over the MINE cellars, returning `CellarItemGroupConnection`, grouped by item and cellar. One query: it answers or it fails.
- The cellar on each group: id and name.
- Bottle counts before the list is in: total, open, per kind, and open per kind.
- Paging is by 100 and the client arranges the whole set; past about 1,000 groups the server must arrange.

## Fixtures missing

- `empty`: an account with two cellars and no bottles (`first-run` has one cellar, which never reaches this page).

## Existing screens that change

- Home: `components/home/TodayHeader.tsx` (`collectionLine` becomes a link, on both widths), `components/home/continue.ts` (`openSeeAllHref`).
- Cellars: `components/cellar/Cellars.tsx`, one row above `DrinkSoonPanel`.
- The list: `components/cellar/list/` `CellarList.tsx`, `load.ts`, `ListTile.tsx`, `ArrangeSheet.tsx`, `ShelfTable.tsx`, `model.ts`.

## Rejected

- Open bottles as their own screen: two lists to learn, and Open is already a filter.
- A cellar filter beside the kinds: arranging by Cellar groups them, and one cellar's own page is the filter.
- The cellar as a fourth line, or on the photo: the photo keeps only state, and four lines crowd a 173 px tile.
- The maker before the style: a long maker would push the style off the line.
- A segment on Cellars (Cellars, Bottles, Recipes): it hides the cellars behind a mode.
