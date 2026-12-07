# Cellars-Bottles · design note (round A, part cellars)

Answers N-07, N-08, W-12, W-14 and W-24 on the item page that lists your bottles. The page top is the shared block described in `combined/Cellar-flow.design.md`; this note covers what is particular here.

## What is primary

Your bottles of this item, and the one you will drink next. The page top above them is identity and verdict, kept short so the bottle card is on the first screen.

## Hierarchy

1. **Page top**, as on Cellar-flow: `Add photo` plate (none of this board's four items has a photo), title without the year, one meta line, the description, the verdict row ending in the heart.
2. **Your bottles (W-12).**
   - The heading is `Your ` + the item's noun, with the count right after it: `Your beers 1`, `Your bottles 2`. `Add` is the line's end mark.
   - The card's first row is the cellar: its name and a chevron, a door to that cellar. When the item sits in more than one cellar, each cellar gets its own row with its count as the row's fact (`Home Cellar · 1 bottle`). With one cellar the heading already has the count, so the row shows the name alone.
   - Then one row per bottle: the level glyph, the state (`Sealed`, `70% left`, `Finished`), and a sub-line with its date (`Added Nov 3`, `Opened Nov 30`).
   - The selected bottle shows its state at the large size. The state is the level alone (`70% left`), never `Open · 70% left`, so it cannot wrap beside `Check in` (W-14).
3. Your rank, your log, about.

## Components

The page block `scratch/cellars-page.css` and the kit §6 helpers, pasted whole. Added here: `.bcel` (the cellar row) and `.botl` (the bottle list inside the card).
Board-only helpers: `factOf(id, kind)` and `cellarUnit(id, adding)`.
Data beside the cast: `FACTS`, `CELLAR_KINDS` (the types each cellar holds, so its count takes the right noun) and `NEEDS_SEED` (two descriptions). The recast generator should carry the first two.

## States

All 23 keep their names and still render: page, add, wine, rebuy, photo, photo-denied, photo-failed, open-bottle, finish-ask, finished, many, menu, delete, share, share-code, none, nocellar, cellars-loading, cellars-error, bottles-loading, bottles-error, recipe-draft, recipe-private. No new state.

- A page with a description: page (Pliny the Elder), add, wine, many (Ridge Lytton Springs).
- A page with no description: finished (Catena Zapata), none (Allagash White). The verdict follows the meta line directly.
- The two recipe states share the `.hero` rule, so their hero is 240 px too. Nothing else on them changed.

Doors: the plate opens the display photo camera; the cellar row opens that cellar on Cellars-Shelves; the quote and `Add a note` open the note on Cellars-Pour.

## Rejected

- `1 in Lake House Fridge` beside the heading. It mixed a count and a place in one phrase, and said neither well (W-12).
- The cellar name on every bottle's sub-line. With several bottles it repeats on every row.
- `29 bottles` for a mixed cellar in the add sheet. Home Cellar holds beer, wine, spirit and tea, so it is `29 items`.
- `Add bottle` for a beer. The button takes the item's noun: `Add a beer`, `Add 2 beers`, `Beers` on the stepper.
- `Sep 26, 2026` and `today` as dates. Every date here is `dateFact`: `Sep 26`, `Oct 9, 2025`, `Dec 2`.

## Rules sibling boards keep

- The item page heading is `Your ` + plural noun, count on the heading. A count appears once.
- A cellar's count takes its noun from the types it holds (`cellarUnit`), never a fixed "bottles".
- A bottle's large status is the level or the state alone, one line.
- Sheets take the item's noun where the type is known (`Delete this bottle`, `Photo of this beer`) and "item" where it is not (`Add an item` on the tab bar).

## Revision (round A, after the critic) · this section wins where it differs from the text above

- **The item page is Cellars-Pour's (RA-14).** The bottle block, the compare button and the "Seen at" card are copied from Cellars-Pour by `scratch/rv-cellars-bottles-1.mjs`. See that board's note for the block's parts and words.
- **This board no longer selects a bottle.** There is no "Your bottles" heading, no row per identical sealed bottle and no separate "Your log" card. Identical sealed bottles are one row grouped by the day they were added (`Added Oct 9, 2025 · 2 bottles`).
- **Doors:** Check in, Pour…, the date rows, Your log and Everyone open Cellars-Pour. `finish-ask`'s "Finished" opens "How was it?" there.
- **States:** `finished` leads with the live bottle (`70% left`) and shows the finished one as a row with "Put back". `none` reads `No beers` with a single row "Add a beer". `page-more` is the same page scrolled to its foot (RA-13).
- **`add` and `wine` differ now:** `add` opens on the beer, `wine` on the wine with "Other vintage". "Already open" is off by default.
- **Camera:** `photo-denied` has no shutter; it offers "From photos" and "Open Settings". `photo-failed` hides the viewfinder corners. The shutter is at full strength.
- **Menu and toast:** the menu says "Add photo" when the item has none. The re-buy toast has Undo only.
- **Share card:** shows the owner's rating first, then everyone's.
- **Needs seed:** descriptions for Pliny the Elder and Ridge Lytton Springs are written on the board (`NEEDS_SEED`), not from the fixture.

## Refined (2026-12-05)

The board now carries the round 4 Track A "Today, refined" layer (`style-explore/STYLES-4-refined.md`), unchanged from `r4/refined/refined-build.py`, plus a round 6 cellars block and the lead's control standard (`style-explore/r6/CONTROLS-STANDARD.md`). Palette unchanged; new token values are added inside the token block (spacing 4 8 12 16 24 32 48, radii 4/6/8/16, weights 200/300/400/500, the photo fade and the photo-caption inks). No state, control or word was removed.

- The item page takes Cellars-Pour's refined page as is (RA-14): same type, plate, verdict, bottle block, section heads and spacing.
- Steppers in Add to cellar are outlined discs (`edge-2`); the switch keeps its outline.
- The camera's ghost buttons on glass use an `ink-3` outline (5.7:1 over a white photo; `edge-2` there is 2.46:1).
- "Mark finished", "Keep it" and "Not yet" are outlined ghosts; Delete keeps its danger outline.
- The recipe hero plate and the share card lose their outline.
- Controls keep a 3:1 boundary (owner rule): outlined controls are no fill + 1 px `edge-2`, radius 6; a selected chip is `sel` + 1 px ink outline + ink; a selected segment is `sel` + inset 1 px ink ring + ink; segmented strips are outlined as a group. Primary stays solid teal. Fields keep their `edge-2` outline. Toasts keep their outline.
- Containers lose their outline: cards, tiles, rows, sheets, the share card, the recipe plate, panels. Lists of rows are one `card` panel with `hair` lines between rows.
- Empty, error and permission heads are 20/24 at 300.
- Lined up with the other areas: sheet titles (`.sheet-h`, `.bsh`) are 24/28 300, letter-spacing -.015em, while the global `t-title` stays 30/34. The opened or added date (`Opened Jul 15 ›`) and the friends/everyone average are `act-ink` text, because anything tappable must look tappable. A disabled ghost button is the same control at 40% opacity, keeping its solid `edge-2` outline (`aria-disabled`, RA-4).

## Round 8 (2026-12-06) · this section wins where it differs from the text above

- **The item page is Cellars-Pour's (RA-14, L3-11, L3-12).** Bottle rows with a ghost next act ("Pour…", "Put back", "Add another"), the ten-cell level, and Your rank as a panel with the "#5" tile. Identical sealed bottles share one row: "2 beers" over "Added Nov 3".
- **Your rank row opens the band sheet** (drawn on Cellars-Pour), as on every item page. It used to open the list. The list is now one tap deeper, through "Exact position…".
- **Camera off (L2-05).** "From photos" stays the primary. "How to turn it on" opens a sheet of three steps (`photo-denied-help`). No "Open Settings": a web app can't open it.
- **New states.** `page-pressed` (the bottle row in `raised`), `add-busy` (the add primary as a spinner), `photo-denied-help`. `page-more` shows the compact bar.
- Your rating carries aria-valuetext ("4.5 stars", "Not rated").
- Frame (R8 §1): 54 px status bar (white over the camera), home indicator, tab bar 64 + 34, sheets keep their primary above the inset. Toasts sit 12 px above the tab bar, say Undo or View only, and pause while focused or hovered.

### Doors

| Row | Opens | Cue |
|---|---|---|
| Bottle row | This bottle · Cellars-Pour (sheet) | none |
| Pour… | the Pour sheet · Cellars-Pour | ghost button |
| Put back / Add another | puts the bottle back / the Add sheet | ghost button |
| Cellar row | that shelf · Cellars-Shelves | chevron |
| Your rank row | the band sheet · Cellars-Pour | none |
| Everyone, Your log, Maker, Edit details | their pages | chevron |
| How to turn it on | the steps sheet | text button |

### Accessibility

| Control | Role | Name | Announces |
|---|---|---|---|
| Bottle row | button, aria-haspopup="dialog" | "This beer, added Nov 3. Dates, price, where it lives" | opens a dialog |
| Level | img | "70% left" | — |
| Your rating | slider | "Your rating, in half stars up to 5" | aria-valuetext |
| Rank row | button, aria-haspopup="dialog" | "Your rank: #17 on Beers, ranked, Mediocre. Change band or remove" | opens a dialog |
| Add | button, aria-busy while saving | "Add 2 beers" | busy |
| How to turn it on | button, aria-haspopup="dialog" | its words | opens a dialog |
| Steps | ol | — | three items |

### Desktop (next round)

The page follows Cellars-Pour's two columns. The Add sheet becomes a 480 px dialog; the camera stays full-window.

### Lead corrections (round 8)

- **The bottle row's verbs, identical to Add-bottle.** A sealed bottle's row carries a ghost **Open one**: it opens the bottle with an "Opened <name> · Undo" toast. Once open, the verb is **Pour…** (wine, spirit, sake), **Steep…** (tea) or **Brew…** (coffee: the Pour sheet in grams, Cup 18 g, Mug 25 g, Pot 60 g). An open single-serve beer has **no verb**: its check-in finishes it, so the solid **Check in** is the only act. A finished bottle offers **Add another**. Check in stays the block's solid verb.
- **Radio ring:** an unselected radio is a 1.5 px `ink-3` ring, per the lead's correction to R8 §2. `edge-2` measured 2.83:1 on card in dark.

## Round 8 sweep (2026-12-06) · tab bar and loose ends; this section wins where it differs

- **Tab bar (RA-18 (1)).** kit-rules' five slots, Home · Cellars · ＋ · Lists · Map, at 64 + 34. The four tabs are links; the lit one carries the `sel` pill, an ink label at 700 and `aria-current="page"` (the pill alone parts from the bar at about 1.5:1, so the label weight and `aria-current` carry the state). ＋ is neutral (owner, 2026-12-06): `raised` fill, 1.5 px `ink-3` ring, ink glyph, `sel` when pressed; it keeps its size and its "Add …" name.
- **Lit tab:** Cellars, on every state.
- **More is gone.** The old bar's More slot was this board's only More door; it is removed with the slot. Its rows now live where RA-18 (2) puts them (Friends, Taste profile, Your recap and Stamps under Me). The Me slot is gone too: Me is the avatar on tab roots.
- **Me avatar.** Not drawn: every state here is a pushed page, not a tab root.
- **Doors.** Home: Landing. Cellars, Lists, Map: their tabs.

### Accessibility (tab bar)

| Control | Role | Name | Announces |
|---|---|---|---|
| Tab (Home, Cellars, Lists, Map) | link | the tab's word | "current page" on the lit tab |
| ＋ | button | "Add …" (where it adds) | opens the camera |

## c-cellars designer round (2026-12-06) · this section wins where it differs

- **Compare button (Q-61).** Allagash's one rating is Test Two's, a friend's: the button reads "Friends 3.5" alone. Rule: everyone's average shows only when it counts someone besides your friends; otherwise it repeats the same number.
- **Recipe share sheets (Q-62).** `recipe-draft` and `recipe-private` stay on this board for now: Recipes is a Cellars segment (RA-18 (3)) and no Recipes board exists. They move when one is drawn.
