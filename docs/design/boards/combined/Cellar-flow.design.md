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
