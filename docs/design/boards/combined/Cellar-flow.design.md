# Cellar-flow · design note (round A, part cellars)

Answers N-03 to N-08, W-12, W-14 and W-24. The cellar view follows `Cellars-Shelves.design.md`. The item page top is the same block on this board, `Cellars-Bottles` and `Cellars-Pour`.

## What is primary

- **Cellar view (shelf, list):** the grid or the list. The sticky bar narrows it.
- **Item page (item, described):** your verdict and your bottles. Everything above them says what the thing is, in as little height as it takes.

## Hierarchy

**Cellar view.** As on Cellars-Shelves: sticky bar with the count over the label and no glyph, `Open` chip, `All`, then types in KIT order; tiles with a two-line name, two meta lines and a verdict foot; rows with a one-line name and a one-line meta ending in the owner's stars. Rows are the Shelves 56 px row.

**Item page top (N-07, N-08).**
1. **Picture.**
   - With a photo: a 240 px hero. An `Update photo` chip sits on it, bottom right, on the glass surface, so it reads in both themes (W-14).
   - Without a photo: no hero at all. A 64 px dashed plate with the type glyph and `Add photo` sits left of the title. A visitor sees a solid plate with the glyph and no words.
2. **Title:** the whole name in `t-title`, wrapping as needed. No year in it.
3. **Meta:** one line, `t-cap sub`: `2019 · Zinfandel · 14.5% · Ridge Vineyards`. The maker is last, so it is what an ellipsis cuts.
4. **Description:** body text directly under the meta line (N-07). Up to 130 characters shows whole. Longer text shows three lines and a `More` text button, which turns to `Less`.
5. **Verdict:** the label `Your rating · Nov 5`, with everyone's average at the right. Then one row: five stars, the score, and the heart as the row's last mark. The note sits under it as a quote; tapping the quote edits it. `Add a note` shows only when there is no note.
6. **The cellar card** follows at once.

Measured on the photo-less page: the cellar card starts at about 393 px, where it started at about 546 px. With a photo it starts at about 540 px.

## Components

Kit §5 CSS and §6 helpers, pasted whole. The page block is `scratch/cellars-page.css`: `.hero`, `.hero.bare`, `.hchip`, `.pplate`, `.pdesc`, `.clamp3`, the 44 px page stars and the heart at the end of `.rt`.
Data beside the cast: `FACTS`, `NEEDS_SEED` (one description), `DESCRIBED` (the item the new state opens).

## States

shelf, loading, empty, error, list, item keep their names and still render.
New: **described**. The item page of an item that has a photo and a long description (Norton Reserva Malbec, both from the fixture). It draws the 240 px hero, the `Update photo` chip and the three-line description with `More`.

Doors on the page top: the chip and the plate open the display photo camera (Cellars-Bottles); `More` opens the description in place; the quote and `Add a note` open the note; the heart toggles.

## Rejected

- A 365 px hero. It pushed the description and the verdict off the first screen.
- A hero-sized name plate when there is no photo. It spent 300 px to repeat the title.
- The description as a two-line teaser with a chevron in `t-cap`. It read as a caption, not the description (N-07).
- The heart beside the title. On the tile it ends the stars row, so it does here.
- An `Edit note` row under a note. The quote is already the door.
- A row heart, and a spare note line under each row (kit: rows carry one meta line).
- `In Home Cellar` on the cellar row. The row is the cellar's name, with this item's count as its fact.

## Rules sibling boards keep

- The page top is this order and nothing else: picture or plate, title, meta, description, verdict.
- The title never carries the year. The meta line is `year · style · strength · maker`.
- No photo means no hero. Never a placeholder the height of a photo.
- The heart ends the stars row on the page and on the tile.
- A date that is a fact is `dateFact` (`Nov 5`, `Dec 5, 2025`). History rows use the same helper.
- Before the type is known, the word is "item": `Add an item`.

## Revision (round A, after the critic) · this section wins where it differs from the text above

- **Item page (`item`, `item-more`, `described`):** the bottle block, compare button and "Seen at" card are Cellars-Pour's (RA-14), copied by `scratch/rv-cellars-flow-1.mjs`. The old "In your cellar" card is gone: no inline level slider, no inline history, no avatar on your own cellar's row. "Bulk check in" stays in the … menu.
  - Below the block: Your rank (band and list names, or "Not ranked" + "Add to a list"), Everyone, Your log ("All 4 check-ins"), Seen at, About.
  - `item-more` is `item` scrolled to its foot (RA-13).
  - Check in, Pour… and the date rows are doors to Cellars-Pour. The quick look's Check in is the same door.
- **Shelf header matches Cellars-Shelves:** back, name over count, "Edit" (a door to Cellars-Shelves), view toggle.
- **Empty cellar (`show: empty`):** no count, no search row, no strip, no view toggle. One form: house glyph, "Nothing in Gift Closet yet", solid "Add an item".
- **Rows view:** the new `view` prop (`grid` / `rows`) sets the opening view. Manifest step `list` passes `props: { view: "rows" }`, so `list` draws rows and `shelf` draws tiles.
- **Photos on the lead shelf (S20):** `NEEDS_SEED_PHOTO` (after `CAST:end`) gives six Home Cellar wines another cast wine's photo as a stand-in. The same table is on Cellars-Shelves. They need real photos in the seed.
- **Rail tiles** are 160 px wide with 75 px stars (RA-6).
- **Disabled controls** use `aria-disabled` (RA-4).

## Refined (2026-12-05)

The board now carries the round 4 Track A "Today, refined" layer (`style-explore/STYLES-4-refined.md`), unchanged from `r4/refined/refined-build.py`, plus a round 6 cellars block and the lead's control standard (`style-explore/r6/CONTROLS-STANDARD.md`). Palette unchanged; new token values are added inside the token block (spacing 4 8 12 16 24 32 48, radii 4/6/8/16, weights 200/300/400/500, the photo fade and the photo-caption inks). No state, control or word was removed.

- The item page (`item`, `described`, `item-more`) matches Cellars-Pour's refined page (RA-14). "Your rank" is a 20/24 300 head here too.
- The header grows with the 28 px title so the count under it shows; the sticky bar is 111 px and group heads stick at 111.
- Shelf tiles and the list view follow Cellars-Shelves: photo-filled tiles, one row panel with hairlines.
- Known difference kept: this board's rank row has no rank chip (`#5`); Cellars-Pour's does. That is content, not style, and was not added this round.
- Controls keep a 3:1 boundary (owner rule): outlined controls are no fill + 1 px `edge-2`, radius 6; a selected chip is `sel` + 1 px ink outline + ink; a selected segment is `sel` + inset 1 px ink ring + ink; segmented strips are outlined as a group. Primary stays solid teal. Fields keep their `edge-2` outline. Toasts keep their outline.
- Containers lose their outline: cards, tiles, rows, sheets, the share card, the recipe plate, panels. Lists of rows are one `card` panel with `hair` lines between rows.
- Empty, error and permission heads are 20/24 at 300.
- Lined up with the other areas: sheet titles (`.sheet-h`, `.bsh`) are 24/28 300, letter-spacing -.015em, while the global `t-title` stays 30/34. The opened or added date (`Opened Jul 15 ›`) and the friends/everyone average are `act-ink` text, because anything tappable must look tappable. A disabled ghost button is the same control at 40% opacity, keeping its solid `edge-2` outline (`aria-disabled`, RA-4).
