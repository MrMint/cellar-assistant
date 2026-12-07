# Add-bottle · design note (round A, part add · revised 2026-12-04)

The cellar page with Add (+) in it: where an added item lands, and where anything unfinished waits.
The revision cut the draft sheet to what the read is unsure of, drew the moment after
`Finish later`, made To finish hold only what blocks landing, and gave this board the
Capture-Camera board's camera and words.

## What is primary

On the cellar page, the items. On To finish, each row's one action. On the draft sheet, `Add a
bottle`, always live once the item has a name and a kind.

## Hierarchy

**Cellar page**

1. Header: cellar name, then `27 bottles · 5 open` (D18: a cellar counts bottles).
2. Filter: the `Open` chip, then `All` and the types present.
3. `n to finish` row, only when something waits. It opens To finish.
4. `Added today` rail (tiles 160 px wide, 75 px stars, RA-6), then the grid A to Z.
5. One-line toast, 12 px above the tab bar.

**To finish**

1. Title and one count line: `5 to finish · 1 reading`.
2. Rows in the order: `Which one?`, then drafts (`What is it?`, `New`) newest first, then failed,
   then reading.

**Draft sheet**

1. Photo, title, maker, and how it was read (sparkle, `Read from the label`).
2. Only the fields the read is unsure of, or that are missing. Each has a tag: `Check this` or
   `Pick one`.
3. `Back label` and `More fields`, outlined buttons (O-4: an act is an outline, never teal text; sweep1).
4. Footer: `Finish later` and `Add a bottle`.

## The rule for a read (RA-2, N-26)

- A sure read of an item the catalog holds **lands**. No sheet. The toast is `Added <name>` ·
  `Undo`; on the camera the strip says the same.
- A sure read of a thing the catalog does not hold asks **one tap**: `Add new`, beside the name and
  `New · Geuze · Boon`. No form. Left unanswered, it waits in To finish as `New`.
- A read that is unsure of the name or the kind asks `What is it?`: the draft sheet with only
  those fields.
- A read that matches more than one catalog item asks `Which one?` (Capture-Camera, `needs-you`).
- A guessed optional field (style, vintage, origin) never blocks landing and is never queued. The
  item's page asks it once, on the check card (RA-11).
- A name typed by hand has no kind. The kind row shows the six kinds with none selected and the
  tag `Pick one` (N-20, W-18).

## Components

- **Camera**: the Capture-Camera board's, part for part: title with the cellar chevron, the
  simulated strip (its `Board note ·` line is hidden in the stills), the strip of results from the first photo, the five-slot
  shoot row with `Light` and a plain `Done`, the barcode card, the themed no-feed page. This board
  draws only the stills its own states need; the Photos sheet, `Which one?`, menus and recipes are
  doors to that board.
- **Toast**: one line (the name ends in an ellipsis if long), one action in teal.
- **To finish row** `.frow`: 56 px photo (or a keyboard glyph for a typed draft), name on one line,
  one meta line, one status line (`status · when`), one trailing action. A failed photo is blurred
  and its status has a glyph as well as danger ink, because dark danger ink reads as plain text
  (RA-15). A photo still reading has no action and a progress line.
- **Draft sheet**: title is `New wine` while the name is still in question, and the name once it
  is not. The primary never turns into a counter. It is disabled only when the name or the kind is
  missing (`resume-typed-new`): the `raised` fill with an `ink-3` label, never an opacity (D15).
- **Check card**, on the item's page under the title: sparkle and `Read from the label`, then one
  line `Style · Geuze`, then `Change` and `Looks right`. `Change` swaps the line for the field with
  the guess first. A missing optional field uses the same card with the head `One more thing`, the
  field, and `Not now`. With more than one ask the head counts them (`· 1 of 3`).
- **Empty state**: the kit's (glyph, one head, at most one line, one action). The action is solid
  when it is the page's only way forward (`Try again`), a ghost button when the page keeps its own
  primary (`Add an item`, beside the tab bar's +).

## States

| Prop | State | Shows |
|---|---|---|
| `start` | `cellar` | The page as it opens. |
| `ai` | `reads` | The same still as `cellar`: label reading on is the default. |
| `floor` | `before` | The same still as `cellar`: nothing has been set aside yet. |
| `floor` | `later` | The moment after `Finish later` and `Done`: the cellar, toast `Kept in To finish` · `Open`, and the `1 to finish` row. |
| `ai` | `off` | The camera with label reading not set up: pill `Label reading isn’t set up`. The shutter keeps the photo and the sheet asks the name and kind. |
| `ai` | `no-camera` | No camera: `No camera here` · `Use a photo, or type it in.` · `Use a photo`, in the person's theme. |
| `start` | `landed` | One item just added (Boon Oude Geuze Mariage Parfait) in `Added today`, toast `Added <name>` · `Undo`. |
| `start` | `check-details` | Its page: the check card asks `Style · Geuze`. |
| `start` | `unsure` | A low-confidence read (California Square): the sheet asks one field, the name. |
| `start` | `drafts` | The cellar page with the `5 to finish` row: the door. |
| `start` | `to-finish` | The place: six rows, one of each kind. |
| `start` | `to-finish-empty` | `Nothing to finish` · `Add an item`. |
| `start` | `to-finish-loading` | Four skeleton rows. |
| `start` | `to-finish-error` | `Couldn’t load these` · `Try again`. |
| `start` | `resume` | The same draft reopened from To finish. The sheet opens over To finish, not the camera. |
| `start` | `back-label` | The draft after its back label: `Read from the front and back labels`, vintage and strength filled. |

`reads`, `before` and `cellar` are one picture on purpose: each is the default of its own prop.
No option was removed.

## What a To finish row can be

| Kind | Name line | Status line | Action → door |
|---|---|---|---|
| A read that matched several | the maker | `Which one? · Today` | `Finish` → `Which one?` (Capture-Camera, `needs-you`) |
| A read unsure of name or kind | the maker, or the name if sure | `What is it? · Yesterday` | `Finish` → the draft, asking only that |
| A typed draft with no kind | its name | `What is it? · Nov 24` | `Finish` → the draft |
| A sure read of a new thing, not yet answered | its name | `New · 2 days ago` | `Add new` → adds it, no form |
| A photo that failed | `Too blurry to read` | `Failed · Today` | `Retake` → the camera |
| A photo still reading | `Reading the label` | `Today` | none |

`n to finish` counts the first five kinds. It never counts a photo still reading, and nothing
already in the cellar waits here.

## Doors

- `n to finish` row → To finish. Back chevron → the cellar.
- Toast `Undo` → removes the item. Toast `Open` → To finish.
- `Finish later` (button or scrim) → closes the sheet and keeps the draft. On the camera the strip
  says `Kept in To finish`; from To finish the row stays.
- `Done` or X on the camera → the cellar. With asks open the toast is `Kept in To finish` (or
  `n kept in To finish`) · `Open`.
- `Back label` → the camera, pill `Shoot the back label` → the draft, re-read with both photos.
- A tile in `Added today` → the item's page, with its check card if anything was guessed or missing.
- Empty state `Add an item` → the camera.

## What I rejected

- **The whole form for an unsure read** (the first pass). Six fields tagged `Check this` and the
  name three times. The sheet now shows only the fields in question.
- **A blocked primary used as a counter** (`6 left to check`). The primary says `Add a bottle` and
  is live; the field's own tag says what to look at.
- **Queuing items for a missing vintage or origin.** That made To finish a chore pile. They land,
  and the page asks (RA-11).
- **`Check details` on the toast.** One toast, one action. The item's page asks by itself.
- **`Not now` on a guess.** `Looks right` and `Change` are the two honest answers; `Not now` stays
  only for a field that is missing.
- **`Read label` in the back-label footer** (critic 18). On this sheet the label is already read.
  One footer for every draft instead: `Finish later` and `Add a bottle`.
- **A second, simpler camera drawing on this board.** It is the Capture-Camera camera.
- **Opening a kept draft over the camera.** It was not started there this time.

## Rules sibling boards keep

- One vocabulary with the camera. Status: `Which one?`, `What is it?`, `New`, `Failed`, `Reading`,
  `Added`. Actions: `Finish`, `Add new`, `Retake`, `Undo`. A catalog row ends in `Add` or
  `Add one more`.
- The place is **To finish** (RA-1); its door reads `n to finish`; leaving something there says
  `Kept in To finish`.
- A status line is `status · when`. `when` is `Today`, `Yesterday`, `n days ago`, then a date.
- A sheet's primary is `Add a bottle` (the kit's noun for the kind), or `Add an item` until the
  kind is known.
- A control that can be blocked takes the class `off` and `aria-disabled`, never the `disabled`
  attribute (RA-4).
- The year is a fact on the meta line, never written into a name.

## Refined (2026-12-05)

Round 6 folds "today, refined" (`style-explore/STYLES-4-refined.md`) into this board, plus the owner's
mid-round rule that controls still look like controls. Look only: no state, control or word changed.

- **The shelf matches the reference shelf.** Tiles are 300 px tall, with a 12 px gap. A photo fills its
  tile, and the caption sits on the fade at its foot. `Open · 50%` moves to the top-left. A no-photo
  tile is a raised well with a 64 px drawn glyph. The `Added today` rail tile is 160 × 268 px: RA-6's
  width with the reference's rail height. `Added today` and `A to Z` are section heads at 22/26 and
  weight 300.
- **The item page matches the reference item page.** The name is 34/38 at 300, blocks are 24 apart,
  and `Sealed` is 26/30 at 300. The check card stays a raised panel. `Change` has an `ink-3` outline
  (5.7:1 on raised), and `Looks right` stays solid teal.
- **To finish.** The title is 28/32 at 300. The rows are one card panel parted by hairlines, as in the
  tier list's bands, and row names are 16.5/22 at 400. Thumbs have radius 4. A no-photo thumb is one
  tonal well. The `n to finish` row loses its outline (it is a row) and keeps its chevron.
- **The draft sheet.** The item name beside the photo is 22/26 at 300. The sheet top loses its edge.
  Fields keep their `edge-2` outline, and tags have radius 4.
- **Controls keep a 3:1 boundary.** The sort button, the view switch, the `Open` chip, the type strip,
  ghost buttons and kind chips have a 1 px `edge-2` outline on bg or card. A selected chip is a `sel` fill with a 1 px ink outline; a selected segment
  is a `sel` fill with an inset ink ring. An unselected one has no fill and muted ink
  (`r6/CONTROLS-STANDARD.md`).
- **The toast** keeps today's edge, as the other areas do.
- **The camera** is the Capture-Camera board's, refined the same way, and its viewfinder stays dark in
  light theme.

## Round 8 (2026-12-06)

Round 8 applies `review-r7/R8-STANDARD.md` to every state and fixes the findings that name this board.
No state, job, control or word is removed. Where something moved, the old place and the new one are
both given below.

### The shelf matches Cellars-Shelves (L3-03, L3-14)

- **Tiles.** Every tile is a standard Shelves tile: the cast photo, and the Shelves meta under the name
  (kind word, vintage or style, and whether it is open).
- **No wide tile.** The wide note tile is gone. The note it carried (`for Friday`, `tonight`) lives on
  the item page's `Add a note` row (`vfoot`).
- **Stars.** An unrated bottle shows no stars. It keeps the crowd average where there is one.
- **Drawn from the cast.** Bottles that have no cast photo in the demo seed are drawn with their kind
  glyph in a raised well.

### The item page matches Cellars-Pour (RA-14, L1-14)

`check-details` is the one item page, and its bottle block is Pour's.

- **Hero.** 240 px, with an `Update photo` chip.
- **Ask card.** The `Is this right?` check card sits on `card`. `Change` is an `ink-2` outline, and
  `Looks right` is solid (L3-01).
- **Verdict row.**
  - the rating input: `aria-valuetext` reads "4½ stars" or "Not rated";
  - the heart, moved here from the title;
  - `Add a note`.
- **Bottle block.** `Check in` is the solid verb. The bottle row ("This bottle · Added today") opens its
  sheet, and its ghost verb is `Open one`. Once the bottle is open, the verb becomes `Pour…`, or
  `Steep…` for tea, or `Brew…` for coffee (the Pour sheet in grams). An open beer has no verb. `Open one` gives an `Opened · Undo` toast.
- **Cellar row.** A page row, `<a>` with a chevron, to the cellar.
- **Rank.** The rank panel shows `Not ranked` and `Add to a list`.
- **About.** Keeps `Read from the label`.
- **Scrolled.** Past the hero, the bar compacts to 44 px with bg at 92% and a blur
  (`check-details-scrolled`).

### New states

| state | what it draws |
|---|---|
| `cellar-scrolled` | The shelf, scrolled under the compact bar (R8 §1, L2-01). |
| `check-details-scrolled` | The item page, scrolled to the bottle block, rank and About, under the compact bar. |
| `to-finish-pressed` | A To finish row, held: a raised fill, with the hairlines either side hidden (R8 §2, L1-05). |
| `unsure-keyboard` | The draft sheet with the name field focused. The sheet rides above the 336 + 44 px keyboard, and the focus ring shows (R8 §6, L2-06). |
| `unsure-busy` | `Add a bottle` in flight, reading `Adding` (D20): a 16 px spinner and `aria-busy` (R8 §3, L1-19). |
| `resume-typed` | A draft that was typed, not shot (`Hay Loft Pils`), reopened with its words kept. The catalog holds that name once, so the match leads (Q-19, below). |
| `resume-typed-new` | The same draft after `It’s a different drink`: the kind ask with `Pick one`, and `Add an item` disabled until a kind is picked (L2-07). |
| `shelf-none` | A search with no match: the empty frame, `Check the spelling, or add it.`, and a solid `Add it` (R8 §4). |

### Words changed, and why

- **Toasts.** They say `View` where they used to say `Open`, because "Open" is only for a bottle. `Undo
  last` becomes `Undo` (L1-04, L1-17).
- **Retries are outlines.** `Try again` on `to-finish-error` and on the camera error is a ghost button.
  `Add it` and `Add an item` stay solid, because they are ways forward (R8 §4).

### Doors, per row type (R8 §2)

- **Page rows.** Each is an `<a>` with a 16 px ink-3 chevron:
  - the shelf's `n to finish` row, to `/to-finish` (L5-07);
  - the item page's cellar row, to the cellar.
- **Sheet rows** (a To finish row that asks; the bottle row): a button with `aria-haspopup="dialog"`,
  and no chevron.
- **Action rows** (the To finish row's `Finish` or `Add new`): the verb stays teal. The body of a `Finish`
  row does what its verb does. A `New` row's body opens the draft, and its verb adds (RA-17 §8, as on
  Capture-Camera). This is an open owner question.
- **Separators.** Each is a 1 px `edge` line, inset 74 px to the text column, between To finish rows.

### Empty and error frames (R8 §4)

`shelf-none`, `to-finish-empty`, `to-finish-error` and the camera's `no-camera` use the kit's frame:
- a 48 px glyph in a 96 px card disc;
- a head at 20/24, weight 300;
- one line of body;
- one action.

### Drag down (L2-08)

Dragging the draft sheet down is `Finish later`. It keeps the draft in To finish and shows the
`Kept in To finish · View` toast. It never discards the draft.

### Accessibility

| control | role and name | notes |
|---|---|---|
| `n to finish` row | link | chevron; goes to `/to-finish` |
| To finish rows | button, `aria-haspopup` on rows that ask | the name clamps to 2 lines; a row that is reading says "Reading the label" |
| Rating | slider, `max="5"`, `aria-valuetext` | "Not rated" when empty |
| Heart | button, `Favorite` / `Remove from favorites`, `aria-pressed` | |
| Bottle row | button, `aria-haspopup="dialog"`, "This bottle, …" ("This bag" for tea and coffee) | |
| Cellar row | link, "<cellar>, …" | chevron |
| `Add it` busy | button, `aria-busy="true"` | the label stays in the tree |
| Draft fields | the focused field shows the focus ring | in the draft sheet only |
| Status bar, home indicator | `aria-hidden` | drawing only |

Contrast was audited on all 18 states in both themes. Text is at least 4.5:1, and glyphs and
boundaries, every control outline included, are at least 3:1. The audit flags the light `.circ` at
1.09, but that is a false positive: the glass disc is drawn by a `::before`, which the audit reads
past, and the render shows a dark disc. The pressed fill (`raised` on `card`) is about 1.25:1 against
the rest; that is a surface change, not a boundary, per L4-02.

### Desktop (next round) (L5-16)

`/to-finish` becomes a two-pane list:
- the rows on the left;
- the selected draft on the right, in place of the sheet.

`Add` opens the 560 px camera dialog from Capture-Camera. Not drawn this round.

### Open IA question (L5-08)

`Add a place` from `Type it`, and a context-aware `+`, are an IA call for the owner. Neither is drawn.

### Scrolled stills

A board cannot hold a scroll position in a render, so `cellar-scrolled` and `check-details-scrolled`
use a static offset class (`at`) on the scroller. The live app scrolls.

## Round 8 sweep (2026-12-06)

- **Tab bar (RA-18 (1)).** Five slots, copied from kit-rules `tab-bar`: Home · Cellars · ＋ · Lists · Map, 64 + 34 px. The lit tab has a `sel` pill behind its glyph, a 700 ink label and `aria-current="page"`; the pill parts from the bar at only about 1.5:1, so the label weight and `aria-current` carry the state. Each tab is a link.
- **＋ is neutral (owner, 2026-12-06).** Same size and shape (56×44, r8), `raised` fill, a 1.5 px `ink-3` ring, the glyph in `ink`; pressed fills `sel`. Teal on a page now means only that page's main action.
- **Lit tab.** Cellars on the cellar page; Home on To finish, which lives under Home (FI-13, sweep2; as on Add-desktop and in the app's nav). Cellars from To finish closes it and shows the cellar. ＋ is named "Add, into Home Cellar". The cellar page is pushed, so it has no Me avatar.
- **More and Me.** The More and Me slots are gone; More's rows moved to their areas and Me is the avatar on a tab root (RA-18).
- **Brew… (loose end).** An open coffee's ghost verb is `Brew…`; it opens the Pour sheet in grams, as on Cellars-Pour. An open beer has no verb.

## Phase 5 (c) round (2026-12-06)

This section rules over anything above it that disagrees.

- **One solid while the check card asks (Q-18).** While the check card is open, `Looks right` is
  the page's one solid and `Check in` is an outline with its glyph. Once the card is answered,
  `Check in` is solid again (`check-details-scrolled` draws the answered page). Answering the
  label's question comes first; checking in is still one tap away.
- **A typed name the catalog holds leads (Q-19).** When the typed name matches exactly one
  catalog item, the sheet treats it like a read that found a duplicate: the match box under the
  title (`Hay Loft Pils` · `You gave it 4.0 · none in Home Cellar`), the solid `Add that one
  instead`, and a quiet `It’s a different drink` under it. The kind ask is hidden, because the
  catalog knows the kind. `It’s a different drink` brings back the kind ask with `Pick one`, drops
  that match from the name's suggestions, and the footer returns to `Finish later` and
  `Add an item` (`resume-typed-new`). The sheet holds one way to add at a time. `It’s a different
  drink` is quiet ink-2 text, like `Not this` (RA-16, O-4), on the photo-read duplicate too.
- **A disabled primary (D15)** is the `raised` fill with an `ink-3` label in both themes.
- **Count line (D18):** `27 bottles · 5 open`.
- **Busy (D20).** `unsure-busy` keeps the solid's fill and reads `Adding` after a 16 px arc;
  `Finish later` is disabled in the D15 look while it runs (kit-rules `busy-button`).

New state: `resume-typed-new` (prop `start`), route null like `resume-typed`.


## Sweep 2 (2026-12-06)

- **Lit tab (FI-13).** Home on To finish; Cellars on the cellar page (see Round 8 sweep).
- **NV (D21).** Billecart-Salmon Brut Rosé, the seed's non-vintage bottle, reads "NV · Champagne" on the shelf. The
  board marks NV by id (`NV_IDS`) until the cast carries a flag; a null vintage alone is not NV.
