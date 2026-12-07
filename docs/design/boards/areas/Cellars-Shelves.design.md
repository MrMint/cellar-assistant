# Cellars-Shelves · design note (round A, part cellars)

Answers N-01 to N-06, W-11 and W-12. The shared rules are `round-a/kit-rules.md`; this board applies them and adds none.

## What is primary

- **Index:** the cellar cards. One card is one door.
- **A cellar (shelf, friend, brand, finished, elsewhere):** the tile grid. The sticky bar is how you narrow it.

## Hierarchy

**Cellar card (N-01, N-02).**
1. The four-up picture strip stays on top, untouched (N-01 is a keep).
2. Name in `t-head`, with `Edit` as the line's one end mark.
3. Line 1, `t-cap sub`: the count and what is open. `27 bottles · 5 open` (L7, D18: a cellar counts bottles; one kind keeps its noun, `20 bags`).
4. Line 2, `t-cap muted`: the types. `3 beers · 21 wines · 2 spirits · 1 tea`. One type reads `Wine`.
5. Every card has both lines, so every card is the same height. An empty cellar reads `Empty` with a blank second line.
6. Shared by you: `With Maya Chen · 13 items`. A friend's cellar: one 32 px avatar spanning both lines, then `Maya Chen · 6 bottles · 1 open`.

**Sticky bar (N-03, N-04).**
1. The bar stays sticky (N-03 is a keep).
2. A segment is the count over the label. No glyph.
3. Order: the `Open` chip, `All`, then the types in KIT order (beer, wine, spirit, coffee, tea, sake). Only types the cellar holds appear.
4. The header above it carries the cellar's name and its total (`27 bottles · 5 open`); `All` carries the live count.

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
- **Shelf header** is the same on Cellar-flow: back, name over count, "Edit" (owner only). The view toggle sits in the toolbar row, after the sort (A34). The cellar card on the index has no "Edit".
- **Empty states, one form:** 28 px glyph, `t-head` title, one action. Creating is solid ("Add an item", "New cellar"); clearing a search or filter is ghost. An empty cellar draws no count, no search row, no strip and no view toggle.
- **Loading:** skeleton only; the words are for screen readers.
- **Maker groups:** inside a maker's group a name starts after the maker ("Alte Reben", not "Weingut Lindenhof Alte Reben").
- **Finished:** while the shelf shows finished bottles, a pressed "Finished" chip with a cross sits where "Open" was; tapping it goes back.
- **Makers:** the Cellars tab is current on the list and on a maker. The second segment reads "In your cellars" and counts every cellar of yours. The list says its order ("most items first").
- **Index:** empty cellars sort last.
- **`edit` (A30):** Delete cellar is disabled from the start (40%), its reason "Holds 27 items. Empty it first." beside it. `edit-refused` draws the same frame; the lead drops the step.
- **`elsewhere`:** a match in another cellar leads; the "No item matches" block shows only when nothing matches anywhere.
- **"Make cellar"** is dimmed until the cellar has a name (`aria-disabled`, RA-4).
- **Photos on the lead shelf (S20):** see `NEEDS_SEED_PHOTO` after `CAST:end`; stand-ins until the seed has photos.
- **Not done:** P19 (a friend's shelf does not say whose stars are empty), S21 (declined: kit-rules §1 ends a long meta line in an ellipsis), W-15.

## Refined (2026-12-05)

The board now carries the round 4 Track A "Today, refined" layer (`style-explore/STYLES-4-refined.md`), unchanged from `r4/refined/refined-build.py`, plus a round 6 cellars block and the lead's control standard (`style-explore/r6/CONTROLS-STANDARD.md`). Palette unchanged; new token values are added inside the token block (spacing 4 8 12 16 24 32 48, radii 4/6/8/16, weights 200/300/400/500, the photo fade and the photo-caption inks). No state, control or word was removed.

- Cellars: page title 34/38 300, cellar card names 24/28 300, mosaic 184 px with portrait cells and label plates.
- Shelf: photo-filled 300 px tiles, 12 px gap, caption on the fade; `Open · 50%`, `In your cellars` and `Finished` badges ride the top-left.
- No-photo tiles are the label plate with a 64 px drawn glyph.
- List views (Finished, Elsewhere, Makers) are one `card` panel per group with hairlines, 40 px inset thumb; group heads are 20/24 300.
- The sort button, count strip, view switch and filter chips are outlined controls.
- Controls keep a 3:1 boundary (owner rule): outlined controls are no fill + 1 px `edge-2`, radius 6; a selected chip is `sel` + 1 px ink outline + ink; a selected segment is `sel` + inset 1 px ink ring + ink; segmented strips are outlined as a group. Primary stays solid teal. Fields keep their `edge-2` outline. Toasts keep their outline.
- Containers lose their outline: cards, tiles, rows, sheets, the share card, the recipe plate, panels. Lists of rows are one `card` panel with `hair` lines between rows.
- Empty, error and permission heads are 20/24 at 300.
- Lined up with the other areas: sheet titles (`.sheet-h`, `.bsh`) are 24/28 300, letter-spacing -.015em, while the global `t-title` stays 30/34. The opened or added date (`Opened Jul 15 ›`) and the friends/everyone average are `act-ink` text, because anything tappable must look tappable. A disabled ghost button is the same control at 40% opacity, keeping its solid `edge-2` outline (`aria-disabled`, RA-4).

## Round 8 (2026-12-06) · this section wins where it differs from the text above

- **Drink soon leads the Cellars index (RA-18).** Moved from Home. A compact panel: at most three rows, then "See all" with the count (79 in the demo seed). Each row is a page row to the bottle page; there is no one-tap Open. It is drawn only when a cellar of yours holds bottles, so `empty` has none. `index-pressed` presses its second row.
- **"Cellars · Recipes" (RA-18).** The segment once read "Your bar". Recipes opens on Make now (Recipes-Browse).
- **Makers (L1-07, L5-20).** Monogram rows, as on the item page, in one panel with a chevron each. "Maker" everywhere. `brands-pressed`.
- **Item rows (L1-01, L3-13).** Finished, elsewhere and by-date rows are page rows with a chevron. Your rating leads the meta as "4.5 ★"; unrated says nothing. Names wrap to two lines. Separators are `edge`, inset to the text.
- **An empty cellar's card (L3-16)** is one well with the cellar glyph, not four skeleton cells.
- **Empty and error (L3-17, L3-19).** The §4 frame everywhere: a 48 px glyph in a 96 px disc. A way forward is solid (New cellar, Add an item); a retry is an outline (Try again).
- **The maker picker (L3-12)** sits in a panel with 8 px of padding; options are radios in a listbox.
- **New cellar.** Make cellar is disabled until there is a name, and says why: "Add a name first" (aria-describedby). `add-keyboard`: the sheet above the keyboard, Return reads Done. `add-busy`: the primary as a spinner.
- **Photo captions (L4-09).** The fade reaches 80% within 22 px, so the caption's second and third lines hold contrast.
- Frame (R8 §1): 54 px status bar (white over the camera), home indicator, tab bar 64 + 34, sheets keep their primary above the inset. Toasts sit 12 px above the tab bar, say Undo or View only, and pause while focused or hovered.

### Doors

| Row | Opens | Cue |
|---|---|---|
| Drink soon row | the bottle page · Cellars-Pour | chevron |
| Drink soon "See all" | the drink-soon list · Cellar-flow | text button |
| Recipes segment | Recipes, on Make now · Recipes-Browse | segment |
| Cellar card | that shelf | whole card |
| Item row (finished, elsewhere) | the item page | chevron |
| Maker row, maker group head | the maker's page | chevron |
| Maker option | sets the item's maker | radio |
| Co-owners | the people step in the sheet | chevron |

### Accessibility

| Control | Role | Name | Announces |
|---|---|---|---|
| Drink soon row | link | "Woodward Canyon Dry White Riesling, sealed · ended jan 2011" | — |
| See all | button | "See all 79 to drink soon" | — |
| Cellars · Recipes | group of toggle buttons, aria-pressed | "Cellars", "Recipes" | pressed |
| Maker row | link | "Hoshizora Shuzo, maker, 3 sakes" | — |
| Maker picker | listbox › option, aria-selected | maker name | selected |
| Sort picker | listbox › option, aria-selected | sort name | selected |
| Make cellar | button, aria-disabled, aria-describedby "Add a name first", aria-busy while saving | "Make cellar" | disabled, busy |
| Empty and error | role="alert" on error | the head | — |

### Desktop (next round)

The index becomes a grid of cellar cards with Drink soon as a three-row panel at its top left. The New cellar and Edit sheets become 480 px dialogs (L5-04); the maker picker an anchored 320 px popover.

### Lead corrections (round 8)

- **No stars on unrated items (L3-14).** Shelf and maker tiles draw the star row and score only when you rated the item, matching Add-bottle. An unrated tile's foot holds just the heart.
- **Radio ring:** an unselected radio is a 1.5 px `ink-3` ring, per the lead's correction to R8 §2. `edge-2` measured 2.83:1 on card in dark.

## Round 8 sweep (2026-12-06) · tab bar and loose ends; this section wins where it differs

- **Tab bar (RA-18 (1)).** kit-rules' five slots, Home · Cellars · ＋ · Lists · Map, at 64 + 34. The four tabs are links; the lit one carries the `sel` pill, an ink label at 700 and `aria-current="page"` (the pill alone parts from the bar at about 1.5:1, so the label weight and `aria-current` carry the state). ＋ is neutral (owner, 2026-12-06): `raised` fill, 1.5 px `ink-3` ring, ink glyph, `sel` when pressed; it keeps its size and its "Add …" name.
- **Lit tab:** Cellars, on every state.
- **More is gone.** The old bar's More slot was this board's only More door; it is removed with the slot. Its rows now live where RA-18 (2) puts them (Friends, Taste profile, Your recap and Stamps under Me). The Me slot is gone too: Me is the avatar on tab roots.
- **Me avatar** (kit-rules `me-avatar`, badge included) at the right end of the Cellars index header, after New cellar, on `index`, `index-pressed`, `index-loading`, `index-error` and `empty`. It pushes the Me page (Shell-Me). Shelf, maker and edit pages are pushed, so they have none.
- **Doors.** Home: Landing. Cellars: back to the index. Lists: Social-Lists. Map: the Map board.

### Accessibility (tab bar)

| Control | Role | Name | Announces |
|---|---|---|---|
| Tab (Home, Cellars, Lists, Map) | link | the tab's word | "current page" on the lit tab |
| ＋ | button | "Add …" (where it adds) | opens the camera |
| Me avatar | link | "Me, 1 friend request" ("Me" with none) | pushes the Me page |

## c-cellars designer round (2026-12-06) · this section wins where it differs

- **Toolbar (A34).** The Tiles/Rows toggle moves from the header to the toolbar row: search, sort, toggle. A long cellar name gets the header's width less Edit (about 270 px, two lines). The field's placeholder is "Search"; its label still names the cellar.
- **Count line (D18, L7).** "27 bottles · 5 open" on the shelf, as on the index card.
- **Finished rows (Q-20).** One meta line: "5.0 ★ · Finished Nov 30". No "lasted N days": the span is two dates already in This bottle, and a second line would break the row rule.
- **Search keeps the sort (Q-21).** Typing filters; the order stays the shelf's. "Best match" is offered in the sort sheet while a search is on, never switched to by itself (no surprise moves under the thumb).
- **Empty cellar (Q-22).** No search row, as drawn: there is nothing in it to find. `elsewhere` now searches Home Cellar (fixture `full`, "Pliny"): nothing here, "In Lake House Fridge 1" leads. Finding a bottle across all cellars is Home's search (RA-18 (7)).
- **Similar (D16, A139).** New state `similar`: "Zapata" on Home Cellar finds Catena Zapata (and its maker row), then the app's "Similar" group (Norton Reserva Malbec). The board stands in style for the app's match by meaning.
- **A friend's shelf (Q-23).** Tiles show the friend's own rating, the shelf owner's verdict, in `ink-2` stars, never gold (gold is only yours). The tile's name reads "Test Two's rating 4 stars". Your own rating is on the item page.
- **Saving a cellar (Q-24).** Cancel is disabled while the save runs (the request cannot be taken back halfway); the primary shows the spinner and the word "Saving".

### States
`similar` is new (manifest step from the lead); `elsewhere` changes fixture and cellar.

## Sweep 2 (2026-12-06)

- **NV (D21).** Billecart-Salmon Brut Rosé is the seed's non-vintage bottle: wherever this board draws its meta, it
  reads "NV" (e.g. "NV · Champagne"), never blank or "–".
