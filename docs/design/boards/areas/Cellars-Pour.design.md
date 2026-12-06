# Cellars-Pour · design note (round A, part cellars)

Answers N-07, N-08, W-12, W-14 and W-24 on the item page you pour from. The page top is the shared block described in `combined/Cellar-flow.design.md`; this note covers what is particular here.

## What is primary

The bottle you are drinking from: how much is left, and `Check in`. The page top above it is identity and verdict, kept short so the bottle card and its history are on the first screen.

## Hierarchy

1. **Page top**, as on Cellar-flow: plate, title without the year, one meta line (`2026 · Green tea · Seven Cups`), the description, the verdict row ending in the heart. `Friends` and everyone's average stay at the right of the verdict label.
   - The owner's plate says `Add photo` and opens the display photo camera.
   - A visitor's plate is solid, with the type glyph and no words. A visitor gets no `Update photo` chip on a photo either.
2. **The bottle card.**
   - `100% left` in `t-title` beside `Check in`. One line, never wrapped (W-14). The word "Open" is not in it; the line under it says `Opened Jul 15` or `Sealed`.
   - The level slider, when open.
   - History rows: `Rated 4.5 · Nov 5`, `Added · Oct 9, 2025`.
   - The cellar row: the cellar's name, with how many of this item it holds as the row's fact (`Home Cellar · 1 bottle`, `Bar Cart & Pantry · 1 bag`).
3. Your rank, everyone, your log, seen at, about.

Measured on the photo-less page: the bottle card starts at about 393 px and its cellar row ends at about 658 px, inside the first screen. Before, the hero alone took the first 300 px.

## Components

The page block `scratch/cellars-page.css` and the kit §6 helpers, pasted whole. The kit's `MONTHS` is named `MON3` on this board, because the board's date picker has its own `MONTHS`.
Board-only helpers: `factOf(id, kind)`, `cellarUnit(name)`, and two date methods: `day()` for a fact, `ago()` for a thing that happened.
Data beside the cast: `FACTS`, `CELLAR_KINDS` (by cellar name) and `NEEDS_SEED` (two descriptions).

## States

All 16 keep their names and still render: page, pour, pour-error, last-pour, rate, tea, band, log, your-log, freshness, freshness-error, visitor, friends, edit, edit-check, loading. No new state.

## Dates (W-24)

- A fact uses `dateFact`: `Your rating · Nov 5`, `Opened Jul 15`, `Bought Oct 9, 2025`.
- A thing that happened (a history row, a log row) uses `dateAgo`: `Today`, `Yesterday`, `4 days ago`, then the same date form. Nothing in the fixture is under a week old, so every row drawn shows a date.
- The year shows only when it is not this year.

## Rejected

- `Added Oct 9, 2025 · 29 bottles` on the cellar row. The date is already in the history above it, and 29 is the cellar's total with the wrong noun (W-12).
- `Nov 5, 2026` beside `Sep 26, 2026 · with Test Two` beside `Today`. Three forms on one page.
- "Tin" for tea. The kit's word is "bag", so the freshness sheet reads `This bag` and the size reads `100 g bag`.
- A heading over the bottle card. One bottle needs no count heading; the cellar row carries the count.

## Rules sibling boards keep

- The page top order is fixed: picture or plate, title, meta, description, verdict.
- The large status is the level alone, on one line.
- The cellar row's fact is this item's count in that cellar. Never the cellar's total, never a date.
- A visitor never sees a control that changes the owner's item: no `Add photo`, no `Update photo`.

## Revision (round A, after the critic) · this section wins where it differs from the text above

**Cellars-Pour is the model for the item page (RA-14). Cellars-Bottles and Cellar-flow copy its bottle block, compare button and "Seen at" card as drawn.**

- **Primary:** one solid **Check in** in the bottle block. Nothing else on the page is solid.
- **Bottle block, top to bottom:**
  1. the status in `t-title` (`Sealed`, `2 sealed`, `70% left`, `Finished it?`, `Finished`, `No beers`) with Check in on the right;
  2. the inline ask `Finished it?` with `Not yet` (ghost) and `Finished` (solid), only when the level reaches 0;
  3. a read-only meter, only when a bottle is open;
  4. rows: on the left a date that opens "This bottle" (`Added Oct 9, 2025 · 2 bottles`, `Opened Dec 2`, `Finished May 11`); on the right one act (`Pour…`, `Put back`, `Add another`);
  5. a rule, then one row per cellar: house glyph, name, count.
- **No heading and no history in the block.** Dates are the rows; check-ins are "Your log".
- **Words:** "Check in" is the button, the sheet title, the confirm and the log row ("Checked in"); the noun is "check-ins". "Pour…" is only the level change on an open bottle (tea: "Steep…"). A single-serve beer has no "Pour…".
- **Who and when** are asked in the Check in sheet only, as a 2 × 2 grid. The Pour sheet has no who/when.
- **"This bottle"** is a sheet of six fields, the KIT's ceiling: the dates, where it lives, price and a note.
- **Disabled controls** use `aria-disabled="{{x}}"` and the rule `[aria-disabled="true"]` (RA-4). Never `disabled="{{x}}"` or `checked="{{x}}"`: the runtime writes the attribute even when false.
- **Scrolled steps (RA-13):** `your-log` and `page-more` put a class on the scroller (`at-log`, `at-foot`); CSS `scroll-initial-target: nearest` on the target does the scroll in the static render. The script's scroll stays for the live canvas.
- **Section labels** below the block are all `t-micro` muted: Your rank, Everyone, Your log, Seen at, About.
- **Not done:** P9 (`edit`: empty description, type row clipped) and P10 (`band`: unlabelled counts).
