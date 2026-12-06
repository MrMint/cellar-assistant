# Cellars-Shelves · design note (round A, part cellars)

Answers N-01 to N-06, W-11 and W-12. The shared rules are `round-a/kit-rules.md`; this board applies them and adds none.

## What is primary

- **Index:** the cellar cards. One card is one door.
- **A cellar (shelf, friend, brand, finished, elsewhere):** the tile grid. The sticky bar is how you narrow it.

## Hierarchy

**Cellar card (N-01, N-02).**
1. The four-up picture strip stays on top, untouched (N-01 is a keep).
2. Name in `t-head`, with `Edit` as the line's one end mark.
3. Line 1, `t-cap sub`: the count and what is open. `27 items · 5 open`.
4. Line 2, `t-cap muted`: the types. `3 beers · 21 wines · 2 spirits · 1 tea`. One type reads `Wine`.
5. Every card has both lines, so every card is the same height. An empty cellar reads `Empty` with a blank second line.
6. Shared by you: `With Maya Chen · 13 items`. A friend's cellar: one 32 px avatar spanning both lines, then `Maya Chen · 6 bottles · 1 open`.

**Sticky bar (N-03, N-04).**
1. The bar stays sticky (N-03 is a keep).
2. A segment is the count over the label. No glyph.
3. Order: the `Open` chip, `All`, then the types in KIT order (beer, wine, spirit, coffee, tea, sake). Only types the cellar holds appear.
4. The header above it carries the cellar's name and its total (`27 items`); `All` carries the live count.

**Item tile (N-05, N-06).**
1. Picture, or the no-photo plate.
2. Name, always two lines tall (`.nm2`, 40 px), so every tile in a row is the same height.
3. Meta line 1: `2016 · Barbera`. An open bottle keeps its `Open · 70%` badge on the picture. In the finished view the line is `Finished Nov 30`.
4. Meta line 2: the maker.
5. Verdict foot, one row: the owner's stars (75 px, gold), the score in `t-head`, and the heart as the row's last mark. Nothing floats over the picture.

**List row.** Name on one line. Meta on one line, `year · style · maker`, ending in the owner's stars. No heart.

## Components

Kit §5 CSS, pasted whole: `.cmeta`, `.tx`, `.nm2`, `.rl`, `.sec-h`, the verdict foot. Kit §6 helpers, pasted whole: `cellarLine`, `kindsLine`, `count`, `unitOf`, `label`, `styleFact`, `yearOf`, `dateFact`.
Board-only helpers: `yearStyle`, `kindsIn`, `kindFacts`, `unitIn`.
Data beside the cast: `FACTS` (year and stored style fields per item) and `TODAY`. The recast generator should carry both.

## States

All 21 keep their names and still render: index, index-loading, index-error, empty, add, edit, edit-refused, shelf, arrange, by-maker, finished, no-match, shelf-empty, elsewhere, friend, brand, brand-empty, brands, brands-none, maker, maker-new. No new state.

## Rejected

- A glyph, a count and a word in each segment. Three things in 60 px read as clutter (N-04).
- The heart floating over the picture or beside the name. It had no line of its own (N-06).
- Names that take one, two or three lines. Rows of tiles ended at different heights (N-05).
- The year written into the name. It is a fact, so it leads the meta line.
- Counts pushed to the right edge of a heading. The count follows the heading.
- "Drinks" and "bottles" for everything. A coffee and tea drawer holds bags (W-12).
- Hiding the maker line when the grid is grouped by maker. Two meta lines on every tile keeps the grid even.

## Rules sibling boards keep

- A cellar's count is `cellarLine(kinds, open)`; never a typed noun.
- A meta line is text only, facts joined by ` · `, at most two lines, one end mark per line.
- The tile's name block is always two lines; a row's name is always one.
- The heart sits at the end of the tile's verdict foot. Rows carry none.
- A no-photo plate breaks its name between words and never cuts it at the sides (W-11).
- A date that is a fact is `dateFact`: `Nov 30` this year, `Nov 30, 2025` otherwise.
- Seven segments (a cellar with all six types) do not fit at 44 px. Kit §1.5 moves the `Open` chip to the search row. The fixture has no such cellar, so it is not drawn here.

## Revision (round A, after the critic) · this section wins where it differs from the text above

- **Tile plate:** a no-photo tile shows the kind glyph alone; the name is below it once (S4). Named plates stay only where no name follows (the cellar card's mosaic). This departs from the KIT's "75 px and up: the name" plate rule.
- **Shelf header** is the same on Cellar-flow: back, name over count, "Edit" (owner only), view toggle. The cellar card on the index has no "Edit".
- **Empty states, one form:** 28 px glyph, `t-head` title, one action. Creating is solid ("Add an item", "New cellar"); clearing a search or filter is ghost. An empty cellar draws no count, no search row, no strip and no view toggle.
- **Loading:** skeleton only; the words are for screen readers.
- **Maker groups:** inside a maker's group a name starts after the maker ("Alte Reben", not "Weingut Lindenhof Alte Reben").
- **Finished:** while the shelf shows finished bottles, a pressed "Finished" chip with a cross sits where "Open" was; tapping it goes back.
- **Makers:** the Cellars tab is current on the list and on a maker. The second segment reads "In your cellars" and counts every cellar of yours. The list says its order ("most items first").
- **Index:** empty cellars sort last.
- **`edit` vs `edit-refused`:** both draw Home Cellar. `edit` shows "Delete cellar" live; `edit-refused` is after the tap: the row dims and says "Holds 27 items. Empty it first."
- **`elsewhere`:** a match in another cellar leads; the "No item matches" block shows only when nothing matches anywhere.
- **"Make cellar"** is dimmed until the cellar has a name (`aria-disabled`, RA-4).
- **Photos on the lead shelf (S20):** see `NEEDS_SEED_PHOTO` after `CAST:end`; stand-ins until the seed has photos.
- **Not done:** P19 (a friend's shelf does not say whose stars are empty), S21 (declined: kit-rules §1 ends a long meta line in an ellipsis), W-15.
