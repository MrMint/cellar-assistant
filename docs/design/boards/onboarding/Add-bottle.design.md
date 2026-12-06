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

1. Header: cellar name, then `27 items · 5 open`.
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
3. `Back label` and `More fields`.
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
  simulated strip marked `Board note ·`, the strip of results from the first photo, the five-slot
  shoot row with `Light` and a plain `Done`, the barcode card, the themed no-feed page. This board
  draws only the stills its own states need; the Photos sheet, `Which one?`, menus and recipes are
  doors to that board.
- **Toast**: one line (the name ends in an ellipsis if long), one action in teal.
- **To finish row** `.frow`: 56 px photo (or a keyboard glyph for a typed draft), name on one line,
  one meta line, one status line (`status · when`), one trailing action. A failed photo is blurred
  and its status has a glyph as well as danger ink, because dark danger ink reads as plain text
  (RA-15). A photo still reading has no action and a progress line.
- **Draft sheet**: title is `New wine` while the name is still in question, and the name once it
  is not. The primary never turns into a counter. It dims only when the name or the kind is
  missing, which no still draws.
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
| `ai` | `no-camera` | The camera did not start: `Camera didn’t start` · `Try again` · `Use a photo`, in the person's theme. |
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
