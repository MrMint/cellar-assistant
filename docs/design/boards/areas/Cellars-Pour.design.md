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

## Refined (2026-12-05)

The board now carries the round 4 Track A "Today, refined" layer (`style-explore/STYLES-4-refined.md`), unchanged from `r4/refined/refined-build.py`, plus a round 6 cellars block and the lead's control standard (`style-explore/r6/CONTROLS-STANDARD.md`). Palette unchanged; new token values are added inside the token block (spacing 4 8 12 16 24 32 48, radii 4/6/8/16, weights 200/300/400/500, the photo fade and the photo-caption inks). No state, control or word was removed.

- **This is the item page model (RA-14).** Title 34/38 300; score 64/60 200; owner's note 21/30 300; blocks 24 apart.
- The add-photo slot is a 72x96 portrait plate, tonal, `Add photo` in act-ink.
- "Your rank", "Your log" and "Seen at" are 20/24 300 section heads; "Your rating · Nov 5", "Everyone" and "About" stay small because they label data.
- The bottle block's status is 26/30 300; history and fact rows are 16.5–17/22 400.
- Sheets (Pour, Check in, How was it?, band, freshness, edit) have no top edge; titles are 24/28 300. The pour sizes and check-in choices are outlined chips; the chosen size is the selected chip.
- Controls keep a 3:1 boundary (owner rule): outlined controls are no fill + 1 px `edge-2`, radius 6; a selected chip is `sel` + 1 px ink outline + ink; a selected segment is `sel` + inset 1 px ink ring + ink; segmented strips are outlined as a group. Primary stays solid teal. Fields keep their `edge-2` outline. Toasts keep their outline.
- Containers lose their outline: cards, tiles, rows, sheets, the share card, the recipe plate, panels. Lists of rows are one `card` panel with `hair` lines between rows.
- Empty, error and permission heads are 20/24 at 300.
- Lined up with the other areas: sheet titles (`.sheet-h`, `.bsh`) are 24/28 300, letter-spacing -.015em, while the global `t-title` stays 30/34. The opened or added date (`Opened Jul 15 ›`) and the friends/everyone average are `act-ink` text, because anything tappable must look tappable. A disabled ghost button is the same control at 40% opacity, keeping its solid `edge-2` outline (`aria-disabled`, RA-4).

## Round 8 (2026-12-06) · this section wins where it differs from the text above

This is **the one item page** (RA-14). Cellar-flow `item`, Cellars-Bottles `page`, Social-Lists `add-drink` and Add-bottle draw it block for block.

- **Bottle block (L1-14).** One row per bottle: "This bottle" over "Added Oct 9 · Rack A". The row opens This bottle (a sheet, so no chevron). Its one next act is a ghost button: "Pour…", "Steep…" or "Add another". The cellar row below is a page row with a chevron.
- **Level (L1-11).** A display-only gauge of ten cells. Only the Pour sheet changes it.
- **Your rank (L3-11).** One panel, one row: the 40×40 band tile with "#5", the band word, the list name. The row opens the band sheet: band, "Exact position…" (the list page) and "Remove from list". Unranked: "Not ranked" and a ghost "Add to a list".
- **Remove from list (L1-09).** Toast "Removed from Wine shelf" with Undo (`band-removed`).
- **Log rows (L1-15).** The whole row opens that check-in's sheet. No dots (c-cellars Q-65): one target per row.
- **Check in sheet (L2-06, L1-19).** `log-keyboard`: the sheet rises above the keyboard, Return reads Done. `log-busy`: Save becomes a spinner. `log-draft`: reopened with the draft and a Clear.
- **Compact bar (L2-07).** `your-log` and `page-more` show the 44 px bar with the inline title.
- **Pressed.** `page-pressed`: the first bottle row (in view) in `raised`, its hairlines hidden (A10).
- Frame (R8 §1): 54 px status bar (white over the camera), home indicator, tab bar 64 + 34, sheets keep their primary above the inset. Toasts sit 12 px above the tab bar, say Undo or View only, and pause while focused or hovered.

### Doors

| Row | Opens | Cue |
|---|---|---|
| Bottle row | This bottle (sheet: dates, price, where) | none |
| Pour… / Steep… | the Pour sheet | ghost button |
| Cellar row | that shelf · Cellars-Shelves | chevron |
| Your rank row | the band sheet | none |
| Exact position… | the list at this item · Social-Lists | chevron |
| Add to a list | the lists picker · Social-Lists | ghost button |
| Log row | that check-in's sheet (edit, delete) | none (a sheet) |
| Friends' check-ins | opens in place: one row per friend's check-in | disclosure caret |
| Everyone | everyone's ratings | chevron |
| Maker row | the maker's page · Cellars-Shelves | chevron |
| Edit details | the edit page | chevron |

### Accessibility

| Control | Role | Name | Announces |
|---|---|---|---|
| Bottle row | button, aria-haspopup="dialog" | "This bottle, added Oct 9 · Rack A. Dates, price, where it lives" | opens a dialog |
| Level | img | "70% left" | — |
| Your rating | slider, 0–5 step 0.5 | "Your rating, in half stars up to 5" | aria-valuetext "4.5 stars" / "Not rated" |
| Pour amount | slider | the vessel and unit | aria-valuetext "150 ml, 50% left" |
| Rank row | button, aria-haspopup="dialog" | "Your rank: #5 on Wine shelf, Outstanding. Change band or remove" | opens a dialog |
| Bands | listbox › option, aria-selected | band word and count | selected |
| Log row | listitem › button, aria-haspopup="dialog" | "4 stars, Nov 3, Home. Edit or delete" | opens a dialog |
| Save | button, aria-busy while saving | "Save" | busy |
| Toast | status | "Removed from Wine shelf", Undo | polite |

### Desktop (next round)

At lg the page is two columns (L5-17): a sticky 400 px left column (photo, verdict, Check in, the bottle block) and the rest on the right. Edit details is one 720 px column. The band sheet, Pour and the item menu become 280 px anchored popovers (L5-04).

### Lead corrections (round 8)

- **The bottle row's verbs, identical to Add-bottle.** A sealed bottle's row carries a ghost **Open one**: it opens the bottle with an "Opened <name> · Undo" toast. Once open, the verb is **Pour…** (wine, spirit, sake), **Steep…** (tea) or **Brew…** (coffee: the Pour sheet in grams, Cup 18 g, Mug 25 g, Pot 60 g). An open single-serve beer has **no verb**: its check-in finishes it, so the solid **Check in** is the only act. A finished bottle offers **Add another**. Check in stays the block's solid verb.
- The `pour` and `pour-error` states now start on an open bottle, since Pour… is only offered once a bottle is open (`last-pour` already did this). Coffee is a fourth KIND, so the Brew verb is defined where the other boards copy it from.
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

- **Pour sheet (Q-63).** The level stays a slider with the four amount chips (Taste, Glass, Large glass, The rest), not a bottle picture: the slider reads as a number and spans the thumb's reach; the page's ten-cell gauge is the picture. The chips' `edge-2` outline measures 3.09:1 on `card` in dark and 3.81:1 in light, so they hold 3:1 as drawn.
- **Band sheet (Q-64, RA-19(5)).** Single-select: a tap on a band commits it and closes the sheet, with "Moved to Very Good · #n · Undo" in the toast. There is no Done, in the pour flow too. Tapping the band it is already in closes the sheet. Exact position… and Remove from list stay.
- **Log rows (Q-65).** No dots; the whole row opens the check-in's sheet (RA-17: a row that opens a sheet has no cue).
- **Friends' check-ins (O-8, Q-92, PAR-5).** One collapsed row under Your log, mine only: up to three faces, "Friends' check-ins", the names, the count, a caret. It opens in place (aria-expanded) to one row per check-in: avatar, name, the friend's stars in `ink-2` (never gold), "Sep 26 · with you · Isthmus Bottle Shop". Friends only: strangers' check-ins are not shown. New state `friends-log` (opened, scrolled to the log).
- **Edit details (Q-66).** Type is not edited here: a wine stays a wine (the type is the record's table; a wrong type is fixed at capture, in the draft). Style is the stored style, a picker ("Red"); a wine's grape is **Variety** ("Zinfandel"), a text field; **Region** ("Dry Creek Valley") follows it. Maker, not Brand (PAR-3, RA-18 (7)). About carries the same: Style, Variety, Region, Strength, Country, Vintage.
- **The guess (Q-67, A14).** "Check this" sits on Variety. The footer's outline button is a verb: "Review 1 guess" (down arrow), which scrolls to and focuses the guessed field; it accepts nothing. "Looks right" beside the field accepts it.

### States
`friends-log` is new (manifest step from the lead). All others keep their names.
